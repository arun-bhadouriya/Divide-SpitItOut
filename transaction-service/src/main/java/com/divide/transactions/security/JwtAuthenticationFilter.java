package com.divide.transactions.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String INGEST_PREFIX = "div_ing_";

    private final JwtService jwtService;
    private final MongoTemplate mongoTemplate;
    private final String emailWorkerSecret;

    public JwtAuthenticationFilter(
            JwtService jwtService,
            MongoTemplate mongoTemplate,
            @Value("${app.email-worker.secret:}") String emailWorkerSecret
    ) {
        this.jwtService = jwtService;
        this.mongoTemplate = mongoTemplate;
        this.emailWorkerSecret = emailWorkerSecret == null ? "" : emailWorkerSecret.trim();
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String workerSecretHeader = request.getHeader("X-Email-Worker-Secret");
        String emailAliasHeader = request.getHeader("X-Email-Alias");
        String ingestHeader = request.getHeader("X-Ingest-Key");
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);

        if (!emailWorkerSecret.isEmpty()
                && workerSecretHeader != null
                && emailAliasHeader != null
                && !emailAliasHeader.isBlank()
                && constantTimeEquals(emailWorkerSecret, workerSecretHeader.trim())) {
            String alias = emailAliasHeader.trim().toLowerCase(Locale.ROOT);
            int atIdx = alias.indexOf('@');
            if (atIdx > 0) {
                alias = alias.substring(0, atIdx);
            }
            authenticateUserByCriteria(Criteria.where("emailAlias").is(alias), "ROLE_INGEST");
            filterChain.doFilter(request, response);
            return;
        }

        String rawIngestKey = null;
        if (ingestHeader != null && !ingestHeader.isBlank()) {
            rawIngestKey = ingestHeader.trim();
        } else if (authHeader != null && authHeader.startsWith("Bearer ")) {
            String bearer = authHeader.substring(7).trim();
            if (bearer.startsWith(INGEST_PREFIX)) {
                rawIngestKey = bearer;
            } else {
                try {
                    String userId = jwtService.extractUserId(bearer);
                    if (userId != null && SecurityContextHolder.getContext().getAuthentication() == null) {
                        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                                userId,
                                null,
                                List.of(new SimpleGrantedAuthority("ROLE_USER"))
                        );
                        SecurityContextHolder.getContext().setAuthentication(auth);
                    }
                } catch (Exception ignored) {
                    SecurityContextHolder.clearContext();
                }
            }
        }

        if (rawIngestKey != null && SecurityContextHolder.getContext().getAuthentication() == null) {
            authenticateUserByCriteria(Criteria.where("ingestKeyHash").is(sha256Hex(rawIngestKey)), "ROLE_INGEST");
        }

        filterChain.doFilter(request, response);
    }

    private void authenticateUserByCriteria(Criteria criteria, String role) {
        try {
            Document userDoc = mongoTemplate.findOne(Query.query(criteria), Document.class, "users");
            if (userDoc != null && userDoc.get("_id") != null) {
                Object idObj = userDoc.get("_id");
                String userId = idObj instanceof ObjectId oid ? oid.toHexString() : String.valueOf(idObj);
                UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                        userId,
                        null,
                        List.of(new SimpleGrantedAuthority(role))
                );
                SecurityContextHolder.getContext().setAuthentication(auth);
            }
        } catch (Exception ignored) {
            SecurityContextHolder.clearContext();
        }
    }

    private static boolean constantTimeEquals(String a, String b) {
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8)
        );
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
