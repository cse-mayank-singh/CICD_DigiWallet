package com.loyaltyService.user_service.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public class UserSearchDto {
    private Long id;
    private String fullName;
    private String phone;
}
