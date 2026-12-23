import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as nodemailer from 'nodemailer';
import { EmailNotificationService } from './email-notification.service';
import { NotificationPreference } from '../entities/notification-preference.entity';
import { NotificationType } from '../entities/notification.entity';
import { NotificationJobData } from '../notification.queue';
import { User } from '../../user/entities/user.entity';

jest.mock('nodemailer');

describe('EmailNotificationService', () => {
  let service: EmailNotificationService;
  let configService: ConfigService;
  let mockPreferenceRepository: any;
  let mockUserRepository: { findOne: jest.Mock };
  let mockTransporter: any;

  beforeEach(async () => {
    mockTransporter = {
      sendMail: jest.fn().mockResolvedValue(true),
    };

    (nodemailer.createTransport as jest.Mock).mockReturnValue(mockTransporter);

    mockPreferenceRepository = {
      findOne: jest.fn(),
    };
    mockUserRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailNotificationService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              const config = {
                SMTP_HOST: 'smtp.test.com',
                SMTP_PORT: 587,
                SMTP_SECURE: 'false',
                SMTP_USER: 'test_user',
                SMTP_PASS: 'test_pass',
                SMTP_FROM_EMAIL: 'noreply@test.com',
                APP_URL: 'http://localhost:3000',
              };
              return config[key as keyof typeof config];
            }),
          },
        },
        {
          provide: getRepositoryToken(NotificationPreference),
          useValue: mockPreferenceRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
      ],
    }).compile();

    service = module.get<EmailNotificationService>(EmailNotificationService);
    configService = module.get<ConfigService>(ConfigService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('sendEmail via JobData', () => {
    const jobData: NotificationJobData = {
      userId: 'user-id-123',
      type: NotificationType.NEW_MESSAGE,
      title: 'New message',
      message: 'You got a new message',
    };

    const basePreference = {
      userId: 'user-id-123',
      enableEmailNotifications: true,
      emailAddress: 'test@example.com',
      emailNewMessage: true,
      emailMessageBatch: true,
    };

    it('should not send email if preferences not found', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(null);

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('should not send email if email notifications are disabled globally', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue({
        ...basePreference,
        enableEmailNotifications: false,
      });

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('sends a priority conversation notification despite disabled email preferences', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue({
        ...basePreference,
        enableEmailNotifications: false,
        emailNewMessage: false,
      });
      mockUserRepository.findOne.mockResolvedValue({
        notificationPreferences: { messages: { email: false } },
      });

      await service.sendEmail({
        ...jobData,
        conversationPriority: true,
      });

      expect(mockUserRepository.findOne).not.toHaveBeenCalled();
      expect(mockTransporter.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ to: basePreference.emailAddress }),
      );
    });

    it('should not send email if user has no email address', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue({
        ...basePreference,
        emailAddress: null,
      });

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('should not send email if NEW_MESSAGE is disabled', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue({
        ...basePreference,
        emailNewMessage: false,
      });

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('should not send email if MESSAGE_BATCH is disabled', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue({
        ...basePreference,
        emailMessageBatch: false,
      });

      await service.sendEmail({
        ...jobData,
        type: NotificationType.MESSAGE_BATCH,
      });

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('rechecks the current category channel preference before delivery', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);
      mockUserRepository.findOne.mockResolvedValue({
        notificationPreferences: {
          messages: { email: false },
        },
      });

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('propagates current preference lookup failures so the job can retry', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);
      mockUserRepository.findOne.mockRejectedValue(
        new Error('preference store unavailable'),
      );

      await expect(service.sendEmail(jobData)).rejects.toThrow(
        'preference store unavailable',
      );
      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('should send a new message email with correct template', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);

      await service.sendEmail(jobData);

      expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
      const mailOptions = mockTransporter.sendMail.mock.calls[0][0];

      expect(mailOptions.to).toBe('test@example.com');
      expect(mailOptions.subject).toBe('New message on xConfess');
      expect(mailOptions.html).toContain(
        'You received a new anonymous message.',
      );
      expect(mailOptions.html).not.toContain('You got a new message');
      expect(mailOptions.text).not.toContain('You got a new message');
    });

    it('should send a message batch email with correct template', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);

      await service.sendEmail({
        ...jobData,
        type: NotificationType.MESSAGE_BATCH,
        metadata: { messageCount: 5 },
      });

      expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
      const mailOptions = mockTransporter.sendMail.mock.calls[0][0];

      expect(mailOptions.subject).toBe('5 new messages on xConfess');
      expect(mailOptions.html).toContain('You have 5 unread messages.');
      expect(mailOptions.html).toContain('5');
    });

    it('should send a generic system email with correct template', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);

      await service.sendEmail({
        ...jobData,
        type: NotificationType.SYSTEM,
        title: 'System Alert',
        message: 'Scheduled maintenance soon.',
      });

      expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
      const mailOptions = mockTransporter.sendMail.mock.calls[0][0];

      expect(mailOptions.subject).toBe('Account update on xConfess');
      expect(mailOptions.html).toContain(
        'There is a new update for your account.',
      );
      expect(mailOptions.html).not.toContain('System Alert');
      expect(mailOptions.text).not.toContain('Scheduled maintenance soon.');
    });

    it('sends translated copy without including a private message body', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);
      const privateBody = 'PRIVATE-BODY <script>alert("private")</script>';

      await service.sendEmail({
        ...jobData,
        message: privateBody,
        locale: 'es',
      });

      const mailOptions = mockTransporter.sendMail.mock.calls[0][0];
      expect(mailOptions.subject).toBe('Nuevo mensaje en xConfess');
      expect(mailOptions.html).toContain('Has recibido un nuevo mensaje anónimo.');
      expect(mailOptions.html).not.toContain(privateBody);
      expect(mailOptions.text).not.toContain(privateBody);
      expect(mailOptions.html).not.toContain('<script>');
    });

    it('fails delivery for an unregistered notification kind so retries can surface it', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);

      await expect(
        service.sendEmail({
          ...jobData,
          type: 'new_notification_kind',
        }),
      ).rejects.toThrow('Unsupported notification template key');
      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
    });

    it('should bubble up generic errors when parsing or sending fails', async () => {
      mockPreferenceRepository.findOne.mockResolvedValue(basePreference);
      mockTransporter.sendMail.mockRejectedValue(new Error('SMTP Error'));

      await expect(service.sendEmail(jobData)).rejects.toThrow('SMTP Error');
    });
  });
});
