package com.divide.api.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;

@Document(collection = "users")
public class User {
    @Id
    private String id;

    private String name;

    @Indexed(unique = true)
    private String email;

    @JsonIgnore
    private String passwordHash;

    @JsonIgnore
    @Indexed(sparse = true)
    private String ingestKeyHash;

    @JsonIgnore
    @Indexed(sparse = true)
    private String emailAlias;

    private String avatarUrl;

    private String defaultCurrency = "USD";
    private Long monthlyBudgetCents;

    @JsonIgnore
    private int tokenVersion = 0;

    @CreatedDate
    private Instant createdAt;

    @LastModifiedDate
    private Instant updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }

    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }

    public String getIngestKeyHash() { return ingestKeyHash; }
    public void setIngestKeyHash(String ingestKeyHash) { this.ingestKeyHash = ingestKeyHash; }

    public String getEmailAlias() { return emailAlias; }
    public void setEmailAlias(String emailAlias) { this.emailAlias = emailAlias; }

    public String getAvatarUrl() { return avatarUrl; }
    public void setAvatarUrl(String avatarUrl) { this.avatarUrl = avatarUrl; }

    public String getDefaultCurrency() { return defaultCurrency; }
    public void setDefaultCurrency(String defaultCurrency) { this.defaultCurrency = defaultCurrency; }

    public Long getMonthlyBudgetCents() { return monthlyBudgetCents; }
    public void setMonthlyBudgetCents(Long monthlyBudgetCents) { this.monthlyBudgetCents = monthlyBudgetCents; }

    public int getTokenVersion() { return tokenVersion; }
    public void setTokenVersion(int tokenVersion) { this.tokenVersion = tokenVersion; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
