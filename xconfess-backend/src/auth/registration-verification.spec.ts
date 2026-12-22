import { HttpStatus } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { ErrorCode } from '../common/errors/error-codes';

jest.mock('../data-export/data-export.service', () => ({
  DataExportService: class DataExportService {},
}));

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
}));

describe('registration verification authorization', () => {
  it('rejects correct-password login attempts until email verification', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    const userService = {
      findByEmail: jest.fn().mockResolvedValue({
        id: 12,
        password: 'stored-hash',
        emailVerified: false,
      }),
    };
    const authService = Object.assign(
      Object.create(AuthService.prototype) as AuthService,
      { userService },
    );

    await expect(
      authService.validateUser('pending@example.test', 'correct-password'),
    ).rejects.toMatchObject({
      response: {
        message: 'Invalid credentials',
        code: ErrorCode.AUTH_INVALID_CREDENTIALS,
      },
      status: HttpStatus.UNAUTHORIZED,
    });
  });
});
