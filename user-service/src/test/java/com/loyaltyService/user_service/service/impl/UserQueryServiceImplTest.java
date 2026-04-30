package com.loyaltyService.user_service.service.impl;

import com.loyaltyService.user_service.dto.UserProfileResponse;
import com.loyaltyService.user_service.dto.UserSearchDto;
import com.loyaltyService.user_service.entity.KycDetail;
import com.loyaltyService.user_service.entity.User;
import com.loyaltyService.user_service.exception.ResourceNotFoundException;
import com.loyaltyService.user_service.mapper.UserMapper;
import com.loyaltyService.user_service.repository.KycRepository;
import com.loyaltyService.user_service.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;
import java.util.Optional;
import java.util.ArrayList;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class UserQueryServiceImplTest {

    @Mock
    private UserRepository userRepo;

    @Mock
    private KycRepository kycRepo;

    @Mock
    private UserMapper userMapper;

    @InjectMocks
    private UserQueryServiceImpl userQueryService;

    private User testUser;
    private UserProfileResponse testResponse;

    @BeforeEach
    void setUp() {
        testUser = User.builder().id(1L).name("Test User").role(User.Role.USER).build();
        testResponse = new UserProfileResponse();
        testResponse.setId(1L);
        testResponse.setName("Test User");
        testResponse.setKycStatus("APPROVED");
    }

    @Test
    void testGetProfile_Success() {
        // Arrange
        when(userRepo.findById(1L)).thenReturn(Optional.of(testUser));
        
        KycDetail kyc = KycDetail.builder()
                .status(KycDetail.KycStatus.APPROVED)
                .build();
        when(kycRepo.findFirstByUserIdOrderBySubmittedAtDesc(1L)).thenReturn(Optional.of(kyc));
        
        when(userMapper.toUserProfile(testUser, "APPROVED")).thenReturn(testResponse);

        // Act
        UserProfileResponse res = userQueryService.getProfile(1L);

        // Assert
        assertNotNull(res);
        assertEquals("Test User", res.getName());
        assertEquals("APPROVED", res.getKycStatus());
    }

    @Test
    void testGetProfile_UserNotFound() {
        when(userRepo.findById(99L)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> userQueryService.getProfile(99L));
    }

    @Test
    void testGetProfile_NoKyc() {
        when(userRepo.findById(1L)).thenReturn(Optional.of(testUser));
        when(kycRepo.findFirstByUserIdOrderBySubmittedAtDesc(1L)).thenReturn(Optional.empty());
        when(userMapper.toUserProfile(testUser, "NOT_SUBMITTED")).thenReturn(testResponse);

        UserProfileResponse res = userQueryService.getProfile(1L);
        
        assertNotNull(res);
        verify(userMapper, times(1)).toUserProfile(testUser, "NOT_SUBMITTED");
    }

    @Test
    void testGetUserProfile_Success() {
        when(userRepo.findById(1L)).thenReturn(Optional.of(testUser));
        when(kycRepo.findFirstByUserIdOrderBySubmittedAtDesc(1L)).thenReturn(Optional.empty());
        when(userMapper.toUserProfile(testUser, "NOT_SUBMITTED")).thenReturn(testResponse);

        UserProfileResponse res = userQueryService.getUserProfile(1L);
        
        assertNotNull(res);
    }

    @Test
    void testSearchUsers_Success() {
        User anotherUser = User.builder()
                .id(2L)
                .name("Mayank Singh")
                .phone("9876543210")
                .build();
        when(userRepo.searchRecipients("mayank", 1L)).thenReturn(List.of(anotherUser));

        List<UserSearchDto> results = userQueryService.searchUsers("mayank", 1L);

        assertEquals(1, results.size());
        assertEquals(2L, results.get(0).getId());
        assertEquals("Mayank Singh", results.get(0).getFullName());
        assertEquals("9876543210", results.get(0).getPhone());
    }

    @Test
    void testSearchUsers_NumericQueryAddsUserIdMatch() {
        when(userRepo.searchRecipients("2", 1L)).thenReturn(new ArrayList<>());

        User anotherUser = User.builder()
                .id(2L)
                .name("Mayank Singh")
                .phone("9876543210")
                .build();
        when(userRepo.findById(2L)).thenReturn(Optional.of(anotherUser));

        List<UserSearchDto> results = userQueryService.searchUsers("2", 1L);

        assertEquals(1, results.size());
        assertEquals(2L, results.get(0).getId());
    }

    @Test
    void testSearchUsers_NumericQueryDoesNotDuplicateExistingResult() {
        User anotherUser = User.builder()
                .id(2L)
                .name("Mayank Singh")
                .phone("9876543210")
                .build();
        when(userRepo.searchRecipients("2", 1L)).thenReturn(new ArrayList<>(List.of(anotherUser)));
        when(userRepo.findById(2L)).thenReturn(Optional.of(anotherUser));

        List<UserSearchDto> results = userQueryService.searchUsers("2", 1L);

        assertEquals(1, results.size());
        assertEquals(2L, results.get(0).getId());
    }

    @Test
    void testSearchUsers_BlankQuery() {
        List<UserSearchDto> results = userQueryService.searchUsers("   ", 1L);

        assertTrue(results.isEmpty());
        verify(userRepo, never()).searchRecipients(any(), any());
    }
}
