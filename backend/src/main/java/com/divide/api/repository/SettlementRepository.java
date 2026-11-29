package com.divide.api.repository;

import com.divide.api.model.Settlement;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.Collection;
import java.util.List;

public interface SettlementRepository extends MongoRepository<Settlement, String> {
    List<Settlement> findByGroupIdOrderBySettledAtDesc(String groupId);
    List<Settlement> findByGroupIdIn(Collection<String> groupIds);
}
