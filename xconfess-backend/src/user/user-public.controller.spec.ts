import { Test, TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import { UserPublicController } from './user-public.controller';
import { UserService } from './user.service';
import { RegisterDto } from '../auth/dto/register.dto';
import { AppException } from '../common/errors/app-exception';
import { ErrorCode } from '../common/errors/error-codes';
import { HttpStatus } from '@nestjs/common';

jest.mock('../data-export/data-export.service', () => ({
  DataExportService: class DataExportService {},
}));

jest.mock('../email/email.service', () => ({
  EmailService: class EmailService {},
}));
jest.mock('../data-export/data-export.service', () => ({
  DataExportService: class DataExportService {},
}));

describe('UserPublicController', () => {
  let controller: UserPublicController;
  const mockUserService = {
    create: jest.fn(),
    resendRegistrationVerification: jest.fn(),
    verifyRegistrationEmail: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserPublicController],
      providers: [{ provide: UserService, useValue: mockUserService }],
    }).compile();

    controller = module.get(UserPublicController);
    jest.clearAllMocks();
    mockUserService.create.mockResolvedValue(undefined);
    mockUserService.resendRegistrationVerification.mockResolvedValue({
      message:
        'If the address can be used, a verification email has been sent.',
    });
  });

  const dto = {
    email: 'alice@example.com',
    password: 'Str0ng!Pass#1',
    username: 'alice',
  } as RegisterDto;

  it('creates a pending registration and returns only a generic verification notice', async () => {
    const req = { requestId: 'req-abc-123' } as unknown as Request;

    await expect(controller.register(dto, req)).resolves.toEqual({
      message:
        'If the address can be used, a verification email has been sent.',
    });

    expect(mockUserService.create).toHaveBeenCalledWith(
      dto.email,
      dto.password,
      dto.username,
      'req-abc-123',
    );
  });

  it('returns the same registration response for duplicate addresses', async () => {
    mockUserService.create.mockRejectedValue(
      new AppException(
        'An account with this email already exists.',
        ErrorCode.ALREADY_EXISTS,
        HttpStatus.CONFLICT,
        { field: 'email' },
      ),
    );

    await expect(controller.register(dto, {} as Request)).resolves.toEqual({
      message:
        'If the address can be used, a verification email has been sent.',
    });
    expect(mockUserService.resendRegistrationVerification).toHaveBeenCalledWith(
      dto.email,
    );
  });

  it('forwards verification and resend tokens to their services', async () => {
    mockUserService.verifyRegistrationEmail.mockResolvedValue({
      message: 'Email address verified. You can now sign in.',
    });

    await controller.verifyEmail({ token: 'synthetic-token' });
    await controller.resendVerification({ email: 'alice@example.com' });

    expect(mockUserService.verifyRegistrationEmail).toHaveBeenCalledWith(
      'synthetic-token',
    );
    expect(mockUserService.resendRegistrationVerification).toHaveBeenCalledWith(
      'alice@example.com',
    );
  });

  it('passes undefined when no request id is present', async () => {
    const req = {} as Request;

    await controller.register(dto, req);

    expect(mockUserService.create).toHaveBeenCalledWith(
      dto.email,
      dto.password,
      dto.username,
      undefined,
    );
  });

  it('resolves a shared profile from the dedicated token header', async () => {
    const profile = { username: 'alice' };
    mockUserService.getProfileByShareToken.mockResolvedValue(profile);

    await expect(controller.getSharedProfile('opaque-token')).resolves.toBe(
      profile,
    );
    expect(mockUserService.getProfileByShareToken).toHaveBeenCalledWith(
      'opaque-token',
    );
  });
});
