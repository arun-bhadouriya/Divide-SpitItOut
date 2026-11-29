package com.divide.api.service;

import com.divide.api.exception.ApiException;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class SplitService {

    public record PayerRequest(String userId, BigDecimal amount) {}
    public record SplitRequest(String userId, BigDecimal amount, Double percentage, Double shares) {}

    public long toCents(BigDecimal amount) {
        if (amount == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AMOUNT", "Amount is required");
        }
        return amount.multiply(BigDecimal.valueOf(100))
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    public BigDecimal fromCents(long cents) {
        return BigDecimal.valueOf(cents, 2);
    }

    /**
     * Distributes {@code totalCents} proportionally to {@code weights} using BigDecimal
     * and the Largest Remainder Method (Hamilton apportionment) so remainders go to
     * participants with the largest fractional parts rather than biasing index 0.
     */
    public long[] allocateByWeights(long totalCents, List<BigDecimal> weights) {
        int n = weights.size();
        long[] allocated = new long[n];
        if (n == 0 || totalCents == 0) {
            return allocated;
        }

        BigDecimal totalWeight = weights.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        if (totalWeight.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_WEIGHTS", "Total weight must be positive");
        }

        BigDecimal totalBd = BigDecimal.valueOf(totalCents);
        record Remainder(int index, BigDecimal fraction) {}
        List<Remainder> remainders = new ArrayList<>(n);

        long sum = 0;
        for (int i = 0; i < n; i++) {
            BigDecimal exact = totalBd.multiply(weights.get(i)).divide(totalWeight, MathContext.DECIMAL128);
            long base = exact.setScale(0, RoundingMode.DOWN).longValueExact();
            allocated[i] = base;
            sum += base;
            remainders.add(new Remainder(i, exact.subtract(BigDecimal.valueOf(base))));
        }

        long left = totalCents - sum;
        remainders.sort(
                Comparator.comparing(Remainder::fraction, Comparator.reverseOrder())
                        .thenComparingInt(Remainder::index)
        );
        for (int i = 0; i < left && i < remainders.size(); i++) {
            allocated[remainders.get(i).index()] += 1;
        }
        return allocated;
    }

    public void assertGroupMembers(Group group, List<String> userIds) {
        Set<String> memberIds = group.getMembers().stream()
                .map(Group.Member::getUserId)
                .collect(Collectors.toSet());
        for (String id : userIds) {
            if (!memberIds.contains(id)) {
                throw new ApiException(
                        HttpStatus.BAD_REQUEST,
                        "USER_NOT_IN_GROUP",
                        "User \"" + id + "\" is not a member of group \"" + group.getName() + "\""
                );
            }
        }
    }

    public List<Expense.Payer> resolvePayers(
            Group group,
            long totalAmountCents,
            String paidByUserId,
            List<PayerRequest> payers
    ) {
        if (payers != null && !payers.isEmpty()) {
            assertGroupMembers(group, payers.stream().map(PayerRequest::userId).toList());
            List<Expense.Payer> resolved = new ArrayList<>();
            long sum = 0;
            for (PayerRequest p : payers) {
                long cents = toCents(p.amount());
                if (cents <= 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PAYER_AMOUNT", "Each payer amount must be positive");
                }
                sum += cents;
                resolved.add(new Expense.Payer(p.userId(), cents));
            }
            if (sum != totalAmountCents) {
                throw new ApiException(
                        HttpStatus.BAD_REQUEST,
                        "INVALID_PAYERS_SUM",
                        "Payer amounts must equal total expense"
                );
            }
            return resolved;
        }

        if (paidByUserId != null && !paidByUserId.isBlank()) {
            assertGroupMembers(group, List.of(paidByUserId));
            return List.of(new Expense.Payer(paidByUserId, totalAmountCents));
        }

        throw new ApiException(HttpStatus.BAD_REQUEST, "MISSING_PAYER", "Provide either paidByUserId or payers");
    }

    public List<Expense.Split> computeSplits(
            Group group,
            long totalAmountCents,
            Expense.SplitType splitType,
            List<SplitRequest> splitRequests,
            List<String> participantIds
    ) {
        if (splitType == Expense.SplitType.EQUAL) {
            List<String> ids;
            if (splitRequests != null && !splitRequests.isEmpty()) {
                ids = splitRequests.stream().map(SplitRequest::userId).toList();
            } else if (participantIds != null && !participantIds.isEmpty()) {
                ids = participantIds;
            } else {
                ids = group.getMembers().stream().map(Group.Member::getUserId).toList();
            }

            List<String> uniqueIds = new ArrayList<>(new LinkedHashSet<>(ids));
            if (uniqueIds.isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "MISSING_PARTICIPANTS", "At least one participant is required");
            }
            assertGroupMembers(group, uniqueIds);

            long base = totalAmountCents / uniqueIds.size();
            long remainder = totalAmountCents % uniqueIds.size();
            List<Expense.Split> result = new ArrayList<>();
            for (int i = 0; i < uniqueIds.size(); i++) {
                long share = base + (i < remainder ? 1 : 0);
                result.add(new Expense.Split(uniqueIds.get(i), share, null, null));
            }
            return result;
        }

        if (splitRequests == null || splitRequests.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "MISSING_SPLITS", "Split details are required for " + splitType);
        }

        assertGroupMembers(group, splitRequests.stream().map(SplitRequest::userId).toList());

        if (splitType == Expense.SplitType.EXACT) {
            List<Expense.Split> result = new ArrayList<>();
            long sum = 0;
            for (SplitRequest s : splitRequests) {
                if (s.amount() == null || s.amount().compareTo(BigDecimal.ZERO) < 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SPLIT", "Exact split requires non-negative amount");
                }
                long cents = toCents(s.amount());
                sum += cents;
                result.add(new Expense.Split(s.userId(), cents, null, null));
            }
            if (sum != totalAmountCents) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SPLIT_SUM", "Exact splits must equal total expense");
            }
            return result;
        }

        if (splitType == Expense.SplitType.PERCENTAGE) {
            BigDecimal totalPct = BigDecimal.ZERO;
            List<BigDecimal> weights = new ArrayList<>(splitRequests.size());
            for (SplitRequest s : splitRequests) {
                if (s.percentage() == null || !Double.isFinite(s.percentage()) || s.percentage() < 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PERCENTAGE", "Percentage must be non-negative");
                }
                BigDecimal pct = BigDecimal.valueOf(s.percentage());
                totalPct = totalPct.add(pct);
                weights.add(pct);
            }
            if (totalPct.subtract(BigDecimal.valueOf(100)).abs().compareTo(new BigDecimal("0.01")) > 0) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PERCENTAGE_SUM", "Percentages must sum to 100");
            }

            long[] centsAlloc = allocateByWeights(totalAmountCents, weights);
            List<Expense.Split> result = new ArrayList<>(splitRequests.size());
            for (int i = 0; i < splitRequests.size(); i++) {
                SplitRequest s = splitRequests.get(i);
                result.add(new Expense.Split(s.userId(), centsAlloc[i], s.percentage(), null));
            }
            return result;
        }

        if (splitType == Expense.SplitType.SHARES) {
            List<BigDecimal> weights = new ArrayList<>(splitRequests.size());
            for (SplitRequest s : splitRequests) {
                if (s.shares() == null || !Double.isFinite(s.shares()) || s.shares() <= 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SHARES", "Shares must be positive");
                }
                weights.add(BigDecimal.valueOf(s.shares()));
            }

            long[] centsAlloc = allocateByWeights(totalAmountCents, weights);
            List<Expense.Split> result = new ArrayList<>(splitRequests.size());
            for (int i = 0; i < splitRequests.size(); i++) {
                SplitRequest s = splitRequests.get(i);
                result.add(new Expense.Split(s.userId(), centsAlloc[i], null, s.shares()));
            }
            return result;
        }

        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SPLIT_TYPE", "Unsupported split type");
    }
}
