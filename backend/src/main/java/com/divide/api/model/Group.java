package com.divide.api.model;

import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Document(collection = "groups")
public class Group {
    public enum Role {
        ADMIN, MEMBER
    }

    public enum Category {
        TRIP, HOME, COUPLE, FRIENDS, OTHER
    }

    public static class Member {
        private String userId;
        private Role role = Role.MEMBER;
        private Instant joinedAt = Instant.now();

        public Member() {}

        public Member(String userId, Role role) {
            this.userId = userId;
            this.role = role;
            this.joinedAt = Instant.now();
        }

        public String getUserId() { return userId; }
        public void setUserId(String userId) { this.userId = userId; }

        public Role getRole() { return role; }
        public void setRole(Role role) { this.role = role; }

        public Instant getJoinedAt() { return joinedAt; }
        public void setJoinedAt(Instant joinedAt) { this.joinedAt = joinedAt; }
    }

    @Id
    private String id;

    private String name;
    private String description;
    private Category category = Category.OTHER;
    private String currency = "USD";
    private String icon;
    private String imageUrl;
    private String createdBy;

    @Indexed
    private String parentGroupId;

    @Indexed
    private List<Member> members = new ArrayList<>();

    private boolean simplifyDebts = true;
    private boolean archived = false;

    @CreatedDate
    private Instant createdAt;

    @LastModifiedDate
    private Instant updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }

    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }

    public String getIcon() { return icon; }
    public void setIcon(String icon) { this.icon = icon; }

    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }

    public String getParentGroupId() { return parentGroupId; }
    public void setParentGroupId(String parentGroupId) { this.parentGroupId = parentGroupId; }

    public List<Member> getMembers() { return members; }
    public void setMembers(List<Member> members) { this.members = members; }

    public boolean isSimplifyDebts() { return simplifyDebts; }
    public void setSimplifyDebts(boolean simplifyDebts) { this.simplifyDebts = simplifyDebts; }

    public boolean isArchived() { return archived; }
    public void setArchived(boolean archived) { this.archived = archived; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
