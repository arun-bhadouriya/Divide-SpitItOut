package com.divide.api.repository;

import com.divide.api.model.Expense;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ExpenseRepository extends MongoRepository<Expense, String> {
    Page<Expense> findByGroupIdInAndDeletedFalseOrderByDateDescCreatedAtDesc(
            Collection<String> groupIds,
            Pageable pageable
    );

    Page<Expense> findByGroupIdInAndCategoryAndDeletedFalseOrderByDateDescCreatedAtDesc(
            Collection<String> groupIds,
            String category,
            Pageable pageable
    );

    List<Expense> findByGroupIdInAndDeletedFalse(Collection<String> groupIds);

    Optional<Expense> findByIdAndGroupIdAndDeletedFalse(String id, String groupId);
}
