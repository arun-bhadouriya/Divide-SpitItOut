package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.User;
import com.divide.api.repository.UserRepository;
import com.divide.api.security.JwtService;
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

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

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

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final String ingestEmailDomain;

    public AuthController(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            @Value("${app.ingest.email-domain:ingest.divide.app}") String ingestEmailDomain
    ) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.ingestEmailDomain = ingestEmailDomain == null || ingestEmailDomain.isBlank()
                ? "ingest.divide.app"
                : ingestEmailDomain.trim().toLowerCase(Locale.ROOT);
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

        String token = jwtService.generateToken(user.getId(), user.getEmail());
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

        String token = jwtService.generateToken(user.getId(), user.getEmail());
        return Map.of("user", user, "token", token);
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
