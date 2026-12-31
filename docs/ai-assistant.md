# AgroRisk AI — Camada Assistiva de Inteligência Artificial (`v0.8.0`)

Este documento define a arquitetura, o protocolo de ancoragem em evidências (*grounding*), as salvaguardas contra alucinação, o modelo de provedor plugável *local-first* e os controles de segurança/limites de uso da camada assistiva de IA do AgroRisk AI.

## 1. Princípio arquitetural

- A camada de IA é **estritamente assistiva e subordinada às evidências determinísticas** já produzidas pelo motor de risco (`v0.5.0`), pela linhagem de dados (`v0.6.0`) e pelos snapshots persistidos em `geo.risk_analyses` (`v0.7.0`).
- A IA **nunca recalcula áreas, interseções ou scores** por conta própria: consome exclusivamente saídas verificáveis de `ReportsService` (`findOne`, `compare`) e `riskMethodology`.
- **Evolução multiprovedor e agente real (Fases A–D da `v0.8.0`):** além da base determinística (`local_deterministic` / `/ai/synthesize` / `/ai/query`), o módulo inclui integração multiprovedor via Vercel AI SDK + Zod (`@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible`), cofre AES-256-GCM, proteção anti-SSRF (IP fixado, `ReadableStream`, `?alt=sse` permitido somente no `createPinnedFetch` da mesma origem), `LocalAdminGuard`, migrações `005_create_ai_agent_tables.sql` e `006_add_resolved_model_to_ai_runs.sql`, 11 ferramentas de domínio (`AiDomainToolsRegistry`), streaming SSE (`/ai/conversations/:id/messages/stream`), observabilidade (`/ai/runs`) e servidor MCP local (`docs/mcp-server.md`).
- **Nota de topologia:** os endpoints administrativos, conversacionais e `/ai/runs` pressupõem execução em loopback (`127.0.0.1`). O proxy de desenvolvimento/preview do Vite também é vinculado explicitamente a `127.0.0.1`. Exposição remota exige autenticação real (`v0.9.0`) e TLS.

## 2. Protocolo do Evidence Packet (`ai.grounding.ts`)

Antes de gerar qualquer síntese ou resposta, o backend constrói um **Evidence Packet** determinístico e compacto a partir do snapshot da análise (e do snapshot de comparação, quando aplicável), atribuindo IDs canônicos verificáveis a cada fato:

| Prefixo | Origem | Exemplo |
|---|---|---|
| `analysis:` | Resumo executivo e identificação do snapshot | `analysis:94a0e1e4` |
| `factor:` | Fator auditável de `scoreBreakdown` | `factor:embargo_overlap:icmbio_embargos` |
| `layer:` | Resultado por camada oficial (`layers`) | `layer:inpe_deter_amz` |
| `evidence:` | Evidência recortada (top `25` por `overlapAreaHa DESC`) | `evidence:icmbio_embargos:123456` |
| `edition:` | Edição vinculada em `datasetEditions` | `edition:ibge_municipalities:RO:2025` |
| `methodology:` | Versão da metodologia oficial | `methodology:1.0.0` |
| `comparison:` | Resumo/alerta da comparação temporal (quando `compare_changes`) | `comparison:94a0e1e4:c97b3483` |

Cada item do Evidence Packet carrega um rótulo curto (`label`), trecho factual sanitizado (`excerpt`) e metadados opcionais (ex.: `evidenceId` e `bbox` para que o frontend permita clicar na citação e focar diretamente a feição no mapa MapLibre).

## 3. Provedor plugável *local-first* (`ai.provider.ts`)

Configuração via variáveis de ambiente opcionais (lidas pelo `ConfigService`, sem exigir alteração de `.env` para execução local):

| Variável | Padrão | Descrição |
|---|---|---|
| `AI_PROVIDER` | `local_deterministic` | `local_deterministic` (100% offline, sem modelo externo) ou `openai_compatible` (Ollama, llama.cpp, vLLM, LM Studio ou endpoint compatível). |
| `AI_BASE_URL` | *(vazio)* | URL base do servidor OpenAI-compatible (ex.: `http://127.0.0.1:11434/v1`). |
| `AI_MODEL` | `agrorisk-grounded-v1` | Nome do modelo exibido no status e enviado ao endpoint compatível. |
| `AI_API_KEY` | *(vazio)* | Chave opcional enviada apenas no header `Authorization: Bearer ...`; **nunca** retornada pela API nem registrada em logs. |
| `AI_TIMEOUT_MS` | `15000` | Timeout por requisição externa (`1000..60000 ms`) aplicado via `AbortSignal.timeout`. |
| `AI_RATE_LIMIT_PER_MIN` | `30` | Limite de requisições por janela deslizante de 60s (`1..300`) em `/ai/synthesize` e `/ai/query`. |

### Modos de execução e fallback seguro

1. **`local_deterministic` (padrão):** sintetiza executive summary, achados priorizados, recomendações técnicas e respostas guiadas diretamente a partir do Evidence Packet, garantindo 100% de ancoragem e operação offline instantânea.
2. **`openai_compatible`:** envia prompt estruturado exigindo saída JSON estrita contendo apenas IDs do Evidence Packet.
   - Se ocorrer timeout, indisponibilidade de rede/HTTP, JSON inválido ou violação de grounding:
     - Com `allowFallback !== false` (padrão): aciona fallback transparente para o sintetizador determinístico, marcando `mode: 'llm_fallback'` e `fallbackReason` (`'timeout' | 'provider_unavailable' | 'invalid_output' | 'grounding_violation'`).
     - Com `allowFallback === false`: retorna `504 Gateway Timeout` (timeout) ou `503 Service Unavailable` (demais falhas), sem fabricar resposta.

## 4. Salvaguardas contra alucinação (`ai.guardrails.ts`)

1. **Validação de saída estruturada:** verifica tipos, campos obrigatórios, tamanhos máximos e ausência de chaves inesperadas no JSON gerado por qualquer LLM.
2. **Verificação estrita de citações:** cada `citationId` deve existir no conjunto exato de IDs do Evidence Packet. Citações inventadas são bloqueadas e contabilizadas em `grounding.blockedCitationCount`. Cada achado exige ao menos 1 citação verificada.
3. **Evidência insuficiente e cobertura parcial:** quando `completeness !== 'complete'` ou `severity === 'inconclusive'`, a resposta marca obrigatoriamente `hasInsufficientEvidence: true`, injeta alerta explícito em `coverageAndLimitations` e **rejeita** saídas de LLM que afirmem regularidade ambiental plena ou ausência comprovada de ocorrências (ex.: "sem risco ambiental", "imóvel regular", "nenhuma infração existente", "100% livre").
4. **Consultas fora de escopo (`intent: 'custom'`):** perguntas sobre temas não cobertos pelos dados determinísticos (ex.: produtividade de safra, previsão do tempo/clima, análise de solo, preço de commodities, CPF/titularidade, parecer jurídico vinculante) retornam `answeredWithEvidence: false` com `outOfScopeNotice` explícito, evitando especulação.

## 5. Rate limiting, timeouts e segurança

- **Rate limiting em memória (`ai.rate-limit.ts`):** janela fixa/deslizante por minuto configurável por `AI_RATE_LIMIT_PER_MIN`, retornando `429 Too Many Requests` e header `Retry-After` (segundos inteiros positivos) ao exceder o limite.
- **Validação estrita:** rejeita `400` para query params desconhecidos, campos extras, UUID inválido, `intent` inválido, `question` fora de `3..400` caracteres, `compareWithAnalysisId === analysisId` e caractere NUL (`\0`).
- **Privacidade e LGPD:** somente atributos já sanitizados do snapshot seguem para o provedor; `GET /ai/status` nunca expõe `AI_API_KEY` nem credenciais embutidas em `AI_BASE_URL`. Os resultados preservam o aviso transparente de que o nome da AOI e o eventual código CAR devem ser revisados antes de compartilhamento externo.
