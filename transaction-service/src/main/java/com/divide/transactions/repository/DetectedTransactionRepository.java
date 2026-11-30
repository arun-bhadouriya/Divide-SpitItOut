package com.divide.transactions.repository;

import com.divide.transactions.model.DetectedTransaction;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface DetectedTransactionRepository extends MongoRepository<DetectedTransaction, String> {
    List<DetectedTransaction> findByUserIdAndStatusOrderByCreatedAtDesc(
            String userId,
            DetectedTransaction.Status status
    );

    List<DetectedTransaction> findTop100ByUserIdOrderByCreatedAtDesc(String userId);

    List<DetectedTransaction> findTop100ByUserIdAndStatusOrderByCreatedAtDesc(
            String userId,
            DetectedTransaction.Status status
    );

    Optional<DetectedTransaction> findByIdAndUserId(String id, String userId);

    Optional<DetectedTransaction> findFirstByUserIdAndFingerprintAndCreatedAtAfterOrderByCreatedAtDesc(
            String userId,
            String fingerprint,
            Instant since
    );
}
