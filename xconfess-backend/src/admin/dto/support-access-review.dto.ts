import { IsEnum } from 'class-validator';

export enum SupportAccessPurpose {
  ACCOUNT_STATUS = 'account_status',
  ACCOUNT_RECOVERY = 'account_recovery',
  PRIVACY_REVIEW = 'privacy_review',
}

export enum SupportAccessScope {
  ACCOUNT_STATUS = 'account_status',
  SECURITY_STATUS = 'security_status',
  PRIVACY_STATUS = 'privacy_status',
}

export class SupportAccessReviewDto {
  @IsEnum(SupportAccessPurpose)
  purpose!: SupportAccessPurpose;

  @IsEnum(SupportAccessScope)
  scope!: SupportAccessScope;
}
