package com.divide.api.repository;

import com.divide.api.model.ActivityLog;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;

public interface ActivityLogRepository extends MongoRepository<ActivityLog, String> {
    List<ActivityLog> findByGroupIdOrderByCreatedAtDesc(String groupId, Pageable pageable);
}
