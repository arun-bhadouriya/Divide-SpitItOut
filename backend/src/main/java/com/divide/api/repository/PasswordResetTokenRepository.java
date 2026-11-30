package com.divide.api.repository;

import com.divide.api.model.PasswordResetToken;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.Optional;

public interface PasswordResetTokenRepository extends MongoRepository<PasswordResetToken, String> {
    Optional<PasswordResetToken> findByTokenHash(String tokenHash);

    Optional<PasswordResetToken> findFirstByEmailAndUsedAtIsNullOrderByCreatedAtDesc(String email);

    void deleteByUserIdAndUsedAtIsNull(String userId);
}
