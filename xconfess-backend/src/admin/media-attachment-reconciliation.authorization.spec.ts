import 'reflect-metadata';
import { AdminController } from './admin.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../auth/admin.guard';
import { CapabilityGuard } from '../auth/capabilities/capability.guard';
import { StepUpGuard } from '../auth/guards/step-up.guard';
import {
  CAPABILITY_METADATA_KEY,
} from '../auth/capabilities/require-capability.decorator';
import { CAPABILITY_RUN_DIAGNOSTICS } from '../auth/capabilities/capability.constants';

jest.mock('./services/admin.service', () => ({
  AdminService: class AdminService {},
}));
jest.mock('../auth/guards/step-up.guard', () => ({
  StepUpGuard: class StepUpGuard {},
}));
jest.mock('../ranking/ranking-drift.service', () => ({
  RankingDriftService: class RankingDriftService {},
}), { virtual: true });

describe('media attachment reconciliation authorization', () => {
  it('requires admin diagnostics access and step-up proof for repair', () => {
    const handler = AdminController.prototype.repairAttachmentMetadata;
    const classGuards = Reflect.getMetadata('__guards__', AdminController);
    const methodGuards = Reflect.getMetadata('__guards__', handler);
    const capability = Reflect.getMetadata(CAPABILITY_METADATA_KEY, handler);

    expect(classGuards).toEqual(
      expect.arrayContaining([JwtAuthGuard, AdminGuard, CapabilityGuard]),
    );
    expect(methodGuards).toContain(StepUpGuard);
    expect(capability.capabilities).toContain(CAPABILITY_RUN_DIAGNOSTICS);
  });
});
