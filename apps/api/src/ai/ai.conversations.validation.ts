import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export function boundedAiText(max: number) {
  return z
    .string()
    .refine((text) => !text.includes('\0'))
    .trim()
    .min(1)
    .max(max);
}

const uuid = z.uuid();
const contextFields = {
  activeAreaId: uuid.nullable().optional(),
  activeAnalysisId: uuid.nullable().optional(),
};
const createSchema = z.strictObject({
  title: boundedAiText(120).optional(),
  ...contextFields,
});
const messageSchema = z.strictObject({
  content: boundedAiText(2000),
  mode: z.enum(['llm', 'deterministic_no_llm']).optional(),
  ...contextFields,
  allowPersistSnapshot: z.boolean().optional(),
});
const limit = z
  .string()
  .regex(/^\d{1,2}$/u)
  .transform(Number)
  .pipe(z.number().int().min(1).max(50))
  .optional()
  .transform((value) => value ?? 20);
const listSchema = z.strictObject({ limit });
const runsSchema = z.strictObject({ limit, conversationId: uuid.optional() });
const emptyQuery = z.strictObject({});

export type CreateAiConversation = z.infer<typeof createSchema>;
export type SendAiMessage = z.infer<typeof messageSchema>;

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException(message);
  return result.data;
}

export function parseConversationId(input: unknown) {
  return parse(uuid, input, 'Invalid conversation ID');
}

export function parseCreateConversation(input: unknown) {
  return parse(
    createSchema,
    input === undefined ? {} : input,
    'Invalid conversation body',
  );
}

export function parseConversationMessage(input: unknown) {
  return parse(messageSchema, input, 'Invalid message body');
}

export function parseConversationListQuery(input: unknown) {
  return parse(listSchema, input, 'Invalid conversation query parameters');
}

export function parseRunsQuery(input: unknown) {
  return parse(runsSchema, input, 'Invalid run query parameters');
}

export function assertEmptyConversationQuery(input: unknown): void {
  parse(emptyQuery, input, 'Unexpected query parameters');
}
