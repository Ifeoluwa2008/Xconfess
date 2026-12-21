import { Body, Controller, Get, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RegisterDto } from '../auth/dto/register.dto';
import { CryptoUtil } from '../common/crypto.util';
import { UserResponse } from './dto/user-response.dto';
import { User } from './entities/user.entity';
import { UserService } from './user.service';

@ApiTags('Users')
@Controller('users')
export class UserPublicController {
  constructor(private readonly userService: UserService) {}

  @Get('shared-profile')
  @ApiOperation({
    summary: 'View a minimal profile through a revocable share link',
  })
  @ApiHeader({
    name: 'X-Profile-Share-Token',
    required: true,
    description: 'Opaque profile share token; never include it in the URL.',
  })
  @ApiResponse({ status: 200, description: 'Minimal public profile.' })
  async getSharedProfile(
    @Headers('x-profile-share-token') token?: string,
  ): Promise<{ username: string }> {
    return this.userService.getProfileByShareToken(token ?? '');
  }

  @Post('register')
  @ApiOperation({ summary: 'Create a new xConfess account' })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 201,
    description: 'Account created.',
  })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
  ): Promise<{ user: UserResponse }> {
    // Set by RequestIdMiddleware; forwarded so registration failures are
    // traceable from the frontend x-request-id to backend logs (#1730).
    const requestId = (req as Request & { requestId?: string }).requestId;
    const user = await this.userService.create(
      dto.email,
      dto.password,
      dto.username,
      requestId,
    );

    return { user: this.toUserResponse(user) };
  }

  private toUserResponse(user: User): UserResponse {
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      is_active: user.is_active,
      email: CryptoUtil.decrypt(user.emailEncrypted, user.emailIv, user.emailTag),
      notificationPreferences: user.notificationPreferences || {},
      privacy: {
        isDiscoverable: user.isDiscoverable(),
        canReceiveReplies: user.canReceiveReplies(),
        showReactions: user.shouldShowReactions(),
        dataProcessingConsent: user.hasDataProcessingConsent(),
      },
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
