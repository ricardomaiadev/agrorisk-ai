# AgroRisk AI — Roadmap

## Objetivo

O **AgroRisk AI** é um projeto autoral de portfólio e aprendizado voltado à inteligência geoespacial e análise de risco agrícola e socioambiental. A arquitetura suporta cobertura nacional de forma progressiva (usando Rondônia apenas como conjunto inicial para desenvolvimento e validação), combinando operações geoespaciais determinísticas e verificáveis em PostGIS (`EPSG:4674` → GeoJSON `EPSG:4326`) com evolução incremental para imóveis rurais, camadas socioambientais, motor explicável de risco, engenharia de dados, relatórios históricos, sensoriamento remoto, inteligência climática e IA assistiva fundamentada em ferramentas do sistema.

## Legenda e regra de atualização

- `[x]` Concluído e comprovado por build, lint, testes ou verificação objetiva aplicável.
- `[~]` Implementado e validado parcialmente, pendente de verificação externa ou aprovação humana.
- `[ ]` Pendente (não iniciado).

**Regra:** atualizar este arquivo somente com evidências comprovadas. Não marcar `[x]` itens não verificados, pendentes de navegador/banco ou aguardando aprovação humana.

## Visão geral

| Versão | Título | Status | Referência |
|---|---|---|---|
| `v0.1.0` | Fundação tecnológica | `[x]` Concluída | Tag `v0.1.0` (`44b1f75`) |
| `v0.2.0` | Inteligência geoespacial | `[x]` Concluída | Tag `v0.2.0` (merge `dev` → `main`) |
| `v0.3.0` | Imóveis rurais e áreas de interesse | `[x]` Concluída | Tag `v0.3.0` (merge `dev` → `main`) |
| `v0.4.0` | Camadas socioambientais | `[x]` Concluída | Tag `v0.4.0` (merge `dev` → `main`) |
| `v0.5.0` | Motor de análise de riscos | `[x]` Concluída | Tag `v0.5.0` (merge `dev` → `main`) |
| `v0.6.0` | Engenharia de dados | `[x]` Concluída | Tag `v0.6.0` (merge `dev` → `main`) |
| `v0.7.0` | Relatórios e histórico | `[x]` Concluída | Tag `v0.7.0` (merge `dev` → `main`) |
| `v0.8.0` | Inteligência artificial | `[ ]` Pendente | Não iniciada |
| `v0.9.0` | Qualidade, desempenho e segurança | `[ ]` Pendente | Não iniciada |
| `v1.0.0` | Portfólio consolidado | `[ ]` Pendente | Não iniciada |

---

## v0.1.0 — Fundação tecnológica `[x]`

**Conclusão comprovada:** tag `v0.1.0`, merge em `main` (`44b1f75`).

- [x] Monorepo TypeScript/Node.js 24 (`apps/api` e `apps/web`) configurado com build, lint e testes.
- [x] API NestJS 12 com Fastify configurada em modo ESM.
- [x] Banco PostgreSQL 18 + PostGIS 3.7 em `compose.yaml` integrado via `DatabaseService` e `GET /health`.
- [x] Mapa base interativo com MapLibre GL em `apps/web`.

## v0.2.0 — Inteligência geoespacial `[x]`

**Conclusão comprovada:** tag `v0.2.0` em `main`, incluindo migração PostGIS (`e608108`), carga IBGE 2025 (`8d3b895`), API GeoJSON e mapa interativo (`fd448a4`), fluxo de agentes (`2283ae3`) e ajustes pós-validação visual (`9b5ff1d`).

- [x] Migração `geo.municipalities` (`MultiPolygon`, `EPSG:4674`, índice GiST) — commit `e608108`.
- [x] Importação oficial da malha municipal IBGE 2025 de Rondônia (52 municípios validados) — commit `8d3b895`.
- [x] API GeoJSON RFC 7946 em `EPSG:4326` (`GET /municipalities` com filtros `state`, `year`, `q`, `bbox`, `lng`/`lat`, `simplify` e `GET /municipalities/:ibgeCode`) com 95 testes unitários, 22 e2e, revisão independente aplicada e validação SQL/GiST no PostGIS real — commit `fd448a4`.
- [x] Visualização interativa no MapLibre (`apps/web`): camada municipal, busca por nome/IBGE, painel de detalhes, filtro espacial por área visível (`bbox`) e consulta ponto-no-polígono (`ST_Covers`), com build e lint limpos — commit `fd448a4`.
- [x] Commit das funcionalidades da `v0.2.0` na branch `dev` com aprovação humana (`fd448a4`).
- [x] Validação visual interativa no navegador (`http://127.0.0.1:5175/`): 52 municípios renderizados em `EPSG:4326` (HTTP `200` `application/geo+json`, `0` erros e `0` avisos no console), busca/seleção, filtro `bbox`, hover, clique ponto-no-polígono (`ST_Covers`), alternância de camada e responsividade mobile (`390x844`) comprovados.
- [x] Aprovação humana para push, merge em `main` e criação da tag `v0.2.0`.

## v0.3.0 — Imóveis rurais e áreas de interesse `[x]`

**Conclusão comprovada:** tag `v0.3.0` em `main`, incluindo diretrizes permanentes e análise do CAR (`b668e9f`), desacoplamento nacional e módulo completo de áreas/imóveis rurais (`222b579`), migração PostGIS `002`, revisão independente do Codex, 197 testes unitários, 42 e2e e validação visual desktop/mobile.

- [x] **Entrega 1:** Desacoplamento estrutural de Rondônia (cobertura nacional progressiva no importador, API e frontend) e avaliação técnica/legal dos dados públicos do CAR ([docs/car-viability.md](docs/car-viability.md)) — commits `b668e9f` e `222b579`.
- [x] **Entrega 2:** Modelo e migração PostGIS (`002_create_areas_of_interest.sql`, `EPSG:4674`, índice GiST) + API CRUD/espacial `/areas` (distinção `drawn`/`imported` vs `car_official`, validação geométrica, área em hectares, municípios intersectados e status topológico de cobertura territorial) — implementada via Codex, migração aplicada, bugs reais (`overlaps` e CORS `PATCH`/`DELETE`) corrigidos, validada com 197 testes unitários, 42 e2e, `tsc --noEmit` completo e PostGIS real — commit `222b579`.
- [x] **Entrega 3:** Interface MapLibre (`apps/web`) para desenho de polígonos (clique e teclado), importação GeoJSON (`máx. 512 KB`, até `10.000` vértices), listagem, seleção, edição segura (metadados preservando geometria ou substituição explícita), remoção, área em hectares, municípios intersectados, aviso explícito de cobertura territorial e atribuição compacta no mobile — commit `222b579`.
- [x] **Entrega 4:** Governança controlada de `car_official` (código canônico + fonte oficial obrigatória, sem importação nacional massiva), revisão independente do Codex (`01a2a469-9c93-7990-85e1-097c41e73f7c`) com achados relevantes corrigidos, verificação topológica no PostGIS real (`full`, `partial`, `outside_coverage`, fallback `tiny_sub_micro`) e validação visual/funcional/responsiva (`1280x800` e `390x844`) no navegador (`0` erros, `0` avisos, `0` issues no DevTools) — commit `222b579`.
- [x] Aprovação humana para commit, push, merge em `main` e criação da tag `v0.3.0`.

## v0.4.0 — Camadas socioambientais `[x]`

**Conclusão comprovada:** tag `v0.4.0` em `main`, incluindo governança WFS oficial, backend híbrido `/layers` + PostGIS, visualização temática/legendas no MapLibre, revisão independente do Codex (`01a2ae7e-3f7c-79c2-b693-89719c35dd97`), 266 testes unitários, 55 e2e, verificação PostGIS real e validação visual desktop/mobile — commit `d844001`.

**Critérios de conclusão e entregas incrementais:**

- [x] **Entrega 1:** Sondagem ao vivo (somente leitura) dos geosserviços públicos oficiais via OGC WFS 2.0.0, seleção de 3 camadas (`icmbio_ucs_federais`, `icmbio_embargos`, `inpe_deter_amz`) seguindo a arquitetura híbrida sob demanda (sem importação massiva nem nova migração), registro de fontes postergadas (FUNAI TLS, IBAMA DNS, MMA CNUC) e governança documentada em [docs/socioenvironmental-sources.md](docs/socioenvironmental-sources.md).
- [x] **Entrega 2:** Backend híbrido `apps/api/src/layers/` (`GET /layers` e `GET /layers/:layerId/features` com normalização/interseção PostGIS em `EPSG:4326`, cache TTL 5 min por `bbox` exato, snapshot consistente de AOI, fallback lazy `1e-9`, `maxQuerySpanDeg: 8` em UCs, privacidade LGPD e distinção `available`/`outside_coverage`/`bbox_too_large`/`unavailable`) implementado via Codex (`01a2ae75-4383-7e51-bce4-ea43ff3e38c5`) e validado com `build`, `lint`, `tsc --noEmit`, 266 testes unitários e 55 e2e.
- [x] **Entrega 3:** Controle de visibilidade, estilo temático, legenda flutuante (oculta no mobile), atribuição oficial, consulta por área visível ou AOI (seletor não filtrado), paginação acessível por teclado, diferenciação explícita entre zero confirmado / resultado não conclusivo / fora de cobertura / recorte amplo / indisponibilidade da fonte vs erro de banco no MapLibre (`apps/web`).
- [x] **Entrega 4:** Revisão independente do Codex (`01a2ae7e-3f7c-79c2-b693-89719c35dd97`, 8 achados corrigidos), verificação determinística no PostGIS real (`38 ms`, fallback `1e-9`, colapso `1e-12`, snapshot AOI `332.911,3524 ha` / `100%`), consultas WFS oficiais ao vivo (`icmbio_ucs_federais`, `icmbio_embargos` sem vazamento PII, `inpe_deter_amz` incluindo `outside_coverage`, `bbox_too_large` e tratamento de timeout `503`) e validação visual desktop (`1280x800`) e mobile (`390x844`) no navegador (`0` warnings, `0` issues no DevTools, zero regressões em `Municípios` e `Áreas`).
- [x] Aprovação humana para commit, push, merge em `main` e tag `v0.4.0`.

## v0.5.0 — Motor de análise de riscos `[x]`

**Conclusão comprovada:** tag `v0.5.0` em `main`, incluindo metodologia autoral versionada ([docs/risk-engine.md](docs/risk-engine.md)), backend determinístico `/risk` + união espacial anti-dupla-contagem em PostGIS, aba **Risco** e destaque de evidências recortadas no MapLibre, revisão independente do Codex (`01a2bd95-caa0-7a63-a3fb-7e0046bd62ee`), 346 testes unitários, 66 e2e, validação PostGIS/WFS real e validação visual desktop/mobile — commit `b806886`.

**Critérios de conclusão e entregas incrementais:**

- [x] **Entrega 1:** Especificação autoral determinística da metodologia de risco ([docs/risk-engine.md](docs/risk-engine.md), `methodologyVersion: "1.0.0"`, anti-dupla-contagem via `ST_Union`, evidências recortadas em `EPSG:4326`, transparência `complete`/`partial`/`insufficient` + `inconclusive`) e contrato compartilhado da API (`GET /risk/methodology` e `POST /risk/analyze`).
- [x] **Entrega 2:** Backend determinístico `apps/api/src/risk/` (`GET /risk/methodology` e `POST /risk/analyze` com união espacial anti-dupla-contagem via `ST_Union`, evidências recortadas em `EPSG:4326`, fallback lazy `1e-9` com checagem de perda de partes, envelope retangular incerto no DETER, validação estrita de `geometry` e resiliência a indisponibilidade parcial de WFS) implementado via Codex (`01a2bd7d-f00e-7081-9ab0-31d77e24a429`) e validado com `build`, `lint`, `tsc --noEmit`, 346 testes unitários e 66 e2e.
- [x] **Entrega 3:** Aba **Risco** em `apps/web` com execução sob demanda (AOI salva ou atalho **Risco** na aba Áreas), seleção de camadas, invalidação de resultados ao alterar entradas ou editar AOI, score/severidade/completude, `scoreBreakdown`, cards por camada, paginação acessível, legenda ajustada acima da escala e destaque das interseções recortadas restrito à aba **Risco** no MapLibre.
- [x] **Entrega 4:** Revisão independente do Codex (`01a2bd95-caa0-7a63-a3fb-7e0046bd62ee`, 7 achados corrigidos), verificação no PostGIS real (`492,36 ha` líquidos vs `1.181,67 ha` soma bruta; `Teste 01`: **`98/100`** crítico/parcial com **`39.583,23 ha` / `11,89%`** removendo `201,91 ha` de dupla contagem; `2` camadas: **`78/100`** crítico/completo; SP ad-hoc `inconclusive`; *bowtie* `400`) e validação visual desktop (`1280×800`) e mobile (`390×844`) no navegador (**`0` erros, `0` warnings, `0` issues e `0` respostas HTTP não-2xx**).
- [x] Aprovação humana para commit, push, merge em `main` e tag `v0.5.0`.

## v0.6.0 — Engenharia de dados `[x]`

**Conclusão comprovada:** tag `v0.6.0` em `main`, incluindo migração `003` com backfill automático, pipelines `import:municipalities`, `validate:data` e `verify:sources`, API `/datasets` + modal de Dados/Linhagem/Qualidade em `apps/web`, runbook [docs/data-engineering.md](docs/data-engineering.md), revisão independente do Codex (`01a2bde2-546f-71a0-bce3-f0e9d8ee3816`), 382 testes unitários, 82 e2e e validação ao vivo desktop/mobile — commit `e45682c`.

**Critérios de conclusão e entregas incrementais:**

- [x] **Entrega 1:** Arquitetura de linhagem e controle de edições (`geo.dataset_editions`, `geo.dataset_runs`), desenho dos pipelines idempotentes (`import:municipalities` com `--dry-run`/`--input`/SHA-256, `validate:data`, `verify:sources`), runbook operacional em [docs/data-engineering.md](docs/data-engineering.md) e contrato compartilhado da API (`GET /datasets`, `GET /datasets/runs`, `GET /datasets/quality`).
- [x] **Entrega 2:** Migração `003_create_dataset_lineage.sql` (aplicada com backfill `RO/2025/52`), `DatasetsModule` (`GET /datasets`, `GET /datasets/runs`, `GET /datasets/quality` com rejeição `400` de query params e `FULL OUTER JOIN` + `pg_index` real) e scripts idempotentes (`import:municipalities` com bloqueio de GeoJSON sem contagem conhecida, `source_url` local e preservação de `published_at`, `validate:data`, `verify:sources` com `GetCapabilities` XML + fechamento de anéis) implementados via Codex (`01a2bdd2-68b4-7340-98b5-1395569844bb`) e validados com `build`, `lint`, `tsc --noEmit`, 382 testes unitários e 82 e2e.
- [x] **Entrega 3:** Modal acessível de **Dados, Linhagem e Qualidade** em `apps/web` (botão **Linhagem** no cabeçalho, gestão/restauração de foco, `aria-label` mobile, timestamp `checkedAt`, abort de requisições irmãs em falha, status PostGIS, edições publicadas/verificadas e histórico recente de execuções).
- [x] **Entrega 4:** Migração `003` aplicada no PostgreSQL local, `validate:data` (`healthy 4/4`), `verify:sources` (`passed: true`, `3/3` fontes WFS oficiais `verified` sem vazamento PII), revisão independente do Codex (`01a2bde2-546f-71a0-bce3-f0e9d8ee3816`, achados corrigidos) e validação visual desktop (`1280×800`) e mobile (`390×844`) no navegador (**`0` erros, `0` warnings, `0` issues e `0` respostas HTTP não-2xx**).
- [x] Aprovação humana para commit, push, merge em `main` e tag `v0.6.0`.

## v0.7.0 — Relatórios e histórico `[x]`

**Conclusão comprovada:** tag `v0.7.0` em `main`, incluindo migração `004` (`geo.risk_analyses`), módulo `ReportsModule` (`/risk/analyses`, comparação temporal e exportação `JSON`/`CSV`/`Markdown`), histórico/comparação/dossiê imprimível em `apps/web`, especificação [docs/risk-reports.md](docs/risk-reports.md), revisão independente do Codex (`01a2be4b-c93d-77f3-b8fd-ecba042345ae`), 415 testes unitários, 118 e2e, `validate:data` `healthy 4/4` e validação ao vivo PostGIS/WFS/navegador — commit `b631c53`.

**Critérios de conclusão e entregas incrementais:**

- [x] **Entrega 1:** Arquitetura de persistência (`geo.risk_analyses` em `EPSG:4674` com índice GiST, `geometry_hash` e vínculo `ON DELETE SET NULL`), vínculo com linhagem `geo.dataset_editions`, semântica de comparação temporal, decisão de exportação (`JSON`/`CSV`/`Markdown` + impressão nativa `PDF`) documentada em [docs/risk-reports.md](docs/risk-reports.md) e contrato compartilhado da API (`/risk/analyses`).
- [x] **Entrega 2:** Migração `004_create_risk_analyses.sql`, `RiskService.analyzeWithSnapshot` (preservando `POST /risk/analyze` stateless) e `ReportsModule` (`POST/GET/DELETE /risk/analyses`, `GET /risk/analyses/compare`, `GET /risk/analyses/:id/report`) implementados via Codex (`01a2be41-6a7b-7e11-a2bd-3209df820dca`), com contrato de `reports.compare.ts` alinhado e validados com `build`, `lint`, `tsc --noEmit`, 414 testes unitários e 117 e2e em `apps/api`.
- [x] **Entrega 3:** Alternador **Análise | Histórico** na aba **Risco** (`apps/web`), persistência automática de snapshots, filtros por área/severidade, paginação, reabertura fiel no mapa MapLibre, modal de comparação temporal (`A ↔ B`), exclusão com confirmação inline e dossiê de relatório com **Imprimir / Salvar PDF** (`@media print`) — `build` e `oxlint` (26 arquivos, `0` erros e `0` avisos).
- [x] **Entrega 4:** Migração `004` aplicada no PostgreSQL local, `validate:data` (`healthy 4/4`), revisão independente do Codex (`01a2be4b-c93d-77f3-b8fd-ecba042345ae`, achados relevantes corrigidos), 415 testes unitários, 118 e2e, testes reais contra PostGIS/WFS (snapshots `78` completa e `98` parcial, comparação com `deterDelta: null` sem falsas reduções, relatórios `JSON`/`CSV` BOM/`MD` e rejeições `400`) e validação visual desktop (`1280×800`) e mobile (`390×844`) no navegador (`0` erros de console, `0` avisos, `0` HTTP não-2xx; ajustes finais de `id`/`name`, rótulos PT-BR e unidade de comparação aplicados).
- [x] Aprovação humana para commit, push, merge em `main` e tag `v0.7.0`.

## v0.8.0 — Inteligência artificial `[ ]`

**Critérios de conclusão:**

- [ ] Camada assistiva de IA estritamente ancorada nos resultados determinísticos do motor de risco e metadados oficiais.
- [ ] Síntese executiva, explicação de achados e consultas guiadas com salvaguardas contra alucinação e citação das evidências utilizadas.
- [ ] Tratamento seguro de falhas, timeouts e limites de uso da integração de IA.
- [ ] Testes de validação de saída estruturada e casos sem evidência suficiente.

## v0.9.0 — Qualidade, desempenho e segurança `[ ]`

**Critérios de conclusão:**

- [ ] Hardening de segurança (CORS, rate limiting, validação de payloads/uploads, tratamento de erros e revisão de dependências).
- [ ] Suíte de integração contra PostGIS real e testes E2E dos fluxos críticos do frontend.
- [ ] Medição e otimização de consultas espaciais, índices e tamanho de payloads GeoJSON.
- [ ] Observabilidade mínima e documentação operacional para execução e diagnóstico.

## v1.0.0 — Portfólio consolidado `[ ]`

**Critérios de conclusão:**

- [ ] Fluxo ponta a ponta estável (malha municipal → imóvel/AOI → camadas → análise de risco → histórico/relatório → síntese de IA).
- [ ] Ambiente reproduzível e instruções claras de execução/deploy.
- [ ] Documentação final de arquitetura, decisões técnicas, limitações e roteiro de demonstração.
- [ ] Validação completa (build, lint, testes e inspeção visual) e aprovação humana para release `v1.0.0`.
