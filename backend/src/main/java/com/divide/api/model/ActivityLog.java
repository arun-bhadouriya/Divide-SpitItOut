package com.divide.api.model;

import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.util.Map;

@Document(collection = "activity_logs")
@CompoundIndex(name = "group_created_idx", def = "{'groupId': 1, 'createdAt': -1}")
public class ActivityLog {
    public enum Action {
        GROUP_CREATED,
        GROUP_UPDATED,
        GROUP_ARCHIVED,
        SUBGROUP_CREATED,
        MEMBER_ADDED,
        MEMBER_REMOVED,
        EXPENSE_ADDED,
        EXPENSE_UPDATED,
        EXPENSE_DELETED,
        SETTLEMENT_RECORDED
    }

    @Id
    private String id;

    @Indexed
    private String groupId;

    private String actorId;
    private Action action;
    private String targetType;
    private String targetId;
    private String summary;
    private Map<String, Object> metadata;

    @CreatedDate
    private Instant createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getGroupId() { return groupId; }
    public void setGroupId(String groupId) { this.groupId = groupId; }

    public String getActorId() { return actorId; }
    public void setActorId(String actorId) { this.actorId = actorId; }

    public Action getAction() { return action; }
    public void setAction(Action action) { this.action = action; }

    public String getTargetType() { return targetType; }
    public void setTargetType(String targetType) { this.targetType = targetType; }

    public String getTargetId() { return targetId; }
    public void setTargetId(String targetId) { this.targetId = targetId; }

    public String getSummary() { return summary; }
    public void setSummary(String summary) { this.summary = summary; }

    public Map<String, Object> getMetadata() { return metadata; }
    public void setMetadata(Map<String, Object> metadata) { this.metadata = metadata; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}
