package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.ActivityLog;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import com.divide.api.repository.ExpenseRepository;
import com.divide.api.repository.GroupRepository;
import com.divide.api.service.ActivityService;
import com.divide.api.service.SplitService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.*;

@RestController
@RequestMapping("/api/groups/{groupId}/expenses")
public class ExpenseController {

    public record CreateExpenseRequest(
            @NotBlank @Size(max = 200) String description,
            @Size(max = 50) String category,
            @NotNull @Positive BigDecimal amount,
            @Size(min = 3, max = 3) String currency,
            String paidByUserId,
            List<SplitService.PayerRequest> payers,
            Expense.SplitType splitType,
            List<SplitService.SplitRequest> splits,
            List<String> participantIds,
            Instant date,
            @Size(max = 1000) String notes
    ) {}

    public record UpdateExpenseRequest(
            @Size(max = 200) String description,
            @Size(max = 50) String category,
            @Positive BigDecimal amount,
            @Size(min = 3, max = 3) String currency,
            String paidByUserId,
            List<SplitService.PayerRequest> payers,
            Expense.SplitType splitType,
            List<SplitService.SplitRequest> splits,
            List<String> participantIds,
            Instant date,
            @Size(max = 1000) String notes
    ) {}

    private final GroupController groupController;
    private final GroupRepository groupRepository;
    private final ExpenseRepository expenseRepository;
    private final SplitService splitService;
    private final ActivityService activityService;

    public ExpenseController(
            GroupController groupController,
            GroupRepository groupRepository,
            ExpenseRepository expenseRepository,
            SplitService splitService,
            ActivityService activityService
    ) {
        this.groupController = groupController;
        this.groupRepository = groupRepository;
        this.expenseRepository = expenseRepository;
        this.splitService = splitService;
        this.activityService = activityService;
    }

    private Map<String, Object> formatExpense(Expense e) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", e.getId());
        out.put("groupId", e.getGroupId());
        out.put("description", e.getDescription());
        out.put("category", e.getCategory());
        out.put("amountCents", e.getAmountCents());
        out.put("amount", splitService.fromCents(e.getAmountCents()));
        out.put("currency", e.getCurrency());
        out.put("paidBy", e.getPaidBy().stream().map(p -> Map.of(
                "userId", p.getUserId(),
                "amountCents", p.getAmountCents(),
                "amount", splitService.fromCents(p.getAmountCents())
        )).toList());
        out.put("splitType", e.getSplitType());
        out.put("splits", e.getSplits().stream().map(s -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("userId", s.getUserId());
            m.put("amountCents", s.getAmountCents());
            m.put("amount", splitService.fromCents(s.getAmountCents()));
            if (s.getPercentage() != null) m.put("percentage", s.getPercentage());
            if (s.getShares() != null) m.put("shares", s.getShares());
            return m;
        }).toList());
        out.put("date", e.getDate());
        out.put("notes", e.getNotes());
        out.put("createdBy", e.getCreatedBy());
        out.put("createdAt", e.getCreatedAt());
        out.put("updatedAt", e.getUpdatedAt());
        return out;
    }

    // 5. Add an expense to a group
    @PostMapping
    public ResponseEntity<Map<String, Object>> addExpense(
            @PathVariable String groupId,
            @Valid @RequestBody CreateExpenseRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, userId);

        long amountCents = splitService.toCents(req.amount());
        if (amountCents <= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AMOUNT", "Amount must be greater than zero");
        }

        String defaultPayer = (req.paidByUserId() == null && (req.payers() == null || req.payers().isEmpty()))
                ? userId
                : req.paidByUserId();

        List<Expense.Payer> payers = splitService.resolvePayers(group, amountCents, defaultPayer, req.payers());
        Expense.SplitType splitType = req.splitType() != null ? req.splitType() : Expense.SplitType.EQUAL;
        List<Expense.Split> splits = splitService.computeSplits(group, amountCents, splitType, req.splits(), req.participantIds());

        Expense expense = new Expense();
        expense.setGroupId(group.getId());
        expense.setDescription(req.description().trim());
        expense.setCategory(req.category() != null ? req.category().trim() : "general");
        expense.setAmountCents(amountCents);
        expense.setCurrency(req.currency() != null ? req.currency().toUpperCase(Locale.ROOT) : group.getCurrency());
        expense.setPaidBy(payers);
        expense.setSplitType(splitType);
        expense.setSplits(splits);
        expense.setDate(req.date() != null ? req.date() : Instant.now());
        expense.setNotes(req.notes());
        expense.setCreatedBy(userId);

        expense = expenseRepository.save(expense);

        activityService.log(
                group.getId(),
                userId,
                ActivityLog.Action.EXPENSE_ADDED,
                "expense",
                expense.getId(),
                "Added expense \"" + expense.getDescription() + "\" (" + splitService.fromCents(amountCents) + " " + expense.getCurrency() + ")",
                Map.of("amountCents", amountCents, "splitType", splitType.name())
        );

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("expense", formatExpense(expense)));
    }

    // 6. Fetch all expenses for a group (with optional category & multi-month YYYY-MM filters)
    @GetMapping
    public Map<String, Object> listExpenses(
            @PathVariable String groupId,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "50") int limit,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String months,
            @RequestParam(defaultValue = "false") boolean includeSubgroups,
            Authentication auth
    ) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        int safePage = Math.max(page, 1);
        int safeLimit = Math.min(Math.max(limit, 1), 100);

        List<String> groupIds = new ArrayList<>();
        groupIds.add(group.getId());
        if (includeSubgroups) {
            groupRepository.findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(group.getId())
                    .forEach(sg -> groupIds.add(sg.getId()));
        }

        Set<YearMonth> selectedMonths = new HashSet<>();
        if (months != null && !months.isBlank()) {
            for (String m : months.split(",")) {
                String trimmed = m.trim();
                if (!trimmed.isEmpty()) {
                    try {
                        selectedMonths.add(YearMonth.parse(trimmed));
                    } catch (Exception ignored) {
                        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MONTH", "Month must be in YYYY-MM format");
                    }
                }
            }
        }

        String catFilter = (category != null && !category.isBlank()) ? category.trim().toLowerCase(Locale.ROOT) : null;

        List<Expense> filtered = expenseRepository.findByGroupIdInAndDeletedFalse(groupIds).stream()
                .filter(e -> catFilter == null || (e.getCategory() != null && e.getCategory().toLowerCase(Locale.ROOT).equals(catFilter)))
                .filter(e -> {
                    if (selectedMonths.isEmpty()) return true;
                    Instant d = e.getDate() != null ? e.getDate() : e.getCreatedAt();
                    if (d == null) return false;
                    YearMonth ym = YearMonth.from(d.atZone(ZoneOffset.UTC));
                    return selectedMonths.contains(ym);
                })
                .sorted(Comparator.comparing(Expense::getDate, Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(Expense::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        long totalSpendCents = filtered.stream().mapToLong(Expense::getAmountCents).sum();
        int total = filtered.size();
        int fromIdx = Math.min((safePage - 1) * safeLimit, total);
        int toIdx = Math.min(fromIdx + safeLimit, total);
        List<Expense> pageItems = filtered.subList(fromIdx, toIdx);

        return Map.of(
                "expenses", pageItems.stream().map(this::formatExpense).toList(),
                "totalSpendCents", totalSpendCents,
                "totalSpend", splitService.fromCents(totalSpendCents),
                "pagination", Map.of(
                        "page", safePage,
                        "limit", safeLimit,
                        "total", total,
                        "totalPages", (int) Math.ceil((double) total / safeLimit)
                )
        );
    }

    @GetMapping("/{expenseId}")
    public Map<String, Object> getExpense(
            @PathVariable String groupId,
            @PathVariable String expenseId,
            Authentication auth
    ) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        Expense expense = expenseRepository.findByIdAndGroupIdAndDeletedFalse(expenseId, group.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "EXPENSE_NOT_FOUND", "Expense not found"));
        return Map.of("expense", formatExpense(expense));
    }

    @PatchMapping("/{expenseId}")
    public Map<String, Object> updateExpense(
            @PathVariable String groupId,
            @PathVariable String expenseId,
            @Valid @RequestBody UpdateExpenseRequest req,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, userId);
        Expense expense = expenseRepository.findByIdAndGroupIdAndDeletedFalse(expenseId, group.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "EXPENSE_NOT_FOUND", "Expense not found"));

        long nextAmountCents = req.amount() != null ? splitService.toCents(req.amount()) : expense.getAmountCents();
        Expense.SplitType nextSplitType = req.splitType() != null ? req.splitType() : expense.getSplitType();

        if (req.description() != null) expense.setDescription(req.description().trim());
        if (req.category() != null) expense.setCategory(req.category().trim());
        if (req.currency() != null) expense.setCurrency(req.currency().toUpperCase(Locale.ROOT));
        if (req.date() != null) expense.setDate(req.date());
        if (req.notes() != null) expense.setNotes(req.notes());

        if (req.paidByUserId() != null || (req.payers() != null && !req.payers().isEmpty())) {
            expense.setPaidBy(splitService.resolvePayers(group, nextAmountCents, req.paidByUserId(), req.payers()));
        } else if (req.amount() != null) {
            if (expense.getPaidBy().size() == 1) {
                expense.getPaidBy().get(0).setAmountCents(nextAmountCents);
            } else {
                throw new ApiException(HttpStatus.BAD_REQUEST, "PAYERS_REQUIRED", "Provide payers when updating amount on a multi-payer expense");
            }
        }

        if (req.amount() != null || req.splitType() != null || req.splits() != null || req.participantIds() != null) {
            List<String> fallbackParticipants = expense.getSplits().stream().map(Expense.Split::getUserId).toList();
            expense.setSplits(splitService.computeSplits(
                    group,
                    nextAmountCents,
                    nextSplitType,
                    req.splits(),
                    req.participantIds() != null ? req.participantIds() : fallbackParticipants
            ));
        }

        expense.setAmountCents(nextAmountCents);
        expense.setSplitType(nextSplitType);
        expense = expenseRepository.save(expense);

        activityService.log(
                group.getId(),
                userId,
                ActivityLog.Action.EXPENSE_UPDATED,
                "expense",
                expense.getId(),
                "Updated expense \"" + expense.getDescription() + "\"",
                null
        );

        return Map.of("expense", formatExpense(expense));
    }

    @DeleteMapping("/{expenseId}")
    public Map<String, String> deleteExpense(
            @PathVariable String groupId,
            @PathVariable String expenseId,
            Authentication auth
    ) {
        String userId = (String) auth.getPrincipal();
        Group group = groupController.getAuthorizedGroup(groupId, userId);
        Expense expense = expenseRepository.findByIdAndGroupIdAndDeletedFalse(expenseId, group.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "EXPENSE_NOT_FOUND", "Expense not found"));

        expense.setDeleted(true);
        expenseRepository.save(expense);

        activityService.log(
                group.getId(),
                userId,
                ActivityLog.Action.EXPENSE_DELETED,
                "expense",
                expense.getId(),
                "Deleted expense \"" + expense.getDescription() + "\"",
                null
        );

        return Map.of("message", "Expense deleted");
    }
}
