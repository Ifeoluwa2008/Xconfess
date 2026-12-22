import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('export_cleanup_checkpoints')
export class ExportCleanupCheckpoint {
  @PrimaryColumn({ name: 'checkpoint_name', type: 'varchar', length: 64 })
  checkpointName!: string;

  @Column({ name: 'last_processed_id', type: 'uuid', nullable: true })
  lastProcessedId!: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
