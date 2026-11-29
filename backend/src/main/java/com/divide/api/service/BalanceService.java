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
    public record GroupBalanceReport(
            String groupId,
            String currency,
            List<MemberBalance> balances,
            List<SimplifiedDebt> simplifiedDebts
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

    public BalanceService(
            GroupRepository groupRepository,
            ExpenseRepository expenseRepository,
            SettlementRepository settlementRepository
    ) {
        this.groupRepository = groupRepository;
        this.expenseRepository = expenseRepository;
        this.settlementRepository = settlementRepository;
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

    public GroupBalanceReport calculateGroupBalances(String groupId, boolean includeSubgroups) {
        Group group = groupRepository.findById(groupId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND", "Group not found"));

        List<String> groupIds = new ArrayList<>();
        groupIds.add(group.getId());
        if (includeSubgroups) {
            groupRepository.findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(group.getId())
                    .forEach(sg -> groupIds.add(sg.getId()));
        }

        Map<String, Long> netMap = new LinkedHashMap<>();
        for (Group.Member m : group.getMembers()) {
            netMap.put(m.getUserId(), 0L);
        }

        for (Expense expense : expenseRepository.findByGroupIdInAndDeletedFalse(groupIds)) {
            for (Expense.Payer payer : expense.getPaidBy()) {
                netMap.merge(payer.getUserId(), payer.getAmountCents(), Long::sum);
            }
            for (Expense.Split split : expense.getSplits()) {
                netMap.merge(split.getUserId(), -split.getAmountCents(), Long::sum);
            }
        }

        for (Settlement settlement : settlementRepository.findByGroupIdIn(groupIds)) {
            netMap.merge(settlement.getFromUserId(), settlement.getAmountCents(), Long::sum);
            netMap.merge(settlement.getToUserId(), -settlement.getAmountCents(), Long::sum);
        }

        List<MemberBalance> balances = netMap.entrySet().stream()
                .map(e -> new MemberBalance(e.getKey(), e.getValue(), BigDecimal.valueOf(e.getValue(), 2)))
                .toList();

        return new GroupBalanceReport(
                group.getId(),
                group.getCurrency(),
                balances,
                simplifyDebts(netMap)
        );
    }
}
