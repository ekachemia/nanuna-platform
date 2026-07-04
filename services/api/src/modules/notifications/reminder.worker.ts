import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { BookingNotificationsService } from './booking-notifications.service.js';

/** Poll interval for the reminder sweep (tech.md D-3 / RISK-1: ~1-minute granularity). */
export const POLL_INTERVAL_MS = 60_000;

/**
 * The reminder cron worker (tech.md D-3). A minute poll fires due reminders
 * (claim → commit → send → confirm) and reaps rows stuck in 'sending'
 * (BLOCKING FIX). Implemented with Node's built-in setInterval — no new scheduler
 * dependency — and started from application bootstrap; disabled under test
 * (NODE_ENV=test) where the suite drives fireDueReminders/reapStuck deterministically
 * (no timers, per the eliminating-flaky-tests guidance).
 */
@Injectable()
export class ReminderWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReminderWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly svc: BookingNotificationsService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_REMINDER_WORKER === '1') return;
    this.timer = setInterval(() => void this.tick(), POLL_INTERVAL_MS);
    // Do not keep the process alive solely for the poll.
    this.timer.unref?.();
    this.logger.log(`reminder worker started (every ${POLL_INTERVAL_MS}ms)`);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One poll: reap stuck rows, then fire due reminders. Never throws (best-effort). */
  async tick(): Promise<void> {
    if (this.running) return; // no overlapping sweeps
    this.running = true;
    try {
      await this.svc.reapStuck();
      await this.svc.fireDueReminders();
    } catch (err) {
      this.logger.error(
        `reminder sweep failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
