import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RegisterDto } from '../auth/dto/register.dto';
import { VerifyRegistrationEmailDto } from '../auth/dto/verify-registration-email.dto';
import { ResendRegistrationVerificationDto } from '../auth/dto/resend-registration-verification.dto';
import { AppException } from '../common/errors/app-exception';
import { ErrorCode } from '../common/errors/error-codes';
import { UserService } from './user.service';

@ApiTags('Users')
@Controller('users')
export class UserPublicController {
  constructor(private readonly userService: UserService) {}

  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Create a new xConfess account' })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 202,
    description:
      'If the address can be used, a verification email has been sent.',
  })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
  ): Promise<{ message: string }> {
    // Set by RequestIdMiddleware; forwarded so registration failures are
    // traceable from the frontend x-request-id to backend logs (#1730).
    const requestId = (req as Request & { requestId?: string }).requestId;
    try {
      await this.userService.create(
        dto.email,
        dto.password,
        dto.username,
        requestId,
      );
    } catch (error) {
      const errorResponse =
        error instanceof AppException ? error.getResponse() : null;
      if (
        error instanceof AppException &&
        error.getStatus() === HttpStatus.CONFLICT &&
        typeof errorResponse === 'object' &&
        errorResponse !== null &&
        'code' in errorResponse &&
        typeof errorResponse.code === 'string' &&
        errorResponse.code === ErrorCode.ALREADY_EXISTS
      ) {
        await this.userService.resendRegistrationVerification(dto.email);
        return { message: this.registrationMessage };
      }
      throw error;
    }

    return { message: this.registrationMessage };
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a new account email address' })
  async verifyEmail(
    @Body() dto: VerifyRegistrationEmailDto,
  ): Promise<{ message: string }> {
    return this.userService.verifyRegistrationEmail(dto.token);
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Resend an account verification email without revealing account status',
  })
  async resendVerification(
    @Body() dto: ResendRegistrationVerificationDto,
  ): Promise<{ message: string }> {
    return this.userService.resendRegistrationVerification(dto.email);
  }

  private readonly registrationMessage =
    'If the address can be used, a verification email has been sent.';
}
