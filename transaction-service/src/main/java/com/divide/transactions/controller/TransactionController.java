package com.divide.transactions.controller;

import com.divide.transactions.model.DetectedTransaction;
import com.divide.transactions.repository.DetectedTransactionRepository;
import com.divide.transactions.service.TransactionParserService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

@RestController
public class TransactionController {

    public record IngestRequest(@NotBlank @Size(max = 1000) String rawText, String source, String idempotencyKey) {}
    public record MarkAddedRequest(String groupId) {}

    private final DetectedTransactionRepository repository;
    private final TransactionParserService parserService;
    private final MongoTemplate mongoTemplate;

    public TransactionController(
            DetectedTransactionRepository repository,
            TransactionParserService parserService,
            MongoTemplate mongoTemplate
    ) {
        this.repository = repository;
        this.parserService = parserService;
        this.mongoTemplate = mongoTemplate;
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok", "service", "divide-transaction-service");
    }

    private Map<String, Object> format(DetectedTransaction tx) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", tx.getId());
        out.put("rawText", tx.getRawText());
        out.put("amountCents", tx.getAmountCents());
        out.put("amount", BigDecimal.valueOf(tx.getAmountCents(), 2));
        out.put("currency", tx.getCurrency());
        out.put("merchant", tx.getMerchant());
        out.put("category", tx.getCategory());
        out.put("source", tx.getSource());
        out.put("status", tx.getStatus());
        out.put("addedGroupId", tx.getAddedGroupId());
        out.put("createdAt", tx.getCreatedAt());
        return out;
    }

    @PostMapping("/api/transactions/ingest")
    public ResponseEntity<Map<String, Object>> ingestSms(
            @Valid @RequestBody IngestRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        Optional<TransactionParserService.ParsedTransaction> parsedOpt = parserService.parseDebitSms(req.rawText());

        if (parsedOpt.isEmpty()) {
            return ResponseEntity.ok(Map.of(
                    "ignored", true,
                    "reason", "SMS is not a recognizable debit transaction"
            ));
        }

        TransactionParserService.ParsedTransaction parsed = parsedOpt.get();
        String normalizedText = req.rawText().trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        String fpSource = (req.idempotencyKey() != null && !req.idempotencyKey().isBlank())
                ? "KEY:" + req.idempotencyKey().trim()
                : parsed.amountCents() + "|" + parsed.currency() + "|" + normalizedText;
        String fingerprint = sha256Hex(fpSource);

        Instant windowStart = Instant.now().minus(5, ChronoUnit.MINUTES);
        Optional<DetectedTransaction> duplicate = repository
                .findFirstByUserIdAndFingerprintAndCreatedAtAfterOrderByCreatedAtDesc(userId, fingerprint, windowStart);
        if (duplicate.isPresent()) {
            return ResponseEntity.ok(Map.of(
                    "ignored", true,
                    "duplicate", true,
                    "reason", "Duplicate transaction already queued",
                    "transaction", format(duplicate.get())
            ));
        }

        DetectedTransaction tx = new DetectedTransaction();
        tx.setUserId(userId);
        tx.setRawText(req.rawText().trim());
        tx.setAmountCents(parsed.amountCents());
        tx.setCurrency(parsed.currency());
        tx.setMerchant(parsed.merchant());
        tx.setCategory(parsed.category());
        tx.setSource(req.source() != null && !req.source().isBlank() ? req.source().trim() : "SMS");
        tx.setStatus(DetectedTransaction.Status.PENDING);
        tx.setFingerprint(fingerprint);

        tx = repository.save(tx);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "ignored", false,
                "transaction", format(tx)
        ));
    }

    @GetMapping("/api/transactions/pending")
    public Map<String, Object> listPending(Authentication auth) {
        String userId = (String) auth.getPrincipal();
        List<Map<String, Object>> items = repository
                .findByUserIdAndStatusOrderByCreatedAtDesc(userId, DetectedTransaction.Status.PENDING)
                .stream()
                .map(this::format)
                .toList();
        return Map.of("transactions", items);
    }

    @PostMapping("/api/transactions/{transactionId}/mark-added")
    public Map<String, Object> markAdded(
            @PathVariable String transactionId,
            @RequestBody(required = false) MarkAddedRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        DetectedTransaction tx = repository.findByIdAndUserId(transactionId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));

        if (tx.getStatus() != DetectedTransaction.Status.PENDING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Transaction has already been processed");
        }

        if (req != null && req.groupId() != null && !req.groupId().isBlank()) {
            String gid = req.groupId().trim();
            assertUserInGroup(gid, userId);
            tx.setAddedGroupId(gid);
        }

        tx.setStatus(DetectedTransaction.Status.ADDED);
        tx = repository.save(tx);
        return Map.of("transaction", format(tx));
    }

    @PostMapping("/api/transactions/{transactionId}/dismiss")
    public Map<String, Object> dismiss(@PathVariable String transactionId, Authentication auth) {
        String userId = (String) auth.getPrincipal();
        DetectedTransaction tx = repository.findByIdAndUserId(transactionId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));

        if (tx.getStatus() != DetectedTransaction.Status.PENDING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Transaction has already been processed");
        }

        tx.setStatus(DetectedTransaction.Status.DISMISSED);
        tx = repository.save(tx);
        return Map.of("transaction", format(tx));
    }

    private void assertUserInGroup(String groupId, String userId) {
        Criteria idCriteria = ObjectId.isValid(groupId)
                ? new Criteria().orOperator(Criteria.where("_id").is(new ObjectId(groupId)), Criteria.where("_id").is(groupId))
                : Criteria.where("_id").is(groupId);
        Query query = Query.query(new Criteria().andOperator(
                idCriteria,
                Criteria.where("archived").ne(true),
                Criteria.where("members.userId").is(userId)
        ));
        Document groupDoc = mongoTemplate.findOne(query, Document.class, "groups");
        if (groupDoc == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Group not found or user is not a member");
        }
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
