package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.PasswordResetToken;
import com.divide.api.model.User;
import com.divide.api.repository.PasswordResetTokenRepository;
import com.divide.api.repository.UserRepository;
import com.divide.api.security.JwtService;
import com.divide.api.service.EmailService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int RESET_EXPIRY_MINUTES = 15;
    private static final int MAX_CODE_ATTEMPTS = 5;
    private static final int MAX_RESET_REQUESTS_PER_WINDOW = 5;
    private static final long RESET_WINDOW_MS = 15 * 60_000L;

    public record RegisterRequest(
            @NotBlank @Size(max = 100) String name,
            @NotBlank @Email String email,
            @NotBlank @Size(min = 6, max = 128) String password,
            @Size(min = 3, max = 3) String defaultCurrency,
            String avatarUrl
    ) {}

    public record LoginRequest(
            @NotBlank @Email String email,
            @NotBlank String password
    ) {}

    public record ForgotPasswordRequest(
            @NotBlank @Email String email
    ) {}

    public record ResetPasswordRequest(
            @Email String email,
            String token,
            @Size(max = 12) String code,
            @NotBlank @Size(min = 6, max = 128) String newPassword
    ) {}

    public record ChangePasswordRequest(
            @NotBlank String currentPassword,
            @NotBlank @Size(min = 6, max = 128) String newPassword
    ) {}

    private final UserRepository userRepository;
    private final PasswordResetTokenRepository resetTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final EmailService emailService;
    private final String ingestEmailDomain;
    private final String frontendUrl;
    private final Map<String, Deque<Long>> resetRateWindows = new ConcurrentHashMap<>();

    public AuthController(
            UserRepository userRepository,
            PasswordResetTokenRepository resetTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            EmailService emailService,
            @Value("${app.ingest.email-domain:ingest.divide.app}") String ingestEmailDomain,
            @Value("${app.frontend-url:http://localhost:5173}") String frontendUrl
    ) {
        this.userRepository = userRepository;
        this.resetTokenRepository = resetTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.emailService = emailService;
        this.ingestEmailDomain = ingestEmailDomain == null || ingestEmailDomain.isBlank()
                ? "ingest.divide.app"
                : ingestEmailDomain.trim().toLowerCase(Locale.ROOT);
        this.frontendUrl = frontendUrl == null || frontendUrl.isBlank()
                ? "http://localhost:5173"
                : frontendUrl.replaceAll("/+$", "");
    }

    @PostMapping("/register")
    public ResponseEntity<Map<String, Object>> register(@Valid @RequestBody RegisterRequest req) {
        String email = req.email().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmail(email)) {
            throw new ApiException(HttpStatus.CONFLICT, "EMAIL_EXISTS", "Email is already registered");
        }

        User user = new User();
        user.setName(req.name().trim());
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode(req.password()));
        user.setDefaultCurrency(req.defaultCurrency() != null ? req.defaultCurrency().toUpperCase(Locale.ROOT) : "USD");
        user.setAvatarUrl(req.avatarUrl());
        user.setEmailAlias(generateRandomAlias());
        user = userRepository.save(user);

        String token = jwtService.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("user", user, "token", token));
    }

    @PostMapping("/login")
    public Map<String, Object> login(@Valid @RequestBody LoginRequest req) {
        String email = req.email().trim().toLowerCase(Locale.ROOT);
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password"));

        if (!passwordEncoder.matches(req.password(), user.getPasswordHash())) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password");
        }

        String token = jwtService.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        return Map.of("user", user, "token", token);
    }

    @PostMapping("/forgot-password")
    public Map<String, Object> forgotPassword(@Valid @RequestBody ForgotPasswordRequest req) {
        String email = req.email().trim().toLowerCase(Locale.ROOT);
        String genericMsg = "If an account exists for that email, a password reset link and 6-digit code have been sent.";

        if (!allowResetAttempt(email)) {
            return Map.of("message", genericMsg);
        }

        Optional<User> userOpt = userRepository.findByEmail(email);
        if (userOpt.isPresent()) {
            User user = userOpt.get();
            resetTokenRepository.deleteByUserIdAndUsedAtIsNull(user.getId());

            byte[] randomBytes = new byte[32];
            SECURE_RANDOM.nextBytes(randomBytes);
            String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);
            String rawCode = String.format(Locale.ROOT, "%06d", SECURE_RANDOM.nextInt(1_000_000));

            PasswordResetToken resetToken = new PasswordResetToken();
            resetToken.setUserId(user.getId());
            resetToken.setEmail(email);
            resetToken.setTokenHash(sha256Hex(rawToken));
            resetToken.setCodeHash(sha256Hex(user.getId() + ":" + rawCode));
            resetToken.setExpiresAt(Instant.now().plus(RESET_EXPIRY_MINUTES, ChronoUnit.MINUTES));
            resetTokenRepository.save(resetToken);

            String resetUrl = frontendUrl + "/reset-password?token=" + URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
            emailService.sendPasswordReset(email, user.getName(), resetUrl, rawCode);
        }

        return Map.of("message", genericMsg);
    }

    @PostMapping("/reset-password")
    public Map<String, Object> resetPassword(@Valid @RequestBody ResetPasswordRequest req) {
        boolean hasToken = req.token() != null && !req.token().isBlank();
        boolean hasCode = req.email() != null && !req.email().isBlank() && req.code() != null && !req.code().isBlank();
        if (!hasToken && !hasCode) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "MISSING_RESET_PROOF", "Provide a reset token or email with 6-digit code.");
        }

        PasswordResetToken resetToken;
        if (hasToken) {
            resetToken = resetTokenRepository.findByTokenHash(sha256Hex(req.token().trim()))
                    .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RESET_TOKEN", "Reset link is invalid or has expired."));
            if (resetToken.getUsedAt() != null || !resetToken.getExpiresAt().isAfter(Instant.now())) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "EXPIRED_RESET_TOKEN", "Reset link has expired. Request a new one.");
            }
        } else {
            String email = req.email().trim().toLowerCase(Locale.ROOT);
            resetToken = resetTokenRepository.findFirstByEmailAndUsedAtIsNullOrderByCreatedAtDesc(email)
                    .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RESET_CODE", "Verification code is invalid or expired."));

            if (!resetToken.getExpiresAt().isAfter(Instant.now())) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "EXPIRED_RESET_CODE", "Verification code has expired. Request a new one.");
            }
            if (resetToken.getAttempts() >= MAX_CODE_ATTEMPTS) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "RESET_CODE_LOCKED", "Too many incorrect attempts. Request a new reset code.");
            }

            String expectedHash = resetToken.getCodeHash();
            String providedHash = sha256Hex(resetToken.getUserId() + ":" + req.code().trim());
            if (expectedHash == null || !MessageDigest.isEqual(
                    expectedHash.getBytes(StandardCharsets.UTF_8),
                    providedHash.getBytes(StandardCharsets.UTF_8)
            )) {
                int nextAttempts = resetToken.getAttempts() + 1;
                resetToken.setAttempts(nextAttempts);
                if (nextAttempts >= MAX_CODE_ATTEMPTS) {
                    resetToken.setUsedAt(Instant.now());
                }
                resetTokenRepository.save(resetToken);
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RESET_CODE", "Verification code is incorrect.");
            }
        }

        User user = userRepository.findById(resetToken.getUserId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user.setTokenVersion(user.getTokenVersion() + 1);
        userRepository.save(user);

        resetToken.setUsedAt(Instant.now());
        resetTokenRepository.save(resetToken);
        resetTokenRepository.deleteByUserIdAndUsedAtIsNull(user.getId());

        return Map.of("message", "Password has been reset successfully. Please sign in with your new password.");
    }

    @PostMapping("/change-password")
    public Map<String, Object> changePassword(
            @Valid @RequestBody ChangePasswordRequest req,
            Authentication authentication
    ) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        if (!passwordEncoder.matches(req.currentPassword(), user.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_CURRENT_PASSWORD", "Current password is incorrect.");
        }

        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user.setTokenVersion(user.getTokenVersion() + 1);
        user = userRepository.save(user);

        String freshToken = jwtService.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        return Map.of(
                "user", user,
                "token", freshToken,
                "message", "Password updated successfully."
        );
    }

    @GetMapping("/me")
    public Map<String, Object> me(Authentication authentication) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));
        String alias = user.getEmailAlias() != null ? user.getEmailAlias() : "";
        String ingestEmailAddress = alias.isBlank() ? "" : alias + "@" + ingestEmailDomain;
        return Map.of(
                "user", user,
                "hasIngestKey", user.getIngestKeyHash() != null && !user.getIngestKeyHash().isBlank(),
                "emailAlias", alias,
                "ingestEmailAddress", ingestEmailAddress,
                "ingestEmailDomain", ingestEmailDomain
        );
    }

    @PostMapping("/email-alias")
    public Map<String, Object> generateEmailAlias(Authentication authentication) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        String alias = generateRandomAlias();
        user.setEmailAlias(alias);
        userRepository.save(user);

        return Map.of(
                "emailAlias", alias,
                "ingestEmailAddress", alias + "@" + ingestEmailDomain,
                "ingestEmailDomain", ingestEmailDomain
        );
    }

    @DeleteMapping("/email-alias")
    public Map<String, Object> revokeEmailAlias(Authentication authentication) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        user.setEmailAlias(null);
        userRepository.save(user);

        return Map.of("revoked", true);
    }

    @PostMapping("/ingest-key")
    public Map<String, Object> generateIngestKey(Authentication authentication) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        byte[] randomBytes = new byte[24];
        SECURE_RANDOM.nextBytes(randomBytes);
        String rawKey = "div_ing_" + Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);
        user.setIngestKeyHash(sha256Hex(rawKey));
        userRepository.save(user);

        return Map.of("ingestKey", rawKey);
    }

    @DeleteMapping("/ingest-key")
    public Map<String, Object> revokeIngestKey(Authentication authentication) {
        String userId = (String) authentication.getPrincipal();
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

        user.setIngestKeyHash(null);
        userRepository.save(user);

        return Map.of("revoked", true);
    }

    private boolean allowResetAttempt(String email) {
        long now = System.currentTimeMillis();
        Deque<Long> timestamps = resetRateWindows.computeIfAbsent(email, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && (now - timestamps.peekFirst()) > RESET_WINDOW_MS) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= MAX_RESET_REQUESTS_PER_WINDOW) {
                return false;
            }
            timestamps.addLast(now);
            return true;
        }
    }

    private static String generateRandomAlias() {
        byte[] randomBytes = new byte[6];
        SECURE_RANDOM.nextBytes(randomBytes);
        return "div_" + HexFormat.of().formatHex(randomBytes);
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
