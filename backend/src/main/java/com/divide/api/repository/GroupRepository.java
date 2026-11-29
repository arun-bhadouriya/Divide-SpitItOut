package com.divide.api.repository;

import com.divide.api.model.Group;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;

public interface GroupRepository extends MongoRepository<Group, String> {
    List<Group> findByMembersUserIdAndArchivedFalseOrderByUpdatedAtDesc(String userId);
    List<Group> findByParentGroupIdAndArchivedFalseOrderByCreatedAtAsc(String parentGroupId);
}
