package com.divide.api.repository;

import com.divide.api.model.GroupInvite;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;
import java.util.Optional;

public interface GroupInviteRepository extends MongoRepository<GroupInvite, String> {
    Optional<GroupInvite> findByToken(String token);
    List<GroupInvite> findByGroupIdAndStatusOrderByCreatedAtDesc(String groupId, GroupInvite.Status status);
}
