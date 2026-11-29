package com.divide.api.service;

import com.divide.api.exception.ApiException;
import com.divide.api.model.Expense;
import com.divide.api.model.Group;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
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
            double totalPct = 0;
            for (SplitRequest s : splitRequests) {
                if (s.percentage() == null || s.percentage() < 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PERCENTAGE", "Percentage must be non-negative");
                }
                totalPct += s.percentage();
            }
            if (Math.abs(totalPct - 100.0) > 0.01) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PERCENTAGE_SUM", "Percentages must sum to 100");
            }

            List<Expense.Split> result = new ArrayList<>();
            long allocated = 0;
            for (SplitRequest s : splitRequests) {
                long cents = (long) Math.floor((totalAmountCents * s.percentage()) / 100.0);
                allocated += cents;
                result.add(new Expense.Split(s.userId(), cents, s.percentage(), null));
            }
            long remainder = totalAmountCents - allocated;
            for (int i = 0; i < result.size() && remainder > 0; i++) {
                result.get(i).setAmountCents(result.get(i).getAmountCents() + 1);
                remainder--;
            }
            return result;
        }

        if (splitType == Expense.SplitType.SHARES) {
            double totalShares = 0;
            for (SplitRequest s : splitRequests) {
                if (s.shares() == null || s.shares() <= 0) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SHARES", "Shares must be positive");
                }
                totalShares += s.shares();
            }

            List<Expense.Split> result = new ArrayList<>();
            long allocated = 0;
            for (SplitRequest s : splitRequests) {
                long cents = (long) Math.floor((totalAmountCents * s.shares()) / totalShares);
                allocated += cents;
                result.add(new Expense.Split(s.userId(), cents, null, s.shares()));
            }
            long remainder = totalAmountCents - allocated;
            for (int i = 0; i < result.size() && remainder > 0; i++) {
                result.get(i).setAmountCents(result.get(i).getAmountCents() + 1);
                remainder--;
            }
            return result;
        }

        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SPLIT_TYPE", "Unsupported split type");
    }
}
