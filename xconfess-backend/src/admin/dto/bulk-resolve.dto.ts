import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BulkReportClaimDto {
  @IsUUID('4')
  reportId: string;

  @IsUUID('4')
  claimToken: string;
}

export class BulkResolveDto {
  /**
   * Issue #181: the number of reports resolved in one call is bounded so a
   * single request cannot queue an unbounded amount of nested work.
   */
  @IsArray()
  @ArrayMaxSize(100, { message: 'Maximum 100 report IDs allowed per request' })
  @IsUUID('4', { each: true })
  reportIds: string[];

  @IsArray()
  @ArrayMaxSize(100, { message: 'Maximum 100 report claims allowed per request' })
  @ValidateNested({ each: true })
  @Type(() => BulkReportClaimDto)
  claims: BulkReportClaimDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

/**
 * Issue #184 – preview phase for bulk-resolve.
 * Returns a previewId that callers must present to the commit endpoint.
 */
export class BulkResolvePreviewDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'At least one report ID is required' })
  @ArrayMaxSize(100, { message: 'Maximum 100 report IDs allowed per request' })
  @IsUUID('4', { each: true })
  reportIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
