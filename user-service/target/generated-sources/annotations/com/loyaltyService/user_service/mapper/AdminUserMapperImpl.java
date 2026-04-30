package com.loyaltyService.user_service.mapper;

import com.loyaltyService.user_service.dto.AdminUserResponse;
import com.loyaltyService.user_service.entity.User;
import javax.annotation.processing.Generated;
import org.springframework.stereotype.Component;

@Generated(
    value = "org.mapstruct.ap.MappingProcessor",
    date = "2026-04-11T10:07:51+0530",
    comments = "version: 1.5.5.Final, compiler: Eclipse JDT (IDE) 3.45.0.v20260224-0835, environment: Java 21.0.10 (Eclipse Adoptium)"
)
@Component
public class AdminUserMapperImpl implements AdminUserMapper {

    @Override
    public AdminUserResponse toDto(User user) {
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
        adminUserResponse.updatedAt( user.getUpdatedAt() );

        adminUserResponse.status( user.getStatus().name() );
        adminUserResponse.role( user.getRole().name() );

        return adminUserResponse.build();
    }
}
