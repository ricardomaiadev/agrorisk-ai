# AgroRisk AI — Roadmap

## Objetivo

O **AgroRisk AI** é uma plataforma de inteligência geoespacial e análise de risco agrícola e socioambiental. Partindo da malha municipal oficial de Rondônia (`EPSG:4674` no PostGIS, exposta em `EPSG:4326`), o projeto evolui de forma incremental para gestão de imóveis rurais, sobreposição de camadas socioambientais, motor determinístico e explicável de risco, engenharia de dados, relatórios históricos e camada assistiva de inteligência artificial.

## Legenda e regra de atualização

- `[x]` Concluído e comprovado por build, lint, testes ou verificação objetiva aplicável.
- `[~]` Implementado e validado parcialmente, pendente de verificação externa ou aprovação humana.
- `[ ]` Pendente (não iniciado).

**Regra:** atualizar este arquivo somente com evidências comprovadas. Não marcar `[x]` itens não verificados, pendentes de navegador/banco ou aguardando aprovação humana.

## Visão geral

| Versão | Título | Status | Referência |
|---|---|---|---|
| `v0.1.0` | Fundação tecnológica | `[x]` Concluída | Tag `v0.1.0` (`44b1f75`) |
| `v0.2.0` | Inteligência geoespacial | `[~]` Em finalização | Branch `dev` (`e608108`, `8d3b895`, `fd448a4`) |
| `v0.3.0` | Imóveis rurais e áreas de interesse | `[ ]` Pendente | Não iniciada |
| `v0.4.0` | Camadas socioambientais | `[ ]` Pendente | Não iniciada |
| `v0.5.0` | Motor de análise de riscos | `[ ]` Pendente | Não iniciada |
| `v0.6.0` | Engenharia de dados | `[ ]` Pendente | Não iniciada |
| `v0.7.0` | Relatórios e histórico | `[ ]` Pendente | Não iniciada |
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

## v0.2.0 — Inteligência geoespacial `[~]`

**Estado real:** todas as funcionalidades da `v0.2.0` (migração, importação oficial, API GeoJSON, visualização interativa no MapLibre, correções da revisão independente do Codex, build, lint, 95 testes unitários, 22 e2e e verificação SQL/GiST no PostGIS real) estão commitadas na branch `dev` (`e608108`, `8d3b895`, `fd448a4`). Restam pendentes apenas a validação visual interativa no navegador e a aprovação humana para push, merge em `main` e criação da tag `v0.2.0`.

- [x] Migração `geo.municipalities` (`MultiPolygon`, `EPSG:4674`, índice GiST) — commit `e608108`.
- [x] Importação oficial da malha municipal IBGE 2025 de Rondônia (52 municípios validados) — commit `8d3b895`.
- [x] API GeoJSON RFC 7946 em `EPSG:4326` (`GET /municipalities` com filtros `state`, `year`, `q`, `bbox`, `lng`/`lat`, `simplify` e `GET /municipalities/:ibgeCode`) com 95 testes unitários, 22 e2e, revisão independente aplicada e validação SQL/GiST no PostGIS real — commit `fd448a4`.
- [x] Visualização interativa no MapLibre (`apps/web`): camada municipal, busca por nome/IBGE, painel de detalhes, filtro espacial por área visível (`bbox`) e consulta ponto-no-polígono (`ST_Covers`), com build e lint limpos — commit `fd448a4`.
- [x] Commit das funcionalidades da `v0.2.0` na branch `dev` com aprovação humana (`fd448a4`).
- [ ] Validação visual interativa no navegador (bloqueada no ambiente por ausência de `/home/ricardo/.config/google-chrome/DevToolsActivePort`; pendente habilitar Chrome remote debugging ou conferência visual manual).
- [ ] Aprovação humana para push, merge em `main` e criação da tag `v0.2.0`.

## v0.3.0 — Imóveis rurais e áreas de interesse `[ ]`

**Critérios de conclusão:**

- [ ] Modelo e migração PostGIS (`EPSG:4674`, índice GiST) para imóveis rurais e áreas de interesse (AOIs).
- [ ] Endpoints CRUD e espaciais com validação geométrica, cálculo de área geodésica e associação automática aos municípios de interseção.
- [ ] Fluxo no MapLibre para cadastro (desenho e/ou upload GeoJSON), listagem, seleção e edição/remoção de imóveis/AOIs.
- [ ] Testes unitários, HTTP e2e e verificação das consultas espaciais no PostGIS real.

## v0.4.0 — Camadas socioambientais `[ ]`

**Critérios de conclusão:**

- [ ] Modelagem e ingestão de camadas socioambientais oficiais (ex.: áreas protegidas, terras indígenas, embargos/alertas conforme fonte selecionada).
- [ ] Endpoints espaciais de consulta e sobreposição em `EPSG:4326` com filtros por bounding box/área de interesse.
- [ ] Controle de visibilidade, estilo temático e legendas das camadas no MapLibre.
- [ ] Testes automatizados e validação de integridade geométrica das camadas carregadas.

## v0.5.0 — Motor de análise de riscos `[ ]`

**Critérios de conclusão:**

- [ ] Cruzamento espacial determinístico entre imóvel/AOI e camadas socioambientais ativas.
- [ ] Cálculo auditável de área/percentual de sobreposição, classificação de severidade e score explicável com evidências geográficas.
- [ ] API e visualização dos resultados no painel e no mapa destacando as interseções.
- [ ] Cobertura de testes para casos limítrofes (sem sobreposição, parcial, total, múltiplas camadas).

## v0.6.0 — Engenharia de dados `[ ]`

**Critérios de conclusão:**

- [ ] Pipelines idempotentes e reproduzíveis de ingestão e atualização das bases geográficas.
- [ ] Controle de versões/edições das fontes e metadados de linhagem (origem, data de coleta, SRID, contagem validada).
- [ ] Rotinas automatizadas de validação de qualidade e integridade antes de publicar novas cargas.
- [ ] Documentação objetiva para execução local e atualização das cargas.

## v0.7.0 — Relatórios e histórico `[ ]`

**Critérios de conclusão:**

- [ ] Persistência de execuções/snapshots de análise de risco vinculados ao imóvel/AOI e à edição dos dados.
- [ ] Consulta de histórico temporal e comparação entre análises.
- [ ] Exportação de relatório estruturado (ex.: JSON/PDF/CSV conforme decisão arquitetural) com evidências e metadados das fontes.
- [ ] Testes cobrindo persistência, consulta histórica e geração do relatório.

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
