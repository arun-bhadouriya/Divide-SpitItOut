package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.DetectedTransaction;
import com.divide.api.repository.DetectedTransactionRepository;
import com.divide.api.service.SplitService;
import com.divide.api.service.TransactionParserService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/transactions")
public class TransactionController {

    public record IngestRequest(@NotBlank String rawText, String source) {}
    public record MarkAddedRequest(String groupId) {}

    private final DetectedTransactionRepository repository;
    private final TransactionParserService parserService;
    private final SplitService splitService;

    public TransactionController(
            DetectedTransactionRepository repository,
            TransactionParserService parserService,
            SplitService splitService
    ) {
        this.repository = repository;
        this.parserService = parserService;
        this.splitService = splitService;
    }

    private Map<String, Object> format(DetectedTransaction tx) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", tx.getId());
        out.put("rawText", tx.getRawText());
        out.put("amountCents", tx.getAmountCents());
        out.put("amount", splitService.fromCents(tx.getAmountCents()));
        out.put("currency", tx.getCurrency());
        out.put("merchant", tx.getMerchant());
        out.put("category", tx.getCategory());
        out.put("source", tx.getSource());
        out.put("status", tx.getStatus());
        out.put("addedGroupId", tx.getAddedGroupId());
        out.put("createdAt", tx.getCreatedAt());
        return out;
    }

    @PostMapping("/ingest")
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
        DetectedTransaction tx = new DetectedTransaction();
        tx.setUserId(userId);
        tx.setRawText(req.rawText().trim());
        tx.setAmountCents(parsed.amountCents());
        tx.setCurrency(parsed.currency());
        tx.setMerchant(parsed.merchant());
        tx.setCategory(parsed.category());
        tx.setSource(req.source() != null && !req.source().isBlank() ? req.source().trim() : "SMS");
        tx.setStatus(DetectedTransaction.Status.PENDING);

        tx = repository.save(tx);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "ignored", false,
                "transaction", format(tx)
        ));
    }

    @GetMapping("/pending")
    public Map<String, Object> listPending(Authentication auth) {
        String userId = (String) auth.getPrincipal();
        List<Map<String, Object>> items = repository
                .findByUserIdAndStatusOrderByCreatedAtDesc(userId, DetectedTransaction.Status.PENDING)
                .stream()
                .map(this::format)
                .toList();
        return Map.of("transactions", items);
    }

    @PostMapping("/{transactionId}/mark-added")
    public Map<String, Object> markAdded(
            @PathVariable String transactionId,
            @RequestBody(required = false) MarkAddedRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        DetectedTransaction tx = repository.findByIdAndUserId(transactionId, userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "TRANSACTION_NOT_FOUND", "Transaction not found"));

        tx.setStatus(DetectedTransaction.Status.ADDED);
        if (req != null && req.groupId() != null) {
            tx.setAddedGroupId(req.groupId());
        }
        tx = repository.save(tx);
        return Map.of("transaction", format(tx));
    }

    @PostMapping("/{transactionId}/dismiss")
    public Map<String, Object> dismiss(@PathVariable String transactionId, Authentication auth) {
        String userId = (String) auth.getPrincipal();
        DetectedTransaction tx = repository.findByIdAndUserId(transactionId, userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "TRANSACTION_NOT_FOUND", "Transaction not found"));

        tx.setStatus(DetectedTransaction.Status.DISMISSED);
        tx = repository.save(tx);
        return Map.of("transaction", format(tx));
    }
}
