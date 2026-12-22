import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaService } from './common/prisma.service';
import { NatsService } from './common/nats.service';
import { PingConsumer } from './consumers/ping.consumer';
import { JobRunRecorder } from './jobs/job-run.recorder';
import { OutboxFallbackJob } from './jobs/outbox-fallback.job';
import { CatchUpJob } from './jobs/catch-up.job';
import { CleanupJob } from './jobs/cleanup.job';
import { PlannedAutoConfirmJob } from './jobs/planned-auto-confirm.job';
import { PlannedRemindersJob } from './jobs/planned-reminders.job';
import { ForecastAlertsJob } from './jobs/forecast-alerts.job';
import { InvoicesJob } from './jobs/invoices.job';
import { MailerService } from './mail/mailer.service';
import { NotificationsConsumer } from './notifications/notifications.consumer';
import { BudgetAlertsConsumer } from './consumers/budget-alerts.consumer';
import { ImportsConsumer } from './consumers/imports.consumer';
import { HealthController } from './health/health.controller';

/**
 * O worker é um app Nest normal, com duas diferenças: os "controllers" de
 * verdade são os consumers do NATS, e a única rota HTTP é /health.
 *
 * consumers/ reage a evento · jobs/ roda no relógio (§5).
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [HealthController],
  providers: [
    PrismaService,
    NatsService,
    JobRunRecorder,
    PingConsumer,
    OutboxFallbackJob,
    CleanupJob,
    PlannedAutoConfirmJob,
    PlannedRemindersJob,
    ForecastAlertsJob,
    InvoicesJob,
    CatchUpJob,
    MailerService,
    NotificationsConsumer,
    BudgetAlertsConsumer,
    ImportsConsumer,
  ],
})
export class AppModule {}
