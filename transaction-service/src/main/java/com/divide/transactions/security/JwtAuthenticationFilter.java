package com.divide.transactions.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.bson.Document;
import org.bson.types.ObjectId;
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

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String INGEST_PREFIX = "div_ing_";

    private final JwtService jwtService;
    private final MongoTemplate mongoTemplate;

    public JwtAuthenticationFilter(JwtService jwtService, MongoTemplate mongoTemplate) {
        this.jwtService = jwtService;
        this.mongoTemplate = mongoTemplate;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String ingestHeader = request.getHeader("X-Ingest-Key");
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);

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
            try {
                String hash = sha256Hex(rawIngestKey);
                Document userDoc = mongoTemplate.findOne(
                        Query.query(Criteria.where("ingestKeyHash").is(hash)),
                        Document.class,
                        "users"
                );
                if (userDoc != null && userDoc.get("_id") != null) {
                    Object idObj = userDoc.get("_id");
                    String userId = idObj instanceof ObjectId oid ? oid.toHexString() : String.valueOf(idObj);
                    UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                            userId,
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_INGEST"))
                    );
                    SecurityContextHolder.getContext().setAuthentication(auth);
                }
            } catch (Exception ignored) {
                SecurityContextHolder.clearContext();
            }
        }

        filterChain.doFilter(request, response);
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
