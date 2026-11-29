package com.divide.api.service;

import com.divide.api.model.ActivityLog;
import com.divide.api.repository.ActivityLogRepository;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
public class ActivityService {
    private final ActivityLogRepository activityLogRepository;

    public ActivityService(ActivityLogRepository activityLogRepository) {
        this.activityLogRepository = activityLogRepository;
    }

    public void log(
            String groupId,
            String actorId,
            ActivityLog.Action action,
            String targetType,
            String targetId,
            String summary,
            Map<String, Object> metadata
    ) {
        ActivityLog entry = new ActivityLog();
        entry.setGroupId(groupId);
        entry.setActorId(actorId);
        entry.setAction(action);
        entry.setTargetType(targetType);
        entry.setTargetId(targetId);
        entry.setSummary(summary);
        entry.setMetadata(metadata);
        activityLogRepository.save(entry);
    }
}
