package com.divide.api.model;

import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Document(collection = "expenses")
@CompoundIndex(name = "group_deleted_date_idx", def = "{'groupId': 1, 'deleted': 1, 'date': -1, 'createdAt': -1}")
public class Expense {
    public enum SplitType {
        EQUAL, EXACT, PERCENTAGE, SHARES
    }

    public static class Payer {
        private String userId;
        private long amountCents;

        public Payer() {}

        public Payer(String userId, long amountCents) {
            this.userId = userId;
            this.amountCents = amountCents;
        }

        public String getUserId() { return userId; }
        public void setUserId(String userId) { this.userId = userId; }

        public long getAmountCents() { return amountCents; }
        public void setAmountCents(long amountCents) { this.amountCents = amountCents; }
    }

    public static class Split {
        private String userId;
        private long amountCents;
        private Double percentage;
        private Double shares;

        public Split() {}

        public Split(String userId, long amountCents, Double percentage, Double shares) {
            this.userId = userId;
            this.amountCents = amountCents;
            this.percentage = percentage;
            this.shares = shares;
        }

        public String getUserId() { return userId; }
        public void setUserId(String userId) { this.userId = userId; }

        public long getAmountCents() { return amountCents; }
        public void setAmountCents(long amountCents) { this.amountCents = amountCents; }

        public Double getPercentage() { return percentage; }
        public void setPercentage(Double percentage) { this.percentage = percentage; }

        public Double getShares() { return shares; }
        public void setShares(Double shares) { this.shares = shares; }
    }

    @Id
    private String id;

    @Indexed
    private String groupId;

    private String description;
    private String category = "general";
    private long amountCents;
    private String currency = "USD";
    private List<Payer> paidBy = new ArrayList<>();
    private SplitType splitType = SplitType.EQUAL;
    private List<Split> splits = new ArrayList<>();
    private Instant date = Instant.now();
    private String notes;
    private String createdBy;
    private boolean deleted = false;

    @CreatedDate
    private Instant createdAt;

    @LastModifiedDate
    private Instant updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getGroupId() { return groupId; }
    public void setGroupId(String groupId) { this.groupId = groupId; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public long getAmountCents() { return amountCents; }
    public void setAmountCents(long amountCents) { this.amountCents = amountCents; }

    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }

    public List<Payer> getPaidBy() { return paidBy; }
    public void setPaidBy(List<Payer> paidBy) { this.paidBy = paidBy; }

    public SplitType getSplitType() { return splitType; }
    public void setSplitType(SplitType splitType) { this.splitType = splitType; }

    public List<Split> getSplits() { return splits; }
    public void setSplits(List<Split> splits) { this.splits = splits; }

    public Instant getDate() { return date; }
    public void setDate(Instant date) { this.date = date; }

    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }

    public boolean isDeleted() { return deleted; }
    public void setDeleted(boolean deleted) { this.deleted = deleted; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
