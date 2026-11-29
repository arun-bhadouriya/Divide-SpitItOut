package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.ActivityLog;
import com.divide.api.model.Group;
import com.divide.api.model.Settlement;
import com.divide.api.repository.SettlementRepository;
import com.divide.api.service.ActivityService;
import com.divide.api.service.BalanceService;
import com.divide.api.service.SplitService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/groups/{groupId}")
public class SettlementController {

    public record CreateSettlementRequest(
            @NotBlank String fromUserId,
            @NotBlank String toUserId,
            @NotNull @Positive BigDecimal amount,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 500) String note,
            Instant settledAt
    ) {}

    private final GroupController groupController;
    private final BalanceService balanceService;
    private final SettlementRepository settlementRepository;
    private final SplitService splitService;
    private final ActivityService activityService;

    public SettlementController(
            GroupController groupController,
            BalanceService balanceService,
            SettlementRepository settlementRepository,
            SplitService splitService,
            ActivityService activityService
    ) {
        this.groupController = groupController;
        this.balanceService = balanceService;
        this.settlementRepository = settlementRepository;
        this.splitService = splitService;
        this.activityService = activityService;
    }

    private Map<String, Object> formatSettlement(Settlement s) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", s.getId());
        out.put("groupId", s.getGroupId());
        out.put("fromUserId", s.getFromUserId());
        out.put("toUserId", s.getToUserId());
        out.put("amountCents", s.getAmountCents());
        out.put("amount", splitService.fromCents(s.getAmountCents()));
        out.put("currency", s.getCurrency());
        out.put("note", s.getNote());
        out.put("settledAt", s.getSettledAt());
        return out;
    }

    @GetMapping("/balances")
    public BalanceService.GroupBalanceReport getBalances(
            @PathVariable String groupId,
            @RequestParam(defaultValue = "false") boolean includeSubgroups,
            Authentication auth
    ) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        return balanceService.calculateGroupBalances(group.getId(), includeSubgroups);
    }

    @PostMapping("/settlements")
    public ResponseEntity<Map<String, Object>> recordSettlement(
            @PathVariable String groupId,
            @Valid @RequestBody CreateSettlementRequest req,
            Authentication auth
    ) {
        String actorId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, actorId);

        if (req.fromUserId().equals(req.toUserId())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SETTLEMENT", "fromUserId and toUserId must be different");
        }
        splitService.assertGroupMembers(group, List.of(req.fromUserId(), req.toUserId()));

        long amountCents = splitService.toCents(req.amount());
        if (amountCents <= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AMOUNT", "Amount must be at least 0.01");
        }
        Settlement settlement = new Settlement();
        settlement.setGroupId(group.getId());
        settlement.setFromUserId(req.fromUserId());
        settlement.setToUserId(req.toUserId());
        settlement.setAmountCents(amountCents);
        settlement.setCurrency(req.currency() != null ? req.currency().toUpperCase(Locale.ROOT) : group.getCurrency());
        settlement.setNote(req.note());
        settlement.setSettledAt(req.settledAt() != null ? req.settledAt() : Instant.now());
        settlement.setCreatedBy(actorId);

        settlement = settlementRepository.save(settlement);

        activityService.log(
                group.getId(),
                actorId,
                ActivityLog.Action.SETTLEMENT_RECORDED,
                "settlement",
                settlement.getId(),
                "Recorded settlement of " + splitService.fromCents(amountCents) + " " + settlement.getCurrency(),
                Map.of("fromUserId", req.fromUserId(), "toUserId", req.toUserId(), "amountCents", amountCents)
        );

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("settlement", formatSettlement(settlement)));
    }

    @GetMapping("/settlements")
    public Map<String, Object> listSettlements(@PathVariable String groupId, Authentication auth) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        List<Map<String, Object>> settlements = settlementRepository.findByGroupIdOrderBySettledAtDesc(group.getId())
                .stream()
                .map(this::formatSettlement)
                .toList();
        return Map.of("settlements", settlements);
    }
}
