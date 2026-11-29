package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.User;
import com.divide.api.repository.UserRepository;
import com.divide.api.service.SplitService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
public class UserController {

    public record UpdateProfileRequest(
            @Size(min = 1, max = 100) String name,
            @Size(max = 500) String avatarUrl,
            @Size(min = 3, max = 3) String defaultCurrency,
            @PositiveOrZero BigDecimal monthlyBudget
    ) {}

    private final UserRepository userRepository;
    private final SplitService splitService;

    public UserController(UserRepository userRepository, SplitService splitService) {
        this.userRepository = userRepository;
        this.splitService = splitService;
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
        int safeLimit = Math.min(Math.max(limit, 1), 50);
        List<User> users = trimmed.isEmpty()
                ? userRepository.findAll().stream().limit(safeLimit).toList()
                : userRepository.findByNameContainingIgnoreCaseOrEmailContainingIgnoreCase(trimmed, trimmed)
                        .stream().limit(safeLimit).toList();
        return Map.of("users", users);
    }

    @GetMapping("/{userId}")
    public Map<String, Object> getUser(@PathVariable String userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));
        return Map.of("user", user);
    }
}
