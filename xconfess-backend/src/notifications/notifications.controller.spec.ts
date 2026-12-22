import { Test, TestingModule } from '@nestjs/testing';
import { NotificationController } from './notifications.controller';
import { NotificationService } from './services/notification.service';
import { NotificationChannelVerificationService } from './services/notification-channel-verification.service';

describe('NotificationsController', () => {
  let controller: NotificationController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [
        {
          provide: NotificationService,
          useValue: {},
        },
        {
          provide: NotificationChannelVerificationService,
          useValue: {},
        },
      ],
    }).compile();

    controller = module.get<NotificationController>(NotificationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
