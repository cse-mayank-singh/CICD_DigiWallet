package com.loyaltyService.user_service.mapper;

import com.loyaltyService.user_service.dto.AdminUserResponse;
import com.loyaltyService.user_service.dto.UpdateUserRequest;
import com.loyaltyService.user_service.dto.UserProfileResponse;
import com.loyaltyService.user_service.entity.User;
import javax.annotation.processing.Generated;
import org.springframework.stereotype.Component;

@Generated(
    value = "org.mapstruct.ap.MappingProcessor",
    date = "2026-04-11T10:07:51+0530",
    comments = "version: 1.5.5.Final, compiler: Eclipse JDT (IDE) 3.45.0.v20260224-0835, environment: Java 21.0.10 (Eclipse Adoptium)"
)
@Component
public class UserMapperImpl implements UserMapper {

    @Override
    public UserProfileResponse toUserProfile(User user, String kycStatus) {
        if ( user == null && kycStatus == null ) {
            return null;
        }

        UserProfileResponse.UserProfileResponseBuilder userProfileResponse = UserProfileResponse.builder();

        if ( user != null ) {
            userProfileResponse.createdAt( user.getCreatedAt() );
            userProfileResponse.email( user.getEmail() );
            userProfileResponse.id( user.getId() );
            userProfileResponse.name( user.getName() );
            userProfileResponse.phone( user.getPhone() );
        }
        userProfileResponse.status( user.getStatus().name() );
        userProfileResponse.kycStatus( kycStatus != null ? kycStatus : "NOT_SUBMITTED" );

        return userProfileResponse.build();
    }

    @Override
    public AdminUserResponse toAdminResponse(User user) {
        if ( user == null ) {
            return null;
        }

        AdminUserResponse.AdminUserResponseBuilder adminUserResponse = AdminUserResponse.builder();

        adminUserResponse.createdAt( user.getCreatedAt() );
        adminUserResponse.deletedAt( user.getDeletedAt() );
        adminUserResponse.email( user.getEmail() );
        adminUserResponse.id( user.getId() );
        adminUserResponse.name( user.getName() );
        adminUserResponse.phone( user.getPhone() );
        if ( user.getRole() != null ) {
            adminUserResponse.role( user.getRole().name() );
        }
        if ( user.getStatus() != null ) {
            adminUserResponse.status( user.getStatus().name() );
        }
        adminUserResponse.updatedAt( user.getUpdatedAt() );

        return adminUserResponse.build();
    }

    @Override
    public void updateUserFromDto(UpdateUserRequest dto, User user) {
        if ( dto == null ) {
            return;
        }

        if ( dto.getName() != null ) {
            user.setName( dto.getName() );
        }
        if ( dto.getPhone() != null ) {
            user.setPhone( dto.getPhone() );
        }
    }
}
