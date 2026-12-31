import { Inject, Injectable } from '@nestjs/common';
import { AI_CONFIG, type AiConfig } from './ai.config.js';

const WINDOW_MS = 60_000;

@Injectable()
export class AiRateLimiter {
  private readonly timestamps: number[] = [];

  constructor(@Inject(AI_CONFIG) private readonly config: AiConfig) {}

  getStatus() {
    const now = Date.now();
    this.expire(now);
    return this.status(now);
  }

  consume() {
    const now = Date.now();
    this.expire(now);
    if (this.timestamps.length >= this.config.rateLimitPerMin)
      return this.status(now);
    this.timestamps.push(now);
    return { ...this.status(now), allowed: true };
  }

  private expire(now: number): void {
    while (
      this.timestamps.length > 0 &&
      this.timestamps[0] <= now - WINDOW_MS
    ) {
      this.timestamps.shift();
    }
  }

  private status(now: number) {
    const remaining = this.config.rateLimitPerMin - this.timestamps.length;
    return {
      allowed: remaining > 0,
      remaining,
      resetInSeconds: this.timestamps.length
        ? Math.ceil((this.timestamps[0] + WINDOW_MS - now) / 1000)
        : 0,
    };
  }
}
