package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.Group;
import com.divide.api.model.User;
import com.divide.api.repository.GroupRepository;
import com.divide.api.repository.UserRepository;
import com.divide.api.service.SplitService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
public class UserController {

    public record UpdateProfileRequest(
            @Size(min = 1, max = 100) String name,
            @Size(max = 2048) String avatarUrl,
            @Size(min = 3, max = 3) String defaultCurrency,
            @PositiveOrZero BigDecimal monthlyBudget
    ) {}

    private final UserRepository userRepository;
    private final GroupRepository groupRepository;
    private final SplitService splitService;

    public UserController(
            UserRepository userRepository,
            GroupRepository groupRepository,
            SplitService splitService
    ) {
        this.userRepository = userRepository;
        this.groupRepository = groupRepository;
        this.splitService = splitService;
    }

    public static Map<String, Object> toPublicUser(User u) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", u.getId());
        out.put("name", u.getName());
        out.put("email", u.getEmail());
        if (u.getAvatarUrl() != null) {
            out.put("avatarUrl", u.getAvatarUrl());
        }
        return out;
    }

    @PatchMapping("/me")
    public Map<String, Object> updateProfile(
            @Valid @RequestBody UpdateProfileRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        if (req.name() != null && !req.name().isBlank()) {
            user.setName(req.name().trim());
        }
        if (req.avatarUrl() != null) {
            user.setAvatarUrl(req.avatarUrl().isBlank() ? null : req.avatarUrl().trim());
        }
        if (req.defaultCurrency() != null && !req.defaultCurrency().isBlank()) {
            user.setDefaultCurrency(req.defaultCurrency().trim().toUpperCase(Locale.ROOT));
        }
        if (req.monthlyBudget() != null) {
            user.setMonthlyBudgetCents(splitService.toCents(req.monthlyBudget()));
        }

        user = userRepository.save(user);
        return Map.of("user", user);
    }

    @GetMapping("/search")
    public Map<String, Object> searchUsers(
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "20") int limit
    ) {
        String trimmed = q.trim();
        if (trimmed.length() < 2) {
            return Map.of("users", List.of());
        }
        int safeLimit = Math.min(Math.max(limit, 1), 50);
        List<Map<String, Object>> users = userRepository
                .findByNameContainingIgnoreCaseOrEmailContainingIgnoreCase(
                        trimmed,
                        trimmed,
                        PageRequest.of(0, safeLimit)
                )
                .stream()
                .map(UserController::toPublicUser)
                .toList();
        return Map.of("users", users);
    }

    @GetMapping("/{userId}")
    public Map<String, Object> getUser(@PathVariable String userId, Authentication auth) {
        String requesterId = (String) auth.getPrincipal();
        if (!requesterId.equals(userId)) {
            boolean sharesGroup = groupRepository.findByMembersUserIdAndArchivedFalseOrderByUpdatedAtDesc(requesterId)
                    .stream()
                    .anyMatch(g -> g.getMembers().stream().anyMatch(m -> m.getUserId().equals(userId)));
            if (!sharesGroup) {
                throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "You can only view profiles of group members");
            }
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));
        return Map.of("user", requesterId.equals(userId) ? user : toPublicUser(user));
    }
}
