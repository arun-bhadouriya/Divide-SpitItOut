package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.ActivityLog;
import com.divide.api.model.Group;
import com.divide.api.model.GroupInvite;
import com.divide.api.model.User;
import com.divide.api.repository.GroupInviteRepository;
import com.divide.api.repository.GroupRepository;
import com.divide.api.repository.UserRepository;
import com.divide.api.service.ActivityService;
import com.divide.api.service.EmailService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

@RestController
public class InviteController {

    public record CreateInviteRequest(@Email String email) {}

    private final GroupController groupController;
    private final GroupRepository groupRepository;
    private final GroupInviteRepository inviteRepository;
    private final UserRepository userRepository;
    private final EmailService emailService;
    private final ActivityService activityService;
    private final String frontendUrl;

    public InviteController(
            GroupController groupController,
            GroupRepository groupRepository,
            GroupInviteRepository inviteRepository,
            UserRepository userRepository,
            EmailService emailService,
            ActivityService activityService,
            @Value("${app.frontend-url:http://localhost:5173}") String frontendUrl
    ) {
        this.groupController = groupController;
        this.groupRepository = groupRepository;
        this.inviteRepository = inviteRepository;
        this.userRepository = userRepository;
        this.emailService = emailService;
        this.activityService = activityService;
        this.frontendUrl = frontendUrl.replaceAll("/+$", "");
    }

    @PostMapping("/api/groups/{groupId}/invites")
    public ResponseEntity<Map<String, Object>> sendInvite(
            @PathVariable String groupId,
            @Valid @RequestBody(required = false) CreateInviteRequest req,
            Authentication auth
    ) {
        String inviterId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, inviterId);
        User inviter = userRepository.findById(inviterId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "Inviter not found"));

        String targetEmail = (req != null && req.email() != null && !req.email().isBlank())
                ? req.email().trim().toLowerCase(Locale.ROOT)
                : null;

        if (targetEmail != null) {
            Optional<User> existingUser = userRepository.findByEmail(targetEmail);
            if (existingUser.isPresent()) {
                String existingId = existingUser.get().getId();
                boolean alreadyMember = group.getMembers().stream()
                        .anyMatch(m -> m.getUserId().equals(existingId));
                if (alreadyMember) {
                    throw new ApiException(HttpStatus.CONFLICT, "ALREADY_MEMBER", "This user is already a member of the group");
                }
            }
        }

        GroupInvite invite = null;
        if (targetEmail != null) {
            Optional<GroupInvite> existingInvite = inviteRepository.findByGroupIdAndEmailAndStatus(
                    group.getId(),
                    targetEmail,
                    GroupInvite.Status.PENDING
            );
            if (existingInvite.isPresent()) {
                GroupInvite current = existingInvite.get();
                if (current.getExpiresAt().isAfter(Instant.now())) {
                    current.setExpiresAt(Instant.now().plus(7, ChronoUnit.DAYS));
                    current.setInvitedBy(inviterId);
                    invite = inviteRepository.save(current);
                } else {
                    current.setStatus(GroupInvite.Status.EXPIRED);
                    inviteRepository.save(current);
                }
            }
        }

        if (invite == null) {
            invite = new GroupInvite();
            invite.setGroupId(group.getId());
            invite.setEmail(targetEmail);
            invite.setInvitedBy(inviterId);
            invite.setToken(UUID.randomUUID().toString());
            invite.setStatus(GroupInvite.Status.PENDING);
            invite.setExpiresAt(Instant.now().plus(7, ChronoUnit.DAYS));
            invite = inviteRepository.save(invite);
        }

        String inviteUrl = frontendUrl + "/invite/" + invite.getToken();
        boolean emailSent = targetEmail != null && emailService.sendGroupInvite(
                targetEmail,
                inviter.getName(),
                group.getName(),
                inviteUrl
        );

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "invite", invite,
                "inviteUrl", inviteUrl,
                "emailSent", emailSent
        ));
    }

    @GetMapping("/api/groups/{groupId}/invites")
    public Map<String, Object> listInvites(@PathVariable String groupId, Authentication auth) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        List<GroupInvite> invites = inviteRepository.findByGroupIdAndStatusOrderByCreatedAtDesc(
                group.getId(),
                GroupInvite.Status.PENDING
        );
        return Map.of("invites", invites);
    }

    @DeleteMapping("/api/groups/{groupId}/invites/{inviteId}")
    public Map<String, String> revokeInvite(
            @PathVariable String groupId,
            @PathVariable String inviteId,
            Authentication auth
    ) {
        String actorId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, actorId);
        GroupInvite invite = inviteRepository.findByIdAndGroupId(inviteId, group.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Invite not found"));

        boolean isAdmin = group.getMembers().stream()
                .anyMatch(m -> m.getUserId().equals(actorId) && m.getRole() == Group.Role.ADMIN);
        if (!isAdmin && !actorId.equals(invite.getInvitedBy())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Only admins or the inviter can revoke this invite");
        }

        invite.setStatus(GroupInvite.Status.REVOKED);
        inviteRepository.save(invite);
        return Map.of("message", "Invite revoked");
    }

    @GetMapping("/api/invites/{token}")
    public Map<String, Object> getInvitePreview(@PathVariable String token) {
        GroupInvite invite = inviteRepository.findByToken(token)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Invite link is invalid"));

        if (invite.getStatus() == GroupInvite.Status.PENDING && invite.getExpiresAt().isBefore(Instant.now())) {
            invite.setStatus(GroupInvite.Status.EXPIRED);
            inviteRepository.save(invite);
        }

        Group group = groupRepository.findById(invite.getGroupId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND", "Group no longer exists"));
        String inviterName = userRepository.findById(invite.getInvitedBy())
                .map(User::getName)
                .orElse("A Divide member");

        Map<String, Object> preview = new LinkedHashMap<>();
        preview.put("token", invite.getToken());
        preview.put("email", invite.getEmail() != null ? invite.getEmail() : "");
        preview.put("status", invite.getStatus());
        preview.put("expiresAt", invite.getExpiresAt());
        preview.put("groupId", group.getId());
        preview.put("groupName", group.getName());
        preview.put("inviterName", inviterName);
        return preview;
    }

    @PostMapping("/api/invites/{token}/accept")
    public Map<String, Object> acceptInvite(@PathVariable String token, Authentication auth) {
        String userId = (String) auth.getPrincipal();
        GroupInvite invite = inviteRepository.findByToken(token)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Invite link is invalid"));

        if (invite.getExpiresAt().isBefore(Instant.now())) {
            invite.setStatus(GroupInvite.Status.EXPIRED);
            inviteRepository.save(invite);
            throw new ApiException(HttpStatus.GONE, "INVITE_EXPIRED", "This invite link has expired");
        }

        if (invite.getStatus() == GroupInvite.Status.REVOKED) {
            throw new ApiException(HttpStatus.GONE, "INVITE_REVOKED", "This invite link has been revoked");
        }

        if (invite.getStatus() != GroupInvite.Status.PENDING) {
            throw new ApiException(HttpStatus.CONFLICT, "INVITE_ALREADY_USED", "This invite has already been accepted");
        }

        Group group = groupRepository.findById(invite.getGroupId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND", "Group no longer exists"));
        User joiningUser = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        if (invite.getEmail() != null && !invite.getEmail().isBlank()
                && !joiningUser.getEmail().equalsIgnoreCase(invite.getEmail())) {
            throw new ApiException(
                    HttpStatus.FORBIDDEN,
                    "INVITE_EMAIL_MISMATCH",
                    "This invite was sent to " + invite.getEmail() + ". Sign in with that email to accept."
            );
        }

        boolean alreadyMember = group.getMembers().stream().anyMatch(m -> m.getUserId().equals(userId));
        if (!alreadyMember) {
            group.getMembers().add(new Group.Member(userId, Group.Role.MEMBER));
            groupRepository.save(group);
            activityService.log(
                    group.getId(),
                    userId,
                    ActivityLog.Action.MEMBER_ADDED,
                    "member",
                    userId,
                    joiningUser.getName() + " joined \"" + group.getName() + "\" via email invite",
                    null
            );
        }

        invite.setStatus(GroupInvite.Status.ACCEPTED);
        inviteRepository.save(invite);

        return Map.of(
                "groupId", group.getId(),
                "groupName", group.getName(),
                "message", "Joined group successfully"
        );
    }
}
