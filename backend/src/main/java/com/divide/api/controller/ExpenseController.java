package com.divide.api.controller;

import com.divide.api.exception.ApiException;
import com.divide.api.model.ActivityLog;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import com.divide.api.repository.ExpenseRepository;
import com.divide.api.repository.GroupRepository;
import com.divide.api.service.ActivityService;
import com.divide.api.service.BalanceService;
import com.divide.api.service.SplitService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.bson.Document;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.*;
import java.util.regex.Pattern;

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
    private final ExpenseRepository expenseRepository;
    private final SplitService splitService;
    private final BalanceService balanceService;
    private final ActivityService activityService;
    private final MongoTemplate mongoTemplate;

    public ExpenseController(
            GroupController groupController,
            ExpenseRepository expenseRepository,
            SplitService splitService,
            BalanceService balanceService,
            ActivityService activityService,
            MongoTemplate mongoTemplate
    ) {
        this.groupController = groupController;
        this.expenseRepository = expenseRepository;
        this.splitService = splitService;
        this.balanceService = balanceService;
        this.activityService = activityService;
        this.mongoTemplate = mongoTemplate;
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
        expense.setCategory(req.category() != null && !req.category().isBlank()
                ? req.category().trim().toLowerCase(Locale.ROOT)
                : "general");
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
            @RequestParam(defaultValue = "UTC") String tz,
            @RequestParam(defaultValue = "false") boolean includeSubgroups,
            Authentication auth
    ) {
        Group group = groupController.getAuthorizedGroup(groupId, (String) auth.getPrincipal());
        int safePage = Math.max(page, 1);
        int safeLimit = Math.min(Math.max(limit, 1), 100);

        ZoneId zoneId;
        try {
            zoneId = ZoneId.of(tz);
        } catch (Exception ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_TIMEZONE", "Invalid timezone: " + tz);
        }

        List<String> groupIds = balanceService.collectGroupIds(group, includeSubgroups);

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

        List<Criteria> criteriaList = new ArrayList<>();
        criteriaList.add(Criteria.where("groupId").in(groupIds));
        criteriaList.add(Criteria.where("deleted").is(false));
        if (catFilter != null) {
            criteriaList.add(Criteria.where("category").regex("^" + Pattern.quote(catFilter) + "$", "i"));
        }
        if (!selectedMonths.isEmpty()) {
            List<Criteria> monthCriteria = new ArrayList<>();
            for (YearMonth ym : selectedMonths) {
                Instant start = ym.atDay(1).atStartOfDay(zoneId).toInstant();
                Instant end = ym.plusMonths(1).atDay(1).atStartOfDay(zoneId).toInstant();
                monthCriteria.add(Criteria.where("date").gte(start).lt(end));
                monthCriteria.add(new Criteria().andOperator(
                        Criteria.where("date").is(null),
                        Criteria.where("createdAt").gte(start).lt(end)
                ));
            }
            criteriaList.add(new Criteria().orOperator(monthCriteria.toArray(new Criteria[0])));
        }
        Criteria combined = new Criteria().andOperator(criteriaList.toArray(new Criteria[0]));

        long total = mongoTemplate.count(new Query(combined), Expense.class);
        Query pagedQuery = new Query(combined).with(PageRequest.of(
                safePage - 1,
                safeLimit,
                Sort.by(Sort.Direction.DESC, "date", "createdAt")
        ));
        List<Expense> pageItems = mongoTemplate.find(pagedQuery, Expense.class);

        Aggregation agg = Aggregation.newAggregation(
                Aggregation.match(combined),
                Aggregation.group("currency").sum("amountCents").as("totalCents")
        );
        List<Document> aggDocs = mongoTemplate.aggregate(agg, "expenses", Document.class).getMappedResults();

        String primaryCurrency = group.getCurrency() != null ? group.getCurrency().toUpperCase(Locale.ROOT) : "USD";
        Map<String, BigDecimal> totalSpendByCurrency = new LinkedHashMap<>();
        long primarySpendCents = 0L;
        for (Document doc : aggDocs) {
            String curr = doc.getString("_id");
            String normCurr = curr != null ? curr.toUpperCase(Locale.ROOT) : primaryCurrency;
            long cents = doc.get("totalCents") instanceof Number n ? n.longValue() : 0L;
            totalSpendByCurrency.put(normCurr, splitService.fromCents(cents));
            if (normCurr.equals(primaryCurrency)) {
                primarySpendCents += cents;
            }
        }

        return Map.of(
                "expenses", pageItems.stream().map(this::formatExpense).toList(),
                "totalSpendCents", primarySpendCents,
                "totalSpend", splitService.fromCents(primarySpendCents),
                "totalSpendByCurrency", totalSpendByCurrency,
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
        if (nextAmountCents <= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AMOUNT", "Amount must be greater than zero");
        }
        Expense.SplitType nextSplitType = req.splitType() != null ? req.splitType() : expense.getSplitType();

        if (req.description() != null && !req.description().isBlank()) expense.setDescription(req.description().trim());
        if (req.category() != null && !req.category().isBlank()) expense.setCategory(req.category().trim().toLowerCase(Locale.ROOT));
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
