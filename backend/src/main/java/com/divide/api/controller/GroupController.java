package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.ActivityLog;
import com.divide.api.model.Group;
import com.divide.api.model.User;
import com.divide.api.repository.ActivityLogRepository;
import com.divide.api.repository.GroupRepository;
import com.divide.api.repository.UserRepository;
import com.divide.api.service.ActivityService;
import com.divide.api.service.BalanceService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/groups")
public class GroupController {

    public record CreateGroupRequest(
            @NotBlank @Size(max = 120) String name,
            @Size(max = 500) String description,
            Group.Category category,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 16) String icon,
            @Size(max = 2048) String imageUrl,
            List<String> memberIds,
            String parentGroupId,
            Boolean simplifyDebts
    ) {}

    public record UpdateGroupRequest(
            @Size(min = 1, max = 120) String name,
            @Size(max = 500) String description,
            Group.Category category,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 16) String icon,
            @Size(max = 2048) String imageUrl,
            Boolean simplifyDebts
    ) {}

    public record CreateSubgroupRequest(
            @NotBlank @Size(max = 120) String name,
            @Size(max = 500) String description,
            Group.Category category,
            @Size(min = 3, max = 3) String currency,
            List<String> memberIds,
            Boolean simplifyDebts
    ) {}

    public record AddMembersRequest(
            String userId,
            List<String> userIds,
            String email,
            Group.Role role
    ) {}

    private final GroupRepository groupRepository;
    private final UserRepository userRepository;
    private final ActivityLogRepository activityLogRepository;
    private final ActivityService activityService;
    private final BalanceService balanceService;

    public GroupController(
            GroupRepository groupRepository,
            UserRepository userRepository,
            ActivityLogRepository activityLogRepository,
            ActivityService activityService,
            BalanceService balanceService
    ) {
        this.groupRepository = groupRepository;
        this.userRepository = userRepository;
        this.activityLogRepository = activityLogRepository;
        this.activityService = activityService;
        this.balanceService = balanceService;
    }

    private boolean isMember(Group group, String userId) {
        return group.getMembers().stream().anyMatch(m -> m.getUserId().equals(userId));
    }

    private boolean isAdmin(Group group, String userId) {
        return group.getMembers().stream()
                .anyMatch(m -> m.getUserId().equals(userId) && m.getRole() == Group.Role.ADMIN);
    }

    private void assertAdmin(Group group, String userId) {
        if (!isAdmin(group, userId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Only group admins can perform this action");
        }
    }

    public Group getAuthorizedGroup(String groupId, String userId) {
        Group group = groupRepository.findById(groupId)
                .filter(g -> !g.isArchived())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND", "Group not found"));
        if (!isMember(group, userId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "You are not a member of this group");
        }
        return group;
    }

    private List<Group.Member> buildInitialMembers(String creatorId, List<String> memberIds) {
        Set<String> uniqueIds = new LinkedHashSet<>();
        uniqueIds.add(creatorId);
        if (memberIds != null) {
            uniqueIds.addAll(memberIds);
        }

        List<User> found = userRepository.findAllById(uniqueIds);
        if (found.size() != uniqueIds.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MEMBERS", "One or more memberIds do not exist");
        }

        return uniqueIds.stream()
                .map(id -> new Group.Member(id, id.equals(creatorId) ? Group.Role.ADMIN : Group.Role.MEMBER))
                .toList();
    }

    // 1. Create a group
    @PostMapping
    public ResponseEntity<Map<String, Object>> createGroup(
            @Valid @RequestBody CreateGroupRequest req,
            Authentication auth
    ) {
        String creatorId = (String) auth.getPrincipal();
        Group parentGroup = null;
        if (req.parentGroupId() != null && !req.parentGroupId().isBlank()) {
            parentGroup = getAuthorizedGroup(req.parentGroupId(), creatorId);
        }

        List<String> defaultMemberIds = req.memberIds() != null
                ? req.memberIds()
                : (parentGroup != null
                        ? parentGroup.getMembers().stream().map(Group.Member::getUserId).toList()
                        : List.of());

        Group group = new Group();
        group.setName(req.name().trim());
        group.setDescription(req.description());
        group.setCategory(req.category() != null ? req.category() : (parentGroup != null ? parentGroup.getCategory() : Group.Category.OTHER));
        group.setCurrency(req.currency() != null ? req.currency().toUpperCase(Locale.ROOT) : (parentGroup != null ? parentGroup.getCurrency() : "USD"));
        group.setIcon(req.icon());
        group.setImageUrl(req.imageUrl());
        group.setCreatedBy(creatorId);
        group.setParentGroupId(parentGroup != null ? parentGroup.getId() : null);
        group.setMembers(new ArrayList<>(buildInitialMembers(creatorId, defaultMemberIds)));
        group.setSimplifyDebts(req.simplifyDebts() != null ? req.simplifyDebts() : (parentGroup == null || parentGroup.isSimplifyDebts()));

        group = groupRepository.save(group);

        activityService.log(
                group.getId(),
                creatorId,
                parentGroup != null ? ActivityLog.Action.SUBGROUP_CREATED : ActivityLog.Action.GROUP_CREATED,
                "group",
                group.getId(),
                parentGroup != null
                        ? "Created subgroup \"" + group.getName() + "\" under \"" + parentGroup.getName() + "\""
                        : "Created group \"" + group.getName() + "\"",
                null
        );

        if (parentGroup != null) {
            activityService.log(
                    parentGroup.getId(),
                    creatorId,
                    ActivityLog.Action.SUBGROUP_CREATED,
                    "group",
                    group.getId(),
                    "Added subgroup \"" + group.getName() + "\"",
                    null
            );
        }

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("group", group));
    }

    // 2. Search for groups for a userId
    @GetMapping({"", "/search"})
    public Map<String, Object> searchGroups(
            @RequestParam(required = false) String userId,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(required = false) String parentGroupId,
            @RequestParam(defaultValue = "true") boolean includeSubgroups,
            Authentication auth
    ) {
        String requesterId = (String) auth.getPrincipal();
        String targetUserId = (userId != null && !userId.isBlank()) ? userId.trim() : requesterId;
        String query = q.trim().toLowerCase(Locale.ROOT);

        List<Group> groups = groupRepository.findByMembersUserIdAndArchivedFalseOrderByUpdatedAtDesc(targetUserId)
                .stream()
                .filter(g -> targetUserId.equals(requesterId) || isMember(g, requesterId))
                .filter(g -> {
                    if (parentGroupId != null && !parentGroupId.isBlank()) {
                        return parentGroupId.equals(g.getParentGroupId());
                    }
                    return includeSubgroups || g.getParentGroupId() == null;
                })
                .filter(g -> query.isEmpty()
                        || (g.getName() != null && g.getName().toLowerCase(Locale.ROOT).contains(query))
                        || (g.getDescription() != null && g.getDescription().toLowerCase(Locale.ROOT).contains(query)))
                .toList();

        return Map.of("groups", groups);
    }

    @GetMapping("/{groupId}")
    public Map<String, Object> getGroup(@PathVariable String groupId, Authentication auth) {
        Group group = getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        List<Group> subgroups = groupRepository.findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(group.getId());
        return Map.of("group", group, "subgroups", subgroups);
    }

    @PatchMapping("/{groupId}")
    public Map<String, Object> updateGroup(
            @PathVariable String groupId,
            @Valid @RequestBody UpdateGroupRequest req,
            Authentication auth
    ) {
        String actorId = (String) auth.getPrincipal();
        Group group = getAuthorizedGroup(groupId, actorId);
        assertAdmin(group, actorId);

        if (req.name() != null && !req.name().isBlank()) {
            group.setName(req.name().trim());
        }
        if (req.description() != null) {
            group.setDescription(req.description().isBlank() ? null : req.description().trim());
        }
        if (req.category() != null) {
            group.setCategory(req.category());
        }
        if (req.currency() != null && !req.currency().isBlank()) {
            group.setCurrency(req.currency().trim().toUpperCase(Locale.ROOT));
        }
        if (req.icon() != null) {
            group.setIcon(req.icon().isBlank() ? null : req.icon().trim());
        }
        if (req.imageUrl() != null) {
            group.setImageUrl(req.imageUrl().isBlank() ? null : req.imageUrl().trim());
        }
        if (req.simplifyDebts() != null) {
            group.setSimplifyDebts(req.simplifyDebts());
        }

        group = groupRepository.save(group);
        activityService.log(
                group.getId(),
                actorId,
                ActivityLog.Action.GROUP_UPDATED,
                "group",
                group.getId(),
                "Updated group \"" + group.getName() + "\"",
                null
        );

        return Map.of("group", group);
    }

    @DeleteMapping("/{groupId}")
    public Map<String, String> archiveGroup(@PathVariable String groupId, Authentication auth) {
        String actorId = (String) auth.getPrincipal();
        Group group = getAuthorizedGroup(groupId, actorId);
        assertAdmin(group, actorId);

        boolean hasUnsettled = balanceService.calculateGroupBalances(group.getId(), true)
                .currencyBalances().stream()
                .anyMatch(cb -> !cb.simplifiedDebts().isEmpty());
        if (hasUnsettled) {
            throw new ApiException(
                    HttpStatus.CONFLICT,
                    "UNSETTLED_BALANCES",
                    "Settle all group balances before archiving this group"
            );
        }

        group.setArchived(true);
        groupRepository.save(group);
        activityService.log(
                group.getId(),
                actorId,
                ActivityLog.Action.GROUP_ARCHIVED,
                "group",
                group.getId(),
                "Archived group \"" + group.getName() + "\"",
                null
        );

        return Map.of("message", "Group archived");
    }

    // 3a. Fetch members of a group
    @GetMapping("/{groupId}/members")
    public Map<String, Object> getMembers(@PathVariable String groupId, Authentication auth) {
        Group group = getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        List<String> userIds = group.getMembers().stream().map(Group.Member::getUserId).toList();
        Map<String, User> userMap = new HashMap<>();
        userRepository.findAllById(userIds).forEach(u -> userMap.put(u.getId(), u));

        List<Map<String, Object>> members = group.getMembers().stream()
                .map(m -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("userId", m.getUserId());
                    item.put("role", m.getRole());
                    item.put("joinedAt", m.getJoinedAt());
                    User u = userMap.get(m.getUserId());
                    item.put("user", u != null ? UserController.toPublicUser(u) : null);
                    return item;
                })
                .toList();

        return Map.of("members", members);
    }

    // 3b. Add member(s) to a group
    @PostMapping("/{groupId}/members")
    public Map<String, Object> addMembers(
            @PathVariable String groupId,
            @RequestBody AddMembersRequest req,
            Authentication auth
    ) {
        String actorId = (String) auth.getPrincipal();
        Group group = getAuthorizedGroup(groupId, actorId);

        Group.Role role = req.role() != null ? req.role() : Group.Role.MEMBER;
        if (role == Group.Role.ADMIN) {
            assertAdmin(group, actorId);
        }

        Set<String> idsToAdd = new LinkedHashSet<>();
        if (req.userId() != null && !req.userId().isBlank()) idsToAdd.add(req.userId().trim());
        if (req.userIds() != null) idsToAdd.addAll(req.userIds());
        if (req.email() != null && !req.email().isBlank()) {
            User byEmail = userRepository.findByEmail(req.email().trim().toLowerCase(Locale.ROOT))
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "No user found with that email"));
            idsToAdd.add(byEmail.getId());
        }

        if (idsToAdd.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Provide userId, userIds, or email");
        }

        List<User> users = userRepository.findAllById(idsToAdd);
        if (users.size() != idsToAdd.size()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "One or more users do not exist");
        }

        List<String> addedNames = new ArrayList<>();
        for (User u : users) {
            if (!isMember(group, u.getId())) {
                group.getMembers().add(new Group.Member(u.getId(), role));
                addedNames.add(u.getName());
            }
        }

        if (!addedNames.isEmpty()) {
            group = groupRepository.save(group);
            activityService.log(
                    group.getId(),
                    actorId,
                    ActivityLog.Action.MEMBER_ADDED,
                    "member",
                    null,
                    "Added " + String.join(", ", addedNames) + " to \"" + group.getName() + "\"",
                    Map.of("addedNames", addedNames)
            );
        }

        return getMembers(group.getId(), auth);
    }

    @DeleteMapping("/{groupId}/members/{userId}")
    public Map<String, String> removeMember(
            @PathVariable String groupId,
            @PathVariable String userId,
            Authentication auth
    ) {
        String requesterId = (String) auth.getPrincipal();
        Group group = getAuthorizedGroup(groupId, requesterId);

        if (!requesterId.equals(userId) && !isAdmin(group, requesterId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Only admins can remove other members");
        }
        if (!isMember(group, userId)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "User is not a member of this group");
        }

        long remainingAdmins = group.getMembers().stream()
                .filter(m -> !m.getUserId().equals(userId) && m.getRole() == Group.Role.ADMIN)
                .count();
        if (remainingAdmins == 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "LAST_ADMIN", "Cannot remove the last admin from the group");
        }

        boolean hasUnsettledBalance = balanceService.calculateGroupBalances(group.getId(), false)
                .currencyBalances().stream()
                .flatMap(cb -> cb.balances().stream())
                .anyMatch(b -> b.userId().equals(userId) && b.netCents() != 0);
        if (hasUnsettledBalance) {
            throw new ApiException(
                    HttpStatus.CONFLICT,
                    "UNSETTLED_BALANCE",
                    "Cannot remove a member with an unsettled balance"
            );
        }

        group.getMembers().removeIf(m -> m.getUserId().equals(userId));
        groupRepository.save(group);

        activityService.log(
                group.getId(),
                requesterId,
                ActivityLog.Action.MEMBER_REMOVED,
                "member",
                userId,
                "Removed a member from \"" + group.getName() + "\"",
                null
        );

        return Map.of("message", "Member removed");
    }

    // 4a. Add a subgroup to a group
    @PostMapping("/{groupId}/subgroups")
    public ResponseEntity<Map<String, Object>> createSubgroup(
            @PathVariable String groupId,
            @Valid @RequestBody CreateSubgroupRequest req,
            Authentication auth
    ) {
        String creatorId = (String) auth.getPrincipal();
        Group parentGroup = getAuthorizedGroup(groupId, creatorId);

        List<String> initialMembers = req.memberIds() != null
                ? req.memberIds()
                : parentGroup.getMembers().stream().map(Group.Member::getUserId).toList();

        Group subgroup = new Group();
        subgroup.setName(req.name().trim());
        subgroup.setDescription(req.description());
        subgroup.setCategory(req.category() != null ? req.category() : parentGroup.getCategory());
        subgroup.setCurrency(req.currency() != null ? req.currency().toUpperCase(Locale.ROOT) : parentGroup.getCurrency());
        subgroup.setCreatedBy(creatorId);
        subgroup.setParentGroupId(parentGroup.getId());
        subgroup.setMembers(new ArrayList<>(buildInitialMembers(creatorId, initialMembers)));
        subgroup.setSimplifyDebts(req.simplifyDebts() != null ? req.simplifyDebts() : parentGroup.isSimplifyDebts());

        subgroup = groupRepository.save(subgroup);

        activityService.log(
                parentGroup.getId(),
                creatorId,
                ActivityLog.Action.SUBGROUP_CREATED,
                "group",
                subgroup.getId(),
                "Created subgroup \"" + subgroup.getName() + "\"",
                null
        );
        activityService.log(
                subgroup.getId(),
                creatorId,
                ActivityLog.Action.SUBGROUP_CREATED,
                "group",
                subgroup.getId(),
                "Created subgroup \"" + subgroup.getName() + "\" under \"" + parentGroup.getName() + "\"",
                null
        );

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("subgroup", subgroup));
    }

    // 4b. Fetch subgroups of a group
    @GetMapping("/{groupId}/subgroups")
    public Map<String, Object> getSubgroups(@PathVariable String groupId, Authentication auth) {
        Group group = getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        List<Group> subgroups = groupRepository.findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(group.getId());
        return Map.of("subgroups", subgroups);
    }

    @GetMapping("/{groupId}/activity")
    public Map<String, Object> getActivity(
            @PathVariable String groupId,
            @RequestParam(defaultValue = "50") int limit,
            Authentication auth
    ) {
        Group group = getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        int safeLimit = Math.min(Math.max(limit, 1), 100);
        List<ActivityLog> activities = activityLogRepository.findByGroupIdOrderByCreatedAtDesc(
                group.getId(),
                PageRequest.of(0, safeLimit)
        );
        return Map.of("activities", activities);
    }
}
