-- Up Migration
CREATE TABLE geo.ai_provider_configs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id text NOT NULL DEFAULT 'local',
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    provider_kind varchar(32) NOT NULL CHECK (provider_kind IN ('gemini','openai','anthropic','groq','openrouter','ollama','openai_compatible')),
    model_id varchar(160) NOT NULL CHECK (char_length(btrim(model_id)) BETWEEN 1 AND 160),
    base_url text,
    encrypted_api_key text,
    api_key_preview varchar(16),
    timeout_ms integer NOT NULL DEFAULT 30000 CHECK (timeout_ms BETWEEN 1000 AND 120000),
    max_output_tokens integer NOT NULL DEFAULT 2048 CHECK (max_output_tokens BETWEEN 128 AND 16384),
    is_active boolean NOT NULL DEFAULT false,
    supports_tool_calling boolean,
    last_tested_at timestamptz,
    last_test_status varchar(16) NOT NULL DEFAULT 'never' CHECK (last_test_status IN ('never','passed','failed')),
    last_test_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ai_provider_configs_one_active_idx ON geo.ai_provider_configs (owner_id) WHERE is_active = true;

CREATE TABLE geo.ai_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id text NOT NULL DEFAULT 'local',
    title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
    active_area_id uuid REFERENCES geo.areas_of_interest(id) ON DELETE SET NULL,
    active_analysis_id uuid REFERENCES geo.risk_analyses(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_conversations_owner_updated_idx ON geo.ai_conversations (owner_id, updated_at DESC);

CREATE TABLE geo.ai_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES geo.ai_conversations(id) ON DELETE CASCADE,
    role varchar(16) NOT NULL CHECK (role IN ('user','assistant','system')),
    content text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_messages_conversation_created_idx ON geo.ai_messages (conversation_id, created_at ASC, id ASC);

CREATE TABLE geo.ai_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id text NOT NULL DEFAULT 'local',
    conversation_id uuid REFERENCES geo.ai_conversations(id) ON DELETE SET NULL,
    provider_config_id uuid REFERENCES geo.ai_provider_configs(id) ON DELETE SET NULL,
    operation varchar(32) NOT NULL,
    provider_kind varchar(32) NOT NULL,
    model_id varchar(160) NOT NULL,
    mode varchar(24) NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('succeeded','failed','timeout','rate_limited')),
    latency_ms integer NOT NULL CHECK (latency_ms >= 0),
    ttft_ms integer,
    input_tokens integer,
    output_tokens integer,
    total_tokens integer,
    tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,
    error_code varchar(64),
    error_message text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_runs_owner_created_idx ON geo.ai_runs (owner_id, created_at DESC);

-- Down Migration
DROP TABLE geo.ai_runs;
DROP TABLE geo.ai_messages;
DROP TABLE geo.ai_conversations;
DROP TABLE geo.ai_provider_configs;
