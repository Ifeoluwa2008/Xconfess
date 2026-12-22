import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as nodemailer from 'nodemailer';
import { User } from '../../user/entities/user.entity';
import {
  Notification,
  NotificationDeliveryStatus,
  NotificationType,
} from '../entities/notification.entity';
import { NotificationPreference } from '../entities/notification-preference.entity';
import { NotificationJobData } from '../processors/notification.processor';
import { isQuietHoursAt } from '../quiet-hours';
import { getNotificationChannelPreferences } from '../notification-channel-preferences';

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
    @InjectRepository(Notification)
    @Optional()
    private readonly notificationRepository: Repository<Notification>,
  ) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: this.configService.get<number>('SMTP_PORT'),
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      connectionTimeout: this.getSmtpTimeout(
        'MAIL_CONNECTION_TIMEOUT_MS',
        5000,
      ),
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

  async sendEmail(data: NotificationJobData) {
    const userId = data.userId;
    let notification: Notification = {
      id: data._meta?.originalJobId || 'job-' + Date.now(),
      type: data.type,
      userId: userId,
      title: data.title,
      message: data.message,
      metadata: data.metadata,
    } as Notification;
    if (data.notificationId && this.notificationRepository) {
      const storedNotification = await this.notificationRepository.findOne({
        where: { id: data.notificationId, userId },
      });
      if (!storedNotification) {
        throw new Error('Queued notification was not found for its owner');
      }
      notification = storedNotification;
    }
    const notificationType = notification.type;

    const preference = await this.preferenceRepository.findOne({
      where: { userId },
    });
    const user = await this.userRepository.findOne({
      where: { id: Number(userId) },
    });
    const topic = notification.metadata?.topic;
    const topicPreference = topic
      ? user?.notificationPreferences?.topicPreferences?.[topic]
      : undefined;
    const legacyTopicPreference = topic
      ? preference.topicPreferences?.[topic]
      : undefined;
    if (topicPreference?.muted || legacyTopicPreference?.muted) {
      this.logDiscarded(notificationType, 'topic_muted');
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    const priority = Boolean(
      topicPreference?.priority || legacyTopicPreference?.priority,
    );
    if (
      !preference ||
      !preference.emailAddress ||
      !preference.emailAddressVerified
    ) {
      this.logDiscarded(notificationType, 'email_not_verified');
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    if (!priority && !preference.enableEmailNotifications) {
      this.logDiscarded(notificationType, 'channel_disabled');
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    if (
      !priority &&
      notificationType === NotificationType.NEW_MESSAGE &&
      !preference.emailNewMessage
    ) {
      this.logDiscarded(notificationType, 'event_disabled');
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    if (
      !priority &&
      notificationType === NotificationType.MESSAGE_BATCH &&
      !preference.emailMessageBatch
    ) {
      this.logDiscarded(notificationType, 'event_disabled');
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    const channelPreferences = getNotificationChannelPreferences(
      user?.notificationPreferences,
      notificationType,
    );
    if (!priority && channelPreferences && !channelPreferences.email) {
      this.logDiscarded(
        notificationType,
        'current_channel_preference_disabled',
      );
      await this.updateDeliveryState(
        data,
        NotificationDeliveryStatus.SUPPRESSED,
      );
      return;
    }
    if (!priority) {
      const current = new Date();
      const savedPreferences = user?.notificationPreferences || {};
      if (
        preference.enableQuietHours &&
        preference.quietHoursStart &&
        preference.quietHoursEnd &&
        isQuietHoursAt(
          current,
          preference.quietHoursStart,
          preference.quietHoursEnd,
          preference.timezone || savedPreferences.timezone || 'UTC',
        )
      ) {
        this.logDiscarded(notificationType, 'quiet_hours');
        await this.updateDeliveryState(
          data,
          NotificationDeliveryStatus.SUPPRESSED,
        );
        return;
      }
      if (
        savedPreferences.enableQuietHours &&
        savedPreferences.quietHoursStart &&
        savedPreferences.quietHoursEnd &&
        isQuietHoursAt(
          current,
          savedPreferences.quietHoursStart,
          savedPreferences.quietHoursEnd,
          savedPreferences.timezone || 'UTC',
        )
      ) {
        this.logDiscarded(notificationType, 'quiet_hours');
        await this.updateDeliveryState(
          data,
          NotificationDeliveryStatus.SUPPRESSED,
        );
        return;
      }
    }

    await this.sendNotificationEmail(notification, preference.emailAddress);
    if (data.notificationId && this.notificationRepository) {
      const deliveredAt = new Date();
      try {
        await this.notificationRepository.update(
          { id: data.notificationId, userId },
          {
            isEmailSent: true,
            emailSentAt: deliveredAt,
            emailDeliveryStatus: NotificationDeliveryStatus.DELIVERED,
            emailDeliveryUpdatedAt: deliveredAt,
          },
        );
      } catch (error) {
        this.logger.error(
          `Email delivered but receipt update failed for notification ${data.notificationId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async updateDeliveryState(
    data: NotificationJobData,
    state: NotificationDeliveryStatus,
  ): Promise<void> {
    if (!data.notificationId || !this.notificationRepository) return;
    await this.notificationRepository.update(
      { id: data.notificationId, userId: data.userId },
      { emailDeliveryStatus: state, emailDeliveryUpdatedAt: new Date() },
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
  ): Promise<void> {
    try {
      const { subject, html, text } = this.buildEmailContent(notification);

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

  private buildEmailContent(notification: Notification): {
    subject: string;
    html: string;
    text: string;
  } {
    const appUrl = (this.configService.get<string>('APP_URL') as string) || '';

    switch (notification.type) {
      case NotificationType.NEW_MESSAGE:
        return {
          subject: 'New Message on xConfess',
          html: this.buildNewMessageEmail(notification, appUrl),
          text: `You have a new message on xConfess: ${notification.message}`,
        };

      case NotificationType.MESSAGE_BATCH:
        return {
          subject: `${notification.metadata?.messageCount || 'Multiple'} New Messages on xConfess`,
          html: this.buildBatchMessageEmail(notification, appUrl),
          text: `You have ${notification.metadata?.messageCount || 'multiple'} new messages on xConfess.`,
        };

      default:
        return {
          subject: notification.title,
          html: this.buildGenericEmail(notification),
          text: notification.message,
        };
    }
  }

  private buildNewMessageEmail(
    notification: Notification,
    appUrl: string,
  ): string {
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
            .message-preview { background: white; padding: 20px; border-left: 4px solid #667eea; margin: 20px 0; border-radius: 4px; }
            .button { display: inline-block; padding: 12px 30px; background: #667eea; color: white; text-decoration: none; border-radius: 6px; margin: 20px 0; }
            .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🔔 New Message</h1>
            </div>
            <div class="content">
              <p>You've received a new anonymous message on xConfess!</p>
              
              <div class="message-preview">
                <p>${this.escapeHtml(notification.message)}</p>
              </div>
              
              <a href="${appUrl}/messages" class="button">View Message</a>
              
              <p style="margin-top: 30px; font-size: 14px; color: #666;">
                You're receiving this email because you have email notifications enabled for new messages.
                <a href="${appUrl}/settings/notifications">Update your notification preferences</a>
              </p>
            </div>
            <div class="footer">
              <p>xConfess - Anonymous Confessions on the Blockchain</p>
              <p>&copy; ${new Date().getFullYear()} xConfess. All rights reserved.</p>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  private buildBatchMessageEmail(
    notification: Notification,
    appUrl: string,
  ): string {
    const count = notification.metadata?.messageCount || 0;

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
            .message-count { background: white; padding: 40px; text-align: center; margin: 20px 0; border-radius: 8px; }
            .count-number { font-size: 48px; font-weight: bold; color: #667eea; }
            .button { display: inline-block; padding: 12px 30px; background: #667eea; color: white; text-decoration: none; border-radius: 6px; margin: 20px 0; }
            .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>💬 New Messages</h1>
            </div>
            <div class="content">
              <p>You've received multiple messages on xConfess!</p>
              
              <div class="message-count">
                <div class="count-number">${count}</div>
                <p style="margin: 10px 0 0 0; color: #666;">Unread Messages</p>
              </div>
              
              <a href="${appUrl}/messages" class="button">View All Messages</a>
              
              <p style="margin-top: 30px; font-size: 14px; color: #666;">
                You're receiving this email because you have email notifications enabled.
                <a href="${appUrl}/settings/notifications">Update your notification preferences</a>
              </p>
            </div>
            <div class="footer">
              <p>xConfess - Anonymous Confessions on the Blockchain</p>
              <p>&copy; ${new Date().getFullYear()} xConfess. All rights reserved.</p>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  private buildGenericEmail(notification: Notification): string {
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
            .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>${this.escapeHtml(notification.title)}</h1>
            </div>
            <div class="content">
              <p>${this.escapeHtml(notification.message)}</p>
            </div>
            <div class="footer">
              <p>xConfess - Anonymous Confessions on the Blockchain</p>
              <p>&copy; ${new Date().getFullYear()} xConfess. All rights reserved.</p>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  private escapeHtml(text: string): string {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };
    return text.replace(/[&<>"']/g, (m) => map[m] || m);
  }
}
