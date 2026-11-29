package com.divide.api;

import com.divide.api.exception.ApiException;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import com.divide.api.model.Settlement;
import com.divide.api.service.BalanceService;
import com.divide.api.service.SplitService;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SplitServiceAndBalanceUnitTest {

    private final SplitService splitService = new SplitService();

    private Group makeGroup(String... memberIds) {
        Group g = new Group();
        g.setId("g1");
        g.setName("Test Group");
        for (String id : memberIds) {
            g.getMembers().add(new Group.Member(id, Group.Role.MEMBER));
        }
        return g;
    }

    @Test
    void sharesSplitUsesLargestRemainderMethodWithoutIndexZeroBias() {
        Group group = makeGroup("u1", "u2", "u3");
        // 100 cents split with weights 1, 2, 2 => exact quotas: 20.0, 40.0, 40.0
        List<Expense.Split> exact = splitService.computeSplits(
                group,
                100L,
                Expense.SplitType.SHARES,
                List.of(
                        new SplitService.SplitRequest("u1", null, null, 1.0),
                        new SplitService.SplitRequest("u2", null, null, 2.0),
                        new SplitService.SplitRequest("u3", null, null, 2.0)
                ),
                null
        );
        assertThat(exact).extracting(Expense.Split::getAmountCents).containsExactly(20L, 40L, 40L);

        // 100 cents split with weights 1, 3, 3 (sum 7) => 14.28, 42.85, 42.85 -> remainders go to u2 & u3, NOT u1!
        List<Expense.Split> fair = splitService.computeSplits(
                group,
                100L,
                Expense.SplitType.SHARES,
                List.of(
                        new SplitService.SplitRequest("u1", null, null, 1.0),
                        new SplitService.SplitRequest("u2", null, null, 3.0),
                        new SplitService.SplitRequest("u3", null, null, 3.0)
                ),
                null
        );
        assertThat(fair).extracting(Expense.Split::getAmountCents).containsExactly(14L, 43L, 43L);
    }

    @Test
    void multiPayerResolutionValidatesTotalAndAssignsAmounts() {
        Group group = makeGroup("u1", "u2");
        List<Expense.Payer> payers = splitService.resolvePayers(
                group,
                10000L,
                null,
                List.of(
                        new SplitService.PayerRequest("u1", new BigDecimal("60.00")),
                        new SplitService.PayerRequest("u2", new BigDecimal("40.00"))
                )
        );
        assertThat(payers).hasSize(2);
        assertThat(payers.get(0).getAmountCents()).isEqualTo(6000L);
        assertThat(payers.get(1).getAmountCents()).isEqualTo(4000L);

        assertThatThrownBy(() -> splitService.resolvePayers(
                group,
                10000L,
                null,
                List.of(new SplitService.PayerRequest("u1", new BigDecimal("50.00")))
        )).isInstanceOf(ApiException.class);
    }

    @Test
    void computeDirectDebtsPreservesPairwiseDebtsAndAppliesSettlements() {
        BalanceService balanceService = new BalanceService(null, null, null, splitService);

        // Expense 1: Alice paid 60 -> Alice 30, Bob 30 (Bob owes Alice 30)
        Expense e1 = new Expense();
        e1.setPaidBy(List.of(new Expense.Payer("alice", 6000)));
        e1.setSplits(List.of(
                new Expense.Split("alice", 3000, null, null),
                new Expense.Split("bob", 3000, null, null)
        ));

        // Expense 2: Bob paid 40 -> Bob 20, Charlie 20 (Charlie owes Bob 20)
        Expense e2 = new Expense();
        e2.setPaidBy(List.of(new Expense.Payer("bob", 4000)));
        e2.setSplits(List.of(
                new Expense.Split("bob", 2000, null, null),
                new Expense.Split("charlie", 2000, null, null)
        ));

        // Settlement: Bob pays Alice 10 -> Bob owes Alice 20, Charlie still owes Bob 20
        Settlement s1 = new Settlement();
        s1.setFromUserId("bob");
        s1.setToUserId("alice");
        s1.setAmountCents(1000);

        List<BalanceService.SimplifiedDebt> direct = balanceService.computeDirectDebts(List.of(e1, e2), List.of(s1));
        assertThat(direct).hasSize(2);
        assertThat(direct).anyMatch(d -> d.fromUserId().equals("bob") && d.toUserId().equals("alice") && d.amountCents() == 2000);
        assertThat(direct).anyMatch(d -> d.fromUserId().equals("charlie") && d.toUserId().equals("bob") && d.amountCents() == 2000);
    }
}
