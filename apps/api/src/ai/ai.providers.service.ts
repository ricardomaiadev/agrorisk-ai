import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  APICallError,
  generateText,
  isStepCount,
  tool,
  type LanguageModel,
} from 'ai';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import type { AiRunStatus } from './ai.conversations.service.js';
import { AiCryptoService } from './ai.crypto.js';
import {
  AI_PROVIDERS_CATALOG,
  allowsProviderLoopback,
  MODEL_DISCOVERY_BILLING_NOTICE,
  suggestedModel,
} from './ai.providers-catalog.js';
import type {
  CreateAiProvider,
  UpdateAiProvider,
} from './ai.providers.validation.js';
import { AiSsrfGuardService } from './ai.ssrf.js';
import type {
  AiDiscoveredModelsResponse,
  AiProviderConfigView,
  AiProvidersListResponse,
  AiProviderTestResponse,
  AiProviderType,
  AiTestStatus,
  AiTokenUsage,
} from './ai.types.js';

const OWNER = 'local';
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const PING = 'ping_agrorisk_tools';
const PING_ECHO = 'agrorisk';
const DATABASE_ERROR = 'Database service temporarily unavailable';
const SECRET_ERROR = 'AI credential storage temporarily unavailable';
const UNAVAILABLE = 'AI provider connection failed';

interface ProviderRow {
  id: string;
  name: string;
  provider_kind: AiProviderType;
  model_id: string;
  base_url: string | null;
  encrypted_api_key: string | null;
  api_key_preview: string | null;
  timeout_ms: number;
  max_output_tokens: number;
  is_active: boolean;
  supports_tool_calling: boolean | null;
  last_tested_at: Date | null;
  last_test_status: AiTestStatus;
  last_test_error: string | null;
  last_resolved_model_id: string | null;
  created_at: Date;
  updated_at: Date;
  revision: string;
}

function toView(row: ProviderRow): AiProviderConfigView {
  return {
    id: row.id,
    name: row.name,
    providerKind: row.provider_kind,
    modelId: row.model_id,
    baseUrl: row.base_url,
    hasApiKey: row.encrypted_api_key !== null,
    apiKeyPreview: row.api_key_preview,
    timeoutMs: row.timeout_ms,
    maxOutputTokens: row.max_output_tokens,
    isActive: row.is_active,
    supportsToolCalling: row.supports_tool_calling,
    lastTestedAt: row.last_tested_at?.toISOString() ?? null,
    lastTestStatus: row.last_test_status,
    lastTestError: row.last_test_error,
    lastResolvedModelId: row.last_resolved_model_id ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const modelListSchema = z.object({
  data: z.array(z.object({ id: z.string() })),
});
const geminiListSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      supportedGenerationMethods: z.array(z.string()).optional(),
    }),
  ),
});

export function runError(
  error: unknown,
  signal: AbortSignal,
): {
  status: Exclude<AiRunStatus, 'succeeded'>;
  code: string;
  message: string;
} {
  if (signal.aborted)
    return {
      status: 'timeout',
      code: 'timeout',
      message: 'AI provider request timed out',
    };
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 429) {
      return {
        status: 'rate_limited',
        code: 'rate_limited',
        message: 'AI provider rate limit exceeded',
      };
    }
    if (error.statusCode === 401 || error.statusCode === 403) {
      return {
        status: 'failed',
        code: 'authentication_failed',
        message: 'AI provider authentication failed',
      };
    }
  }
  return {
    status: 'failed',
    code: 'provider_unavailable',
    message: UNAVAILABLE,
  };
}

export function tokenCount(value: number | undefined): number | null {
  return value !== undefined &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 2147483647
    ? value
    : null;
}

export function sanitizeResolvedModelId(
  raw: unknown,
  apiKey?: string,
): string | null {
  if (typeof raw !== 'string') return null;
  const id = raw.trim();
  // oxlint-disable-next-line eslint/no-control-regex
  const hasControl = /[\u0000-\u001f\u007f]/u.test(raw);
  return id &&
    id.length <= 160 &&
    !hasControl &&
    (!apiKey || !raw.includes(apiKey))
    ? id
    : null;
}

@Injectable()
export class AiProvidersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: AiCryptoService,
    private readonly ssrf: AiSsrfGuardService,
  ) {}

  private async query(
    sql: string,
    params: readonly unknown[],
    retrySwitch = false,
  ) {
    // Each switch is a single transaction. A conflicting concurrent switch can be retried
    // with a fresh snapshot after PostgreSQL rolls back the entire statement.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.database.query<ProviderRow>(sql, params);
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? error.code
            : null;
        const activeConflict =
          code === '23505' &&
          error !== null &&
          typeof error === 'object' &&
          'constraint' in error &&
          error.constraint === 'ai_provider_configs_one_active_idx';
        if (
          retrySwitch &&
          attempt < 3 &&
          (activeConflict || code === '40001' || code === '40P01')
        )
          continue;
        throw new ServiceUnavailableException(DATABASE_ERROR);
      }
    }
  }

  private async find(id: string): Promise<ProviderRow> {
    const {
      rows: [row],
    } = await this.query(
      'SELECT *, xmin::text AS revision FROM geo.ai_provider_configs WHERE owner_id = $1 AND id = $2',
      [OWNER, id],
    );
    if (!row) throw new NotFoundException('AI provider not found');
    return row;
  }

  async list(): Promise<AiProvidersListResponse> {
    const { rows } = await this.query(
      'SELECT * FROM geo.ai_provider_configs WHERE owner_id = $1 ORDER BY created_at, id',
      [OWNER],
    );
    return this.toList(rows.map(toView));
  }

  private toList(items: AiProviderConfigView[]): AiProvidersListResponse {
    const activeProviderId = items.find((item) => item.isActive)?.id ?? null;
    return {
      items,
      activeProviderId,
      encryptionMode: this.crypto.encryptionMode,
      activeMode: activeProviderId ? 'llm' : 'deterministic_no_llm',
    };
  }

  private async validateBaseUrl(
    kind: AiProviderType,
    baseUrl: string | null,
  ): Promise<string | null> {
    const endpoint = baseUrl ?? AI_PROVIDERS_CATALOG[kind].defaultBaseUrl;
    if (!endpoint) throw new BadRequestException('Base URL is required');
    try {
      const url = await this.ssrf.assertSafeUrl(
        endpoint,
        allowsProviderLoopback(kind),
      );
      return baseUrl === null ? null : url.href.replace(/\/+$/, '');
    } catch {
      throw new BadRequestException(
        'AI provider base URL is invalid or disallowed',
      );
    }
  }

  private async encrypt(key: string): Promise<string> {
    try {
      return await this.crypto.encrypt(key);
    } catch {
      throw new ServiceUnavailableException(SECRET_ERROR);
    }
  }

  async create(body: CreateAiProvider): Promise<AiProviderConfigView> {
    const baseUrl = await this.validateBaseUrl(
      body.providerKind,
      body.baseUrl ?? null,
    );
    const encrypted = body.apiKey ? await this.encrypt(body.apiKey) : null;
    const {
      rows: [row],
    } = await this.query(
      `
      WITH deactivated AS (
        UPDATE geo.ai_provider_configs SET is_active = false, updated_at = now()
        WHERE owner_id = $1 AND is_active AND $10::boolean
        RETURNING id
      )
      INSERT INTO geo.ai_provider_configs (
        owner_id, name, provider_kind, model_id, base_url, encrypted_api_key,
        api_key_preview, timeout_ms, max_output_tokens, is_active
      )
      SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10 AND barrier.changed >= 0
      FROM (SELECT count(*) AS changed FROM deactivated) AS barrier
      RETURNING *
    `,
      [
        OWNER,
        body.name,
        body.providerKind,
        body.modelId,
        baseUrl,
        encrypted,
        body.apiKey ? this.crypto.preview(body.apiKey) : null,
        body.timeoutMs ?? 30000,
        body.maxOutputTokens ?? 2048,
        body.isActive ?? false,
      ],
      body.isActive,
    );
    return toView(row);
  }

  async update(
    id: string,
    body: UpdateAiProvider,
  ): Promise<AiProviderConfigView> {
    const row = await this.find(id);
    const nextKind = body.providerKind ?? row.provider_kind;
    const providerKindChanged = nextKind !== row.provider_kind;
    const baseUrl = await this.validateBaseUrl(
      nextKind,
      body.baseUrl === undefined
        ? providerKindChanged
          ? null
          : row.base_url
        : body.baseUrl,
    );
    const previousEndpoint =
      row.base_url ?? AI_PROVIDERS_CATALOG[row.provider_kind].defaultBaseUrl;
    const nextEndpoint = baseUrl ?? AI_PROVIDERS_CATALOG[nextKind].defaultBaseUrl;
    const originChanged =
      !previousEndpoint ||
      !nextEndpoint ||
      new URL(previousEndpoint).origin !== new URL(nextEndpoint).origin;
    if (
      row.encrypted_api_key &&
      (providerKindChanged || originChanged) &&
      !body.apiKey &&
      !body.clearApiKey
    ) {
      throw new BadRequestException(
        'Changing provider or base URL origin requires a new API key or clearApiKey: true',
      );
    }
    if (
      AI_PROVIDERS_CATALOG[nextKind].requiresApiKey &&
      (body.clearApiKey || !(body.apiKey || row.encrypted_api_key))
    ) {
      throw new BadRequestException('API key is required');
    }
    const encrypted = body.apiKey
      ? await this.encrypt(body.apiKey)
      : row.encrypted_api_key;
    const preview = body.apiKey
      ? this.crypto.preview(body.apiKey)
      : row.api_key_preview;
    const modelId = body.modelId ?? row.model_id;
    const timeout = body.timeoutMs ?? row.timeout_ms;
    const maxTokens = body.maxOutputTokens ?? row.max_output_tokens;
    const changed =
      providerKindChanged ||
      baseUrl !== row.base_url ||
      modelId !== row.model_id ||
      timeout !== row.timeout_ms ||
      maxTokens !== row.max_output_tokens ||
      Boolean(body.apiKey || body.clearApiKey);

    const {
      rows: [updated],
    } = await this.query(
      `
      UPDATE geo.ai_provider_configs SET
        name = $3, model_id = $4, base_url = $5, encrypted_api_key = $6, api_key_preview = $7,
        timeout_ms = $8, max_output_tokens = $9, updated_at = now(),
        supports_tool_calling = CASE WHEN $10 THEN NULL ELSE supports_tool_calling END,
        last_tested_at = CASE WHEN $10 THEN NULL ELSE last_tested_at END,
        last_test_status = CASE WHEN $10 THEN 'never' ELSE last_test_status END,
        last_test_error = CASE WHEN $10 THEN NULL ELSE last_test_error END,
        last_resolved_model_id = CASE WHEN $10 THEN NULL ELSE last_resolved_model_id END,
        provider_kind = $12
      WHERE owner_id = $1 AND id = $2 AND xmin::text = $11
      RETURNING *
    `,
      [
        OWNER,
        id,
        body.name ?? row.name,
        modelId,
        baseUrl,
        body.clearApiKey ? null : encrypted,
        body.clearApiKey ? null : preview,
        timeout,
        maxTokens,
        changed,
        row.revision,
        nextKind,
      ],
    );
    if (!updated)
      throw new ConflictException('AI provider changed during the update');
    return toView(updated);
  }

  async remove(id: string): Promise<void> {
    const { rowCount } = await this.query(
      'DELETE FROM geo.ai_provider_configs WHERE owner_id = $1 AND id = $2',
      [OWNER, id],
    );
    if (!rowCount) throw new NotFoundException('AI provider not found');
  }

  async activate(id: string): Promise<AiProviderConfigView> {
    const {
      rows: [row],
    } = await this.query(
      `
      WITH target AS MATERIALIZED (
        SELECT id FROM geo.ai_provider_configs WHERE owner_id = $1 AND id = $2 FOR UPDATE
      ), deactivated AS (
        UPDATE geo.ai_provider_configs SET is_active = false, updated_at = now()
        WHERE owner_id = $1 AND is_active AND id <> $2 AND EXISTS (SELECT 1 FROM target)
        RETURNING id
      )
      UPDATE geo.ai_provider_configs AS p SET is_active = barrier.changed >= 0, updated_at = now()
      FROM target CROSS JOIN (SELECT count(*) AS changed FROM deactivated) AS barrier
      WHERE p.id = target.id
      RETURNING p.*
    `,
      [OWNER, id],
      true,
    );
    if (!row) throw new NotFoundException('AI provider not found');
    return toView(row);
  }

  async deactivate(): Promise<AiProvidersListResponse> {
    const { rows } = await this.query(
      `
      WITH deactivated AS (
        UPDATE geo.ai_provider_configs SET is_active = false, updated_at = now()
        WHERE owner_id = $1 AND is_active
        RETURNING *
      )
      SELECT * FROM deactivated
      UNION ALL
      SELECT p.* FROM geo.ai_provider_configs AS p
      WHERE p.owner_id = $1 AND NOT EXISTS (SELECT 1 FROM deactivated WHERE id = p.id)
      ORDER BY created_at, id
    `,
      [OWNER],
    );
    return this.toList(
      rows.map((row) => ({ ...toView(row), isActive: false })),
    );
  }

  private async connection(row: ProviderRow, signal: AbortSignal) {
    const kind = row.provider_kind;
    const catalog = AI_PROVIDERS_CATALOG[kind];
    const endpoint = row.base_url ?? catalog.defaultBaseUrl;
    if (!endpoint) throw new Error('Missing AI provider URL');
    const allowLoopback = allowsProviderLoopback(kind);
    const url = await this.ssrf.assertSafeUrl(endpoint, allowLoopback, signal);
    const apiKey = row.encrypted_api_key
      ? await this.crypto.decrypt(row.encrypted_api_key)
      : undefined;
    if (catalog.requiresApiKey && !apiKey)
      throw new Error('Missing AI provider credential');
    return {
      baseURL: url.href.replace(/\/+$/, ''),
      url,
      apiKey,
      allowLoopback,
    };
  }

  async discoverModels(id: string): Promise<AiDiscoveredModelsResponse> {
    const row = await this.find(id);
    const signal = AbortSignal.timeout(row.timeout_ms);
    const kind = row.provider_kind;
    try {
      const { baseURL, apiKey, allowLoopback } = await this.connection(
        row,
        signal,
      );
      const headers = new Headers({ Accept: 'application/json' });
      if (apiKey) {
        if (kind === 'gemini') headers.set('x-goog-api-key', apiKey);
        else if (kind === 'anthropic') headers.set('x-api-key', apiKey);
        else headers.set('authorization', `Bearer ${apiKey}`);
      }
      if (kind === 'anthropic') headers.set('anthropic-version', '2023-06-01');
      const response = await this.ssrf.safeFetch(
        `${baseURL}/models`,
        { headers, signal },
        allowLoopback,
        MAX_RESPONSE_BYTES,
      );
      if (!response.ok) throw new Error(UNAVAILABLE);

      const payload: unknown = await response.json();
      const ids =
        kind === 'gemini'
          ? geminiListSchema
              .parse(payload)
              .models.filter(
                (model) =>
                  model.supportedGenerationMethods?.includes(
                    'generateContent',
                  ) ?? true,
              )
              .map((model) => model.name.replace(/^models\//, ''))
          : modelListSchema.parse(payload).data.map((model) => model.id);
      const models = [
        ...new Set(
          ids.filter(
            (id) =>
              id.length > 0 &&
              id.length <= 160 &&
              // oxlint-disable-next-line eslint/no-control-regex
              !/[\u0000-\u0020\u007f]/u.test(id) &&
              (!apiKey || !id.includes(apiKey)),
          ),
        ),
      ].map((id) => suggestedModel(kind, id));
      return {
        source: 'live_api',
        models,
        warning: null,
        billingNotice: MODEL_DISCOVERY_BILLING_NOTICE,
      };
    } catch {
      return {
        source: 'catalog_fallback',
        billingNotice: MODEL_DISCOVERY_BILLING_NOTICE,
        models: AI_PROVIDERS_CATALOG[kind].suggestedModels,
        warning: 'Live model discovery is temporarily unavailable',
      };
    }
  }

  private createLanguageModel(
    row: ProviderRow,
    {
      baseURL,
      url,
      apiKey,
      allowLoopback,
    }: Awaited<ReturnType<AiProvidersService['connection']>>,
  ): LanguageModel {
    const fetch = this.ssrf.createPinnedFetch(
      url,
      allowLoopback,
      MAX_RESPONSE_BYTES,
    );
    const options = { baseURL, apiKey, fetch };
    switch (row.provider_kind) {
      case 'gemini':
        return createGoogleGenerativeAI(options)(row.model_id);
      case 'openai':
        return createOpenAI(options).chat(row.model_id);
      case 'anthropic':
        return createAnthropic(options)(row.model_id);
      default:
        return createOpenAICompatible({
          ...options,
          name: row.provider_kind,
        }).chatModel(row.model_id);
    }
  }

  async createActiveLanguageModel() {
    const runtime = await this.getActiveProviderRuntime(
      new AbortController().signal,
    );
    return runtime && { model: runtime.model, provider: runtime.provider };
  }

  async getActiveProviderRuntime(signal: AbortSignal) {
    const {
      rows: [row],
    } = await this.query(
      'SELECT * FROM geo.ai_provider_configs WHERE owner_id = $1 AND is_active',
      [OWNER],
    );
    if (!row) return null;
    try {
      const connection = await this.connection(
        row,
        AbortSignal.any([signal, AbortSignal.timeout(row.timeout_ms)]),
      );
      const { apiKey } = connection;
      const sanitizeError = (message: string) =>
        apiKey ? message.replaceAll(apiKey, '[redacted]') : message;
      // Hold a trailing fragment only if it could be the beginning of the key.
      const redactDelta = (message: string, flush = false) => {
        const safe = sanitizeError(message);
        if (apiKey && !flush) {
          for (
            let length = Math.min(safe.length, apiKey.length - 1);
            length > 0;
            length--
          ) {
            if (safe.endsWith(apiKey.slice(0, length))) {
              return {
                text: safe.slice(0, -length),
                pending: safe.slice(-length),
              };
            }
          }
        }
        return { text: safe, pending: '' };
      };
      return {
        model: this.createLanguageModel(row, connection),
        provider: toView(row),
        sanitizeError,
        redactDelta,
      };
    } catch {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
  }

  async testConnection(id: string): Promise<AiProviderTestResponse> {
    const row = await this.find(id);
    const start = performance.now();
    const abortSignal = AbortSignal.timeout(row.timeout_ms);
    let resolvedModelId: string | null = null;
    let supportsToolCalling = false;
    let modelResponded = false;
    let usage: AiTokenUsage | null = null;
    let failure: ReturnType<typeof runError> | null = null;
    try {
      const connection = await this.connection(row, abortSignal);
      const result = await generateText({
        // A concrete model, no alternate model and no retries (allowFallback: false).
        model: this.createLanguageModel(row, connection),
        abortSignal,
        maxRetries: 0,
        maxOutputTokens: row.max_output_tokens,
        stopWhen: isStepCount(1),
        prompt: `Call ${PING} with echo set to "${PING_ECHO}".`,
        tools: {
          [PING]: tool({
            description:
              'Echo a string to verify the connection to AgroRisk tools.',
            inputSchema: z.object({ echo: z.string() }),
            execute: ({ echo }) => ({ echo }),
          }),
        },
        providerOptions:
          row.provider_kind === 'openrouter'
            ? { openrouter: { provider: { allow_fallbacks: false } } }
            : undefined,
        onWarning: () => undefined,
      });
      resolvedModelId = sanitizeResolvedModelId(
        result.response?.modelId,
        connection.apiKey,
      );
      supportsToolCalling =
        result.finishReason !== 'error' &&
        result.toolCalls.some(
          (call) =>
            call.toolName === PING &&
            result.toolResults.some(
              (entry) =>
                entry.toolName === PING &&
                entry.toolCallId === call.toolCallId &&
                entry.dynamic !== true &&
                entry.output.echo === PING_ECHO,
            ),
        );
      modelResponded =
        result.finishReason !== 'error' &&
        (supportsToolCalling ||
          result.toolCalls.length > 0 ||
          Boolean(result.text.trim()));
      usage = {
        inputTokens: tokenCount(result.usage.inputTokens),
        outputTokens: tokenCount(result.usage.outputTokens),
        totalTokens: tokenCount(result.usage.totalTokens),
      };
      if (!modelResponded)
        failure = {
          status: 'failed',
          code: 'empty_response',
          message: 'AI model returned no usable response',
        };
    } catch (error) {
      failure = runError(error, abortSignal);
    }

    const latencyMs = Math.round(performance.now() - start);
    const {
      rows: [updated],
    } = await this.query(
      `
      WITH tested AS (
        UPDATE geo.ai_provider_configs SET supports_tool_calling = $3, last_tested_at = now(),
          last_test_status = $4, last_test_error = $5, updated_at = now(), last_resolved_model_id = $18
        WHERE owner_id = $1 AND id = $2 AND model_id = $12
          AND base_url IS NOT DISTINCT FROM $13 AND encrypted_api_key IS NOT DISTINCT FROM $14
          AND timeout_ms = $15 AND max_output_tokens = $16 AND provider_kind = $17
        RETURNING *
      ), recorded AS (
        INSERT INTO geo.ai_runs (
          owner_id, provider_config_id, operation, provider_kind, model_id, resolved_model_id, mode, status,
          latency_ms, input_tokens, output_tokens, total_tokens, tool_calls, error_code, error_message
        )
        SELECT owner_id, id, 'connection_test', provider_kind, model_id, $18, 'llm', $6,
          $7, $8, $9, $10, CASE WHEN $3 THEN '[{"toolName":"ping_agrorisk_tools"}]'::jsonb ELSE '[]'::jsonb END, $11, $5
        FROM tested
      )
      SELECT * FROM tested
    `,
      [
        OWNER,
        id,
        supportsToolCalling,
        failure ? 'failed' : 'passed',
        failure?.message ?? null,
        failure?.status ?? 'succeeded',
        latencyMs,
        usage?.inputTokens ?? null,
        usage?.outputTokens ?? null,
        usage?.totalTokens ?? null,
        failure?.code ?? null,
        row.model_id,
        row.base_url,
        row.encrypted_api_key,
        row.timeout_ms,
        row.max_output_tokens,
        row.provider_kind,
        resolvedModelId,
      ],
    );
    if (!updated)
      throw new ConflictException(
        'AI provider changed during the connection test',
      );
    return {
      ok: !failure,
      requestedModelId: row.model_id,
      resolvedModelId,
      latencyMs,
      supportsToolCalling,
      modelResponded,
      usage,
      error: failure?.message ?? null,
      provider: toView(updated),
    };
  }
}
