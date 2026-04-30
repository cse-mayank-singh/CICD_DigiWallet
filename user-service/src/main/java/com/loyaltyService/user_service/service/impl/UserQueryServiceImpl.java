package com.loyaltyService.user_service.service.impl;

import com.loyaltyService.user_service.dto.UserProfileResponse;
import com.loyaltyService.user_service.dto.UserSearchDto;
import com.loyaltyService.user_service.entity.User;
import com.loyaltyService.user_service.exception.ResourceNotFoundException;
import com.loyaltyService.user_service.mapper.UserMapper;
import com.loyaltyService.user_service.repository.KycRepository;
import com.loyaltyService.user_service.repository.UserRepository;
import com.loyaltyService.user_service.service.UserQueryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;

/**
 * CQRS query implementation.
 * Handles all read operations for User.
 * Results are cached in Redis under "user-profile::{userId}" for 15 minutes.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class UserQueryServiceImpl implements UserQueryService {

    private final UserRepository userRepo;
    private final KycRepository kycRepo;
    private final UserMapper userMapper;

    @Override
    @Cacheable(value = "user-profile", key = "#userId")
    public UserProfileResponse getProfile(Long userId) {
        log.debug("Cache miss loading user profile from DB for userId={}", userId);
        return buildUserProfile(userId);
    }

    @Override
    @Cacheable(value = "user-profile", key = "#userId")
    public UserProfileResponse getUserProfile(Long userId) {
        return buildUserProfile(userId);
    }

    @Override
    @Cacheable(value = "user-status", key = "#userId")
    public String getUserStatus(Long userId) {
        log.debug("Cache miss loading user status from DB for userId={}", userId);

        User user = findUser(userId);
        return user.getStatus() != null
                ? user.getStatus().name()
                : "ACTIVE";
    }

    @Override
    public List<UserSearchDto> searchUsers(String query, Long currentUserId) {
        String normalizedQuery = query == null ? "" : query.trim();
        if (normalizedQuery.isEmpty()) {
            return Collections.emptyList();
        }

        log.info("searchUsers q='{}', currentUserId={}", normalizedQuery, currentUserId);

        List<User> users = userRepo.searchRecipients(normalizedQuery, currentUserId);

        if (normalizedQuery.matches("\\d+")) {
            userRepo.findById(Long.valueOf(normalizedQuery))
                    .filter(user -> !user.getId().equals(currentUserId))
                    .filter(user -> user.getDeletedAt() == null)
                    .ifPresent(user -> {
                        boolean alreadyPresent = users.stream()
                                .anyMatch(existingUser -> existingUser.getId().equals(user.getId()));
                        if (!alreadyPresent) {
                            users.add(user);
                        }
                    });
        }

        return users.stream()
                .map(user -> new UserSearchDto(user.getId(), user.getName(), user.getPhone()))
                .toList();
    }

    private UserProfileResponse buildUserProfile(Long userId) {
        User user = findUser(userId);
        String kycStatus = kycRepo
                .findFirstByUserIdOrderBySubmittedAtDesc(userId)
                .map(k -> k.getStatus().name())
                .orElse("NOT_SUBMITTED");
        return userMapper.toUserProfile(user, kycStatus);
    }

    private User findUser(Long id) {
        return userRepo.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + id));
    }
}
