package com.divide.api.service;

import com.divide.api.exception.ApiException;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import com.divide.api.model.Settlement;
import com.divide.api.repository.ExpenseRepository;
import com.divide.api.repository.GroupRepository;
import com.divide.api.repository.SettlementRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.*;

@Service
public class BalanceService {

    public record MemberBalance(String userId, long netCents, BigDecimal netAmount) {}
    public record SimplifiedDebt(String fromUserId, String toUserId, long amountCents, BigDecimal amount) {}
    public record CurrencyBalance(
            String currency,
            List<MemberBalance> balances,
            List<SimplifiedDebt> simplifiedDebts
    ) {}
    public record GroupBalanceReport(
            String groupId,
            String currency,
            boolean simplifyDebts,
            List<MemberBalance> balances,
            List<SimplifiedDebt> simplifiedDebts,
            List<CurrencyBalance> currencyBalances
    ) {}

    private static class Node {
        String userId;
        long amount;
        Node(String userId, long amount) {
            this.userId = userId;
            this.amount = amount;
        }
    }

    private final GroupRepository groupRepository;
    private final ExpenseRepository expenseRepository;
    private final SettlementRepository settlementRepository;
    private final SplitService splitService;

    public BalanceService(
            GroupRepository groupRepository,
            ExpenseRepository expenseRepository,
            SettlementRepository settlementRepository,
            SplitService splitService
    ) {
        this.groupRepository = groupRepository;
        this.expenseRepository = expenseRepository;
        this.settlementRepository = settlementRepository;
        this.splitService = splitService;
    }

    public List<String> collectGroupIds(Group root, boolean includeSubgroups) {
        List<String> ids = new ArrayList<>();
        Set<String> visited = new LinkedHashSet<>();
        Deque<String> queue = new ArrayDeque<>();
        visited.add(root.getId());
        queue.add(root.getId());

        while (!queue.isEmpty()) {
            String currentId = queue.poll();
            ids.add(currentId);
            if (includeSubgroups) {
                for (Group sg : groupRepository.findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(currentId)) {
                    if (visited.add(sg.getId())) {
                        queue.add(sg.getId());
                    }
                }
            }
        }
        return ids;
    }

    public List<SimplifiedDebt> simplifyDebts(Map<String, Long> netBalances) {
        List<Node> creditors = new ArrayList<>();
        List<Node> debtors = new ArrayList<>();

        for (Map.Entry<String, Long> entry : netBalances.entrySet()) {
            long val = entry.getValue();
            if (val > 0) {
                creditors.add(new Node(entry.getKey(), val));
            } else if (val < 0) {
                debtors.add(new Node(entry.getKey(), -val));
            }
        }

        creditors.sort((a, b) -> Long.compare(b.amount, a.amount));
        debtors.sort((a, b) -> Long.compare(b.amount, a.amount));

        List<SimplifiedDebt> transactions = new ArrayList<>();
        int i = 0;
        int j = 0;
        while (i < debtors.size() && j < creditors.size()) {
            Node debtor = debtors.get(i);
            Node creditor = creditors.get(j);
            long transfer = Math.min(debtor.amount, creditor.amount);
            if (transfer > 0) {
                transactions.add(new SimplifiedDebt(
                        debtor.userId,
                        creditor.userId,
                        transfer,
                        BigDecimal.valueOf(transfer, 2)
                ));
            }
            debtor.amount -= transfer;
            creditor.amount -= transfer;
            if (debtor.amount == 0) i++;
            if (creditor.amount == 0) j++;
        }
        return transactions;
    }

    public List<SimplifiedDebt> computeDirectDebts(
            List<Expense> expenses,
            List<Settlement> settlements
    ) {
        Map<String, Map<String, Long>> pairLedger = new LinkedHashMap<>();

        for (Expense expense : expenses) {
            List<Expense.Payer> payers = expense.getPaidBy();
            if (payers == null || payers.isEmpty()) continue;

            List<BigDecimal> payerWeights = payers.stream()
                    .map(p -> BigDecimal.valueOf(p.getAmountCents()))
                    .toList();

            for (Expense.Split split : expense.getSplits()) {
                long splitCents = split.getAmountCents();
                if (splitCents <= 0) continue;

                long[] sharesToPayers = splitService.allocateByWeights(splitCents, payerWeights);
                for (int k = 0; k < payers.size(); k++) {
                    String payerId = payers.get(k).getUserId();
                    long owed = sharesToPayers[k];
                    if (owed > 0 && !split.getUserId().equals(payerId)) {
                        addPairDebt(pairLedger, split.getUserId(), payerId, owed);
                    }
                }
            }
        }

        for (Settlement s : settlements) {
            if (s.getAmountCents() > 0 && !s.getFromUserId().equals(s.getToUserId())) {
                // Settlement fromUser -> toUser reduces debt fromUser owes toUser
                addPairDebt(pairLedger, s.getToUserId(), s.getFromUserId(), s.getAmountCents());
            }
        }

        List<SimplifiedDebt> result = new ArrayList<>();
        Set<String> seenPairs = new HashSet<>();
        for (String u1 : pairLedger.keySet()) {
            for (String u2 : pairLedger.get(u1).keySet()) {
                String canonical = u1.compareTo(u2) <= 0 ? u1 + "|" + u2 : u2 + "|" + u1;
                if (!seenPairs.add(canonical)) continue;

                long u1OwesU2 = pairLedger.getOrDefault(u1, Map.of()).getOrDefault(u2, 0L);
                long u2OwesU1 = pairLedger.getOrDefault(u2, Map.of()).getOrDefault(u1, 0L);
                long net = u1OwesU2 - u2OwesU1;
                if (net > 0) {
                    result.add(new SimplifiedDebt(u1, u2, net, BigDecimal.valueOf(net, 2)));
                } else if (net < 0) {
                    result.add(new SimplifiedDebt(u2, u1, -net, BigDecimal.valueOf(-net, 2)));
                }
            }
        }
        return result;
    }

    private void addPairDebt(Map<String, Map<String, Long>> ledger, String from, String to, long amount) {
        ledger.computeIfAbsent(from, k -> new LinkedHashMap<>())
                .merge(to, amount, Long::sum);
    }

    public GroupBalanceReport calculateGroupBalances(String groupId, boolean includeSubgroups) {
        Group group = groupRepository.findById(groupId)
                .filter(g -> !g.isArchived())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND", "Group not found"));

        String primaryCurrency = group.getCurrency() != null
                ? group.getCurrency().toUpperCase(Locale.ROOT)
                : "USD";

        List<String> groupIds = collectGroupIds(group, includeSubgroups);

        Map<String, Map<String, Long>> netByCurrency = new LinkedHashMap<>();
        Map<String, List<Expense>> expensesByCurrency = new LinkedHashMap<>();
        Map<String, List<Settlement>> settlementsByCurrency = new LinkedHashMap<>();

        Map<String, Long> primaryNet = new LinkedHashMap<>();
        for (Group.Member m : group.getMembers()) {
            primaryNet.put(m.getUserId(), 0L);
        }
        netByCurrency.put(primaryCurrency, primaryNet);

        for (Expense expense : expenseRepository.findByGroupIdInAndDeletedFalse(groupIds)) {
            String curr = expense.getCurrency() != null
                    ? expense.getCurrency().toUpperCase(Locale.ROOT)
                    : primaryCurrency;
            expensesByCurrency.computeIfAbsent(curr, k -> new ArrayList<>()).add(expense);
            Map<String, Long> netMap = netByCurrency.computeIfAbsent(curr, k -> new LinkedHashMap<>());

            for (Expense.Payer payer : expense.getPaidBy()) {
                netMap.merge(payer.getUserId(), payer.getAmountCents(), Long::sum);
            }
            for (Expense.Split split : expense.getSplits()) {
                netMap.merge(split.getUserId(), -split.getAmountCents(), Long::sum);
            }
        }

        for (Settlement settlement : settlementRepository.findByGroupIdIn(groupIds)) {
            String curr = settlement.getCurrency() != null
                    ? settlement.getCurrency().toUpperCase(Locale.ROOT)
                    : primaryCurrency;
            settlementsByCurrency.computeIfAbsent(curr, k -> new ArrayList<>()).add(settlement);
            Map<String, Long> netMap = netByCurrency.computeIfAbsent(curr, k -> new LinkedHashMap<>());

            netMap.merge(settlement.getFromUserId(), settlement.getAmountCents(), Long::sum);
            netMap.merge(settlement.getToUserId(), -settlement.getAmountCents(), Long::sum);
        }

        List<CurrencyBalance> currencyBalances = new ArrayList<>();
        CurrencyBalance primaryReport = null;

        for (Map.Entry<String, Map<String, Long>> entry : netByCurrency.entrySet()) {
            String curr = entry.getKey();
            Map<String, Long> netMap = entry.getValue();
            List<MemberBalance> balances = netMap.entrySet().stream()
                    .map(e -> new MemberBalance(e.getKey(), e.getValue(), BigDecimal.valueOf(e.getValue(), 2)))
                    .toList();

            List<SimplifiedDebt> debts = group.isSimplifyDebts()
                    ? simplifyDebts(netMap)
                    : computeDirectDebts(
                            expensesByCurrency.getOrDefault(curr, List.of()),
                            settlementsByCurrency.getOrDefault(curr, List.of())
                    );

            CurrencyBalance cb = new CurrencyBalance(curr, balances, debts);
            currencyBalances.add(cb);
            if (curr.equals(primaryCurrency)) {
                primaryReport = cb;
            }
        }

        if (primaryReport == null) {
            primaryReport = new CurrencyBalance(primaryCurrency, List.of(), List.of());
        }

        return new GroupBalanceReport(
                group.getId(),
                primaryCurrency,
                group.isSimplifyDebts(),
                primaryReport.balances(),
                primaryReport.simplifiedDebts(),
                currencyBalances
        );
    }
}
