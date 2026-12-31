import type { ConfigService } from '@nestjs/config';
import type { AiProviderKind } from './ai.types.js';

export const AI_CONFIG = Symbol('AI_CONFIG');

export interface AiConfig {
  provider: AiProviderKind;
  baseUrl?: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
  rateLimitPerMin: number;
}

function readInteger(
  config: ConfigService,
  key: string,
  min: number,
  max: number,
  defaultValue: number,
): number {
  const raw = config.get<string>(key)?.trim();
  if (!raw) return defaultValue;
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`Invalid ${key} configuration`);
  }
  return value;
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

export function readAiConfig(config: ConfigService): AiConfig {
  const provider =
    config.get<string>('AI_PROVIDER')?.trim() || 'local_deterministic';
  if (provider !== 'local_deterministic' && provider !== 'openai_compatible') {
    throw new Error('Invalid AI_PROVIDER configuration');
  }
  const rawBaseUrl =
    config.get<string>('AI_BASE_URL')?.trim().replace(/\/+$/, '') || undefined;
  let baseUrl = rawBaseUrl;
  if (provider === 'openai_compatible' && rawBaseUrl) {
    const url = URL.parse(rawBaseUrl);
    if (
      !url ||
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol === 'http:' && !isLoopbackHost(url.hostname))
    ) {
      throw new Error('Invalid AI_BASE_URL configuration');
    }
    baseUrl = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  }
  return {
    provider,
    baseUrl,
    model:
      config.get<string>('AI_MODEL')?.trim() ||
      (provider === 'local_deterministic'
        ? 'agrorisk-grounded-v1'
        : 'llama3.1'),
    apiKey: config.get<string>('AI_API_KEY')?.trim() || undefined,
    timeoutMs: readInteger(config, 'AI_TIMEOUT_MS', 1000, 60000, 15000),
    rateLimitPerMin: readInteger(config, 'AI_RATE_LIMIT_PER_MIN', 1, 300, 30),
  };
}
