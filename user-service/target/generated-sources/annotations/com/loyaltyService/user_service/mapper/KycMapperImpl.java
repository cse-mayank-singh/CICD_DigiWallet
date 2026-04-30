package com.loyaltyService.user_service.mapper;

import com.loyaltyService.user_service.dto.KycStatusResponse;
import com.loyaltyService.user_service.entity.KycDetail;
import javax.annotation.processing.Generated;
import org.springframework.stereotype.Component;

@Generated(
    value = "org.mapstruct.ap.MappingProcessor",
    date = "2026-04-11T10:07:51+0530",
    comments = "version: 1.5.5.Final, compiler: Eclipse JDT (IDE) 3.45.0.v20260224-0835, environment: Java 21.0.10 (Eclipse Adoptium)"
)
@Component
public class KycMapperImpl implements KycMapper {

    @Override
    public KycStatusResponse toResponse(KycDetail entity) {
        if ( entity == null ) {
            return null;
        }

        KycStatusResponse.KycStatusResponseBuilder kycStatusResponse = KycStatusResponse.builder();

        kycStatusResponse.kycId( entity.getId() );
        kycStatusResponse.docNumber( entity.getDocNumber() );
        kycStatusResponse.rejectionReason( entity.getRejectionReason() );
        kycStatusResponse.submittedAt( entity.getSubmittedAt() );
        kycStatusResponse.updatedAt( entity.getUpdatedAt() );

        kycStatusResponse.userId( entity.getUser() != null ? entity.getUser().getId() : null );
        kycStatusResponse.userName( entity.getUser() != null ? entity.getUser().getName() : null );
        kycStatusResponse.userEmail( entity.getUser() != null ? entity.getUser().getEmail() : null );
        kycStatusResponse.docType( entity.getDocType().name() );
        kycStatusResponse.status( entity.getStatus().name() );
        kycStatusResponse.docFilePath( entity.getDocFilePath() );

        return kycStatusResponse.build();
    }
}
