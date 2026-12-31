import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ModelMessage } from 'ai';
import type { QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import type { CreateAiConversation } from './ai.conversations.validation.js';
import type { AiTokenUsage } from './ai.types.js';

interface ConversationRow {
  id: string;
  title: string;
  active_area_id: string | null;
  active_analysis_id: string | null;
  message_count?: number;
  created_at: Date;
  updated_at: Date;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  metadata: Record<string, unknown>;
  created_at: Date;
}

interface RunRow {
  id: string;
  conversation_id: string | null;
  provider_config_id: string | null;
  operation: string;
  provider_kind: string;
  model_id: string;
  resolved_model_id: string | null;
  mode: string;
  status: AiRunStatus;
  latency_ms: number;
  ttft_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  tool_calls: unknown[];
  error_code: string | null;
  error_message: string | null;
  created_at: Date;
}

export type AiRunStatus = 'succeeded' | 'failed' | 'timeout' | 'rate_limited';
export interface AiAgentRun {
  id: string;
  conversationId: string;
  providerConfigId: string | null;
  providerKind: string;
  requestedModelId: string;
  resolvedModelId: string | null;
  mode: 'llm' | 'deterministic_no_llm';
  status: AiRunStatus;
  latencyMs: number;
  ttftMs: number | null;
  usage: AiTokenUsage | null;
  toolCalls: unknown[];
  errorCode: string | null;
  errorMessage: string | null;
}

const OWNER = 'local';
const DATABASE_ERROR = 'Database service temporarily unavailable';
const CONTEXT_LIMIT = 12;
const CONTEXT_CHARACTERS = 16_000;

function toConversation(row: ConversationRow) {
  return {
    id: row.id,
    title: row.title,
    activeAreaId: row.active_area_id,
    activeAnalysisId: row.active_analysis_id,
    messageCount: row.message_count ?? 0,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toMessage(row: MessageRow) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
  };
}

// Input is newest first. Reserve one slot for the current user message and keep newest text.
export function buildConversationWindow(
  rows: readonly Pick<MessageRow, 'role' | 'content'>[],
  characterLimit = CONTEXT_CHARACTERS,
): ModelMessage[] {
  let remaining = characterLimit;
  const messages: ModelMessage[] = [];
  for (const { role, content } of rows.slice(0, CONTEXT_LIMIT - 1)) {
    if (remaining <= 0) break;
    const text = content.slice(-remaining).replace(/^\p{Surrogate}/u, '');
    messages.push({ role, content: text });
    remaining -= text.length;
  }
  return messages.reverse();
}

const runColumns = `
  id, owner_id, conversation_id, provider_config_id, operation, provider_kind,
  model_id, resolved_model_id, mode, status, latency_ms, ttft_ms,
  input_tokens, output_tokens, total_tokens, tool_calls, error_code, error_message
`;

function runParams(run: AiAgentRun): readonly unknown[] {
  return [
    run.id,
    OWNER,
    run.conversationId,
    run.providerConfigId,
    run.providerKind,
    run.requestedModelId,
    run.resolvedModelId,
    run.mode,
    run.status,
    run.latencyMs,
    run.ttftMs,
    run.usage?.inputTokens ?? null,
    run.usage?.outputTokens ?? null,
    run.usage?.totalTokens ?? null,
    JSON.stringify(run.toolCalls),
    run.errorCode,
    run.errorMessage,
  ];
}

const runValues = `
  $1, $2, (SELECT id FROM conversation),
  (SELECT id FROM geo.ai_provider_configs WHERE id = $4 AND owner_id = $2 FOR KEY SHARE),
  'agent_chat', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17
`;

@Injectable()
export class AiConversationsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  private async query<T extends QueryResultRow>(
    sql: string,
    params: readonly unknown[],
    validateReferences = false,
  ) {
    try {
      return await this.database.query<T>(sql, params);
    } catch (error) {
      if (
        validateReferences &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23503'
      ) {
        throw new BadRequestException(
          'Referenced area or analysis does not exist',
        );
      }
      throw new ServiceUnavailableException(DATABASE_ERROR);
    }
  }

  async create(body: CreateAiConversation) {
    const {
      rows: [row],
    } = await this.query<ConversationRow>(
      `INSERT INTO geo.ai_conversations (owner_id, title, active_area_id, active_analysis_id)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [
        OWNER,
        body.title ?? 'Nova conversa',
        body.activeAreaId ?? null,
        body.activeAnalysisId ?? null,
      ],
      true,
    );
    return toConversation(row);
  }

  async list(limit: number) {
    const { rows } = await this.query<ConversationRow>(
      `SELECT c.*, COUNT(m.id)::int AS message_count
       FROM geo.ai_conversations c LEFT JOIN geo.ai_messages m ON m.conversation_id = c.id
       WHERE c.owner_id = $1 GROUP BY c.id ORDER BY c.updated_at DESC, c.id DESC LIMIT $2`,
      [OWNER, limit],
    );
    return { count: rows.length, items: rows.map(toConversation) };
  }

  async find(id: string) {
    const {
      rows: [row],
    } = await this.query<ConversationRow>(
      'SELECT * FROM geo.ai_conversations WHERE owner_id = $1 AND id = $2',
      [OWNER, id],
    );
    if (!row) throw new NotFoundException('AI conversation not found');
    return toConversation(row);
  }

  async detail(id: string) {
    const conversation = await this.find(id);
    const { rows } = await this.query<MessageRow>(
      `SELECT m.* FROM geo.ai_messages m JOIN geo.ai_conversations c ON c.id = m.conversation_id
       WHERE c.owner_id = $1 AND c.id = $2 ORDER BY m.created_at ASC, m.id ASC`,
      [OWNER, id],
    );
    return {
      ...conversation,
      messageCount: rows.length,
      messages: rows.map(toMessage),
    };
  }

  async remove(id: string): Promise<void> {
    const { rowCount } = await this.query(
      'DELETE FROM geo.ai_conversations WHERE owner_id = $1 AND id = $2',
      [OWNER, id],
    );
    if (!rowCount) throw new NotFoundException('AI conversation not found');
  }

  async contextWindow(id: string, currentContent: string) {
    const { rows } = await this.query<Pick<MessageRow, 'role' | 'content'>>(
      `SELECT m.role, RIGHT(m.content, $4) AS content
       FROM geo.ai_messages m JOIN geo.ai_conversations c ON c.id = m.conversation_id
       WHERE c.owner_id = $1 AND c.id = $2
       ORDER BY m.created_at DESC, m.id DESC LIMIT $3`,
      [OWNER, id, CONTEXT_LIMIT - 1, CONTEXT_CHARACTERS],
    );
    return buildConversationWindow(
      rows,
      CONTEXT_CHARACTERS - currentContent.length,
    );
  }

  async appendUser(
    id: string,
    content: string,
    areaId: string | null,
    analysisId: string | null,
  ) {
    const {
      rows: [row],
    } = await this.query<MessageRow>(
      `WITH conversation AS (
         UPDATE geo.ai_conversations SET updated_at = now(), active_area_id = $3, active_analysis_id = $4
         WHERE owner_id = $1 AND id = $2 RETURNING id
       )
       INSERT INTO geo.ai_messages (conversation_id, role, content)
       SELECT id, 'user', $5 FROM conversation RETURNING *`,
      [OWNER, id, areaId, analysisId, content],
      true,
    );
    if (!row) throw new NotFoundException('AI conversation not found');
    return toMessage(row);
  }

  async complete(
    run: AiAgentRun,
    content: string,
    metadata: Record<string, unknown>,
    previousAnalysisId: string | null,
    activeAnalysisId: string | null,
  ) {
    const {
      rows: [row],
    } = await this.query<{ id: string }>(
      `WITH conversation AS (
         UPDATE geo.ai_conversations SET updated_at = now(),
           active_analysis_id = CASE
             WHEN $20::uuid IS DISTINCT FROM $21::uuid AND active_analysis_id IS NOT DISTINCT FROM $20
             THEN (SELECT id FROM geo.risk_analyses WHERE id = $21 FOR KEY SHARE)
             ELSE active_analysis_id END
         WHERE owner_id = $2 AND id = $3 RETURNING id
       ), recorded AS (
         INSERT INTO geo.ai_runs (${runColumns})
         SELECT ${runValues} FROM conversation
       )
       INSERT INTO geo.ai_messages (conversation_id, role, content, metadata)
       SELECT id, 'assistant', $18, $19::jsonb FROM conversation RETURNING id`,
      [
        ...runParams(run),
        content,
        JSON.stringify(metadata),
        previousAnalysisId,
        activeAnalysisId,
      ],
    );
    if (!row) throw new NotFoundException('AI conversation not found');
    return row.id;
  }

  async recordFailure(run: AiAgentRun): Promise<void> {
    await this.query(
      `WITH conversation AS (
         SELECT id FROM geo.ai_conversations WHERE owner_id = $2 AND id = $3 FOR KEY SHARE
       )
       INSERT INTO geo.ai_runs (${runColumns}) VALUES (${runValues}) ON CONFLICT (id) DO NOTHING`,
      runParams(run),
    );
  }

  async listRuns({
    limit,
    conversationId,
  }: {
    limit: number;
    conversationId?: string;
  }) {
    const { rows } = await this.query<RunRow>(
      `SELECT * FROM geo.ai_runs WHERE owner_id = $1 AND ($2::uuid IS NULL OR conversation_id = $2)
       ORDER BY created_at DESC, id DESC LIMIT $3`,
      [OWNER, conversationId ?? null, limit],
    );
    return {
      count: rows.length,
      items: rows.map((row) => ({
        id: row.id,
        conversationId: row.conversation_id,
        providerConfigId: row.provider_config_id,
        operation: row.operation,
        providerKind: row.provider_kind,
        requestedModelId: row.model_id,
        resolvedModelId: row.resolved_model_id,
        mode: row.mode,
        status: row.status,
        latencyMs: row.latency_ms,
        ttftMs: row.ttft_ms,
        usage: [row.input_tokens, row.output_tokens, row.total_tokens].some(
          (count) => count !== null,
        )
          ? {
              inputTokens: row.input_tokens,
              outputTokens: row.output_tokens,
              totalTokens: row.total_tokens,
            }
          : null,
        toolCalls: row.tool_calls,
        errorCode: row.error_code,
        errorMessage: row.error_message,
        createdAt: row.created_at.toISOString(),
      })),
    };
  }
}
