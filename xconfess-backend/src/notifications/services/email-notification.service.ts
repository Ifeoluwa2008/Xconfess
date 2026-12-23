import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as nodemailer from 'nodemailer';
import { User } from '../../user/entities/user.entity';
import {
  Notification,
  NotificationType,
} from '../entities/notification.entity';
import { NotificationPreference } from '../entities/notification-preference.entity';
import { NotificationJobData } from '../processors/notification.processor';
import { getNotificationChannelPreferences } from '../notification-channel-preferences';
import {
  renderNotificationCopy,
  resolveNotificationTemplateKey,
} from '../notification-copy';

@Injectable()
export class EmailNotificationService {
  private readonly logger = new Logger(EmailNotificationService.name);
  private transporter: nodemailer.Transporter;

  constructor(
    private configService: ConfigService,
    @InjectRepository(NotificationPreference)
    private preferenceRepository: Repository<NotificationPreference>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: this.configService.get<number>('SMTP_PORT'),
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      connectionTimeout: this.getSmtpTimeout('MAIL_CONNECTION_TIMEOUT_MS', 5000),
      greetingTimeout: this.getSmtpTimeout('MAIL_GREETING_TIMEOUT_MS', 5000),
      socketTimeout: this.getSmtpTimeout('MAIL_SOCKET_TIMEOUT_MS', 10000),
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASS'),
      },
    });
  }

  private getSmtpTimeout(key: string, fallback: number): number {
    const configured = Number(this.configService.get<number>(key, fallback));
    return Number.isFinite(configured)
      ? Math.min(30000, Math.max(500, configured))
      : fallback;
  }

  async sendEmail(data: NotificationJobData): Promise<void> {
    const userId = data.userId;
    const mockNotification = {
      id: data._meta?.originalJobId || 'job-' + Date.now(),
      type: data.type,
      userId,
      title: data.title,
      message: data.message,
      metadata: data.metadata,
    } as Notification;

    const preference = await this.preferenceRepository.findOne({
      where: { userId },
    });
    if (
      !preference ||
      (!data.conversationPriority && !preference.enableEmailNotifications) ||
      !preference.emailAddress
    ) {
      this.logDiscarded(data.type, 'channel_disabled_or_unconfigured');
      return;
    }
    if (
      !data.conversationPriority &&
      data.type === NotificationType.NEW_MESSAGE &&
      !preference.emailNewMessage
    ) {
      this.logDiscarded(data.type, 'event_disabled');
      return;
    }
    if (
      !data.conversationPriority &&
      data.type === NotificationType.MESSAGE_BATCH &&
      !preference.emailMessageBatch
    ) {
      this.logDiscarded(data.type, 'event_disabled');
      return;
    }

    if (!data.conversationPriority) {
      const user = await this.userRepository.findOne({
        where: { id: Number(userId) },
      });
      const channelPreferences = getNotificationChannelPreferences(
        user?.notificationPreferences,
        data.type as NotificationType,
      );
      if (channelPreferences && !channelPreferences.email) {
        this.logDiscarded(data.type, 'current_channel_preference_disabled');
        return;
      }
    }

    await this.sendNotificationEmail(
      mockNotification,
      preference.emailAddress,
      data.locale,
    );
  }

  private logDiscarded(type: string, reason: string): void {
    this.logger.log(
      `Notification email discarded: type=${type}, reason=${reason}`,
    );
  }

  async sendNotificationEmail(
    notification: Notification,
    recipientEmail: string,
    locale = 'en',
  ): Promise<void> {
    try {
      const { subject, html, text } = this.buildEmailContent(
        notification,
        locale,
      );

      await this.transporter.sendMail({
        from: this.configService.get<string>('SMTP_FROM_EMAIL'),
        to: recipientEmail,
        subject,
        html,
        text,
      });

      this.logger.log(`Email sent for notification ${notification.id}`);
    } catch (error) {
      this.logger.error(
        `Failed to send email for notification ${notification.id}:`,
        error instanceof Error ? error.message : String(error),
      );
      throw error;
    }
  }

  private buildEmailContent(
    notification: Notification,
    locale: string,
  ): { subject: string; html: string; text: string } {
    const appUrl = this.configService.get<string>('APP_URL') || '';
    const templateKey = resolveNotificationTemplateKey(
      String(notification.type),
    );
    return renderNotificationCopy(
      templateKey,
      locale,
      appUrl,
      notification.metadata?.messageCount ?? 0,
    );
  }
}
