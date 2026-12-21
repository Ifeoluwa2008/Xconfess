import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class MediaAttachmentReconciliationRepairDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  jobIds: string[];

  @IsOptional()
  @IsBoolean()
  dryRun = true;
}
