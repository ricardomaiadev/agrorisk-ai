import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import {
  AI_PROVIDERS_CATALOG,
  AI_PROVIDER_TYPES,
} from './ai.providers-catalog.js';

function text(max: number) {
  return z
    .string()
    .refine((value) => !value.includes('\0'))
    .trim()
    .min(1)
    .max(max);
}

const fields = {
  name: text(80),
  modelId: text(160),
  baseUrl: text(2048).nullable().optional(),
  apiKey: text(4096).optional(),
  timeoutMs: z.number().int().min(1000).max(120000).optional(),
  maxOutputTokens: z.number().int().min(128).max(16384).optional(),
};
const createSchema = z.strictObject({
  ...fields,
  apiKey: fields.apiKey.nullable(),
  providerKind: z.enum(AI_PROVIDER_TYPES),
  isActive: z.boolean().optional(),
});
const updateSchema = z
  .strictObject({
    ...fields,
    providerKind: z.enum(AI_PROVIDER_TYPES).optional(),
    clearApiKey: z.boolean().optional(),
  })
  .partial()
  .refine(
    (body) =>
      Object.keys(body).length > 0 && !(body.clearApiKey && body.apiKey),
  );

export type CreateAiProvider = z.infer<typeof createSchema>;
export type UpdateAiProvider = z.infer<typeof updateSchema>;

export function parseCreateProvider(body: unknown): CreateAiProvider {
  const result = createSchema.safeParse(body);
  if (!result.success)
    throw new BadRequestException('Invalid AI provider configuration');
  const catalog = AI_PROVIDERS_CATALOG[result.data.providerKind];
  if (catalog.requiresApiKey && !result.data.apiKey)
    throw new BadRequestException('API key is required');
  if (catalog.requiresCustomBaseUrl && !result.data.baseUrl)
    throw new BadRequestException('Base URL is required');
  return result.data;
}

export function parseUpdateProvider(body: unknown): UpdateAiProvider {
  const result = updateSchema.safeParse(body);
  if (!result.success)
    throw new BadRequestException('Invalid AI provider configuration');
  return result.data;
}

export function parseProviderId(id: unknown): string {
  const result = z.uuid().safeParse(id);
  if (!result.success || result.data.length !== 36)
    throw new BadRequestException('Invalid AI provider ID');
  return result.data;
}

export function assertNoProviderParams(query: unknown, body?: unknown): void {
  const emptyObject = z.strictObject({});
  if (!emptyObject.safeParse(query).success)
    throw new BadRequestException('Unexpected query parameters');
  if (body !== undefined && !emptyObject.safeParse(body).success)
    throw new BadRequestException('Unexpected request body');
}
