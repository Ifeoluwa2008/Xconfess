import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class ReportClaimTokenDto {
  @IsUUID('4')
  claimToken: string;
}

export class ResolveReportDto {
  @IsUUID('4')
  claimToken: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  resolutionNotes?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  templateId?: number;
}
