# AgroRisk AI — Relatórios, Histórico e Comparação Temporal (`v0.7.0`)

Este documento define a arquitetura, o modelo de persistência de snapshots, o vínculo de linhagem com edições de dados, a semântica determinística de comparação temporal e a decisão arquitetural para exportação de relatórios na `v0.7.0`.

## 1. Objetivos e limites de escopo

- Persistir snapshots **imutáveis** de execuções do motor determinístico de risco (`v1.0.0`) vinculados ao imóvel/AOI (quando existente) e às edições de dados vigentes.
- Permitir consulta paginada de histórico temporal, reabertura fiel de análises anteriores (incluindo geometrias recortadas em `EPSG:4326` no mapa) e comparação determinística entre dois snapshots (`base → target`).
- Exportar dossiês estruturados em `JSON`, `CSV` e `Markdown` pelo backend, além de impressão/salvamento em `PDF` diretamente no navegador via `@media print`.
- **Fora de escopo nesta versão:** geração server-side de PDF binário com headless browser ou bibliotecas pesadas, autenticação/multi-usuário (previsto na `v0.9.0`), camada de IA assistiva (prevista na `v0.8.0`) e importações massivas de novas bases externas.

## 2. Modelo de dados (`geo.risk_analyses`)

A migração `apps/api/migrations/004_create_risk_analyses.sql` cria a tabela `geo.risk_analyses` em conformidade com os invariantes do repositório (`EPSG:4674` + índice GiST):

| Grupo | Colunas principais | Regra / Invariante |
|---|---|---|
| Identificação e vínculo | `id`, `area_id`, `target_mode` | `area_id REFERENCES geo.areas_of_interest(id) ON DELETE SET NULL`, preservando histórico auditável mesmo se a AOI for excluída posteriormente. `target_mode IN ('area', 'geometry')`. |
| Snapshot do alvo | `target_name`, `target_origin`, `target_car_code`, `target_area_ha`, `target_bbox`, `target_geom`, `geometry_hash` | `target_geom` em `geometry(MultiPolygon, 4674)` válido e não vazio com índice GiST (`risk_analyses_target_geom_gist`). `geometry_hash` é o SHA-256 (64 hex minúsculos) calculado sobre `geom_4674_json` para detectar alterações geométricas entre execuções da mesma AOI. |
| Parâmetros e metodologia | `methodology_version`, `requested_layer_ids` | Registra versão exata (`1.0.0`) e camadas efetivamente solicitadas (`array_length >= 1`). |
| Resumo indexável | `score`, `severity`, `completeness`, `evaluated_layer_count`, `requested_layer_count`, `layers_with_overlaps`, `total_evidence_count`, `total_affected_area_ha`, `total_affected_pct`, `headline`, `confidence_note` | `score` entre `0` e `100` (ou `NULL` quando inconclusivo); `total_affected_pct <= 100.01`. Permite listagem/filtros rápidos sem ler JSONB completo. |
| Snapshots completos | `score_breakdown`, `layers_snapshot`, `evidences_snapshot`, `dataset_editions_snapshot` | `evidences_snapshot` armazena a `FeatureCollection` GeoJSON RFC 7946 em `EPSG:4326` (anéis CCW). `dataset_editions_snapshot` fixa as edições de referência e WFS vigentes no momento da análise. |
| Temporalidade | `analyzed_at`, `created_at` | `analyzed_at` reflete o instante da execução determinística; `created_at` registra a persistência. |

Índices:
- `risk_analyses_target_geom_gist` (`USING gist (target_geom)`)
- `risk_analyses_area_analyzed_idx` (`(area_id, analyzed_at DESC) WHERE area_id IS NOT NULL`)
- `risk_analyses_analyzed_idx` (`(analyzed_at DESC)`)
- `risk_analyses_severity_idx` (`(severity, analyzed_at DESC)`)

### Retrocompatibilidade do motor `v0.5.0`

- `POST /risk/analyze` permanece **stateless** e inalterado.
- `POST /risk/analyses` reutiliza `RiskService.analyzeWithSnapshot(request)`, garantindo cálculo idêntico ao motor `v0.5.0`, e persiste o resultado junto ao snapshot geométrico e de linhagem.

## 3. Vínculo com linhagem de dados (`geo.dataset_editions`)

Ao persistir cada análise, o backend captura em `dataset_editions_snapshot` duas categorias de referência a partir de `geo.dataset_editions`:

1. **Referências PostGIS (`postgis_reference`):** edições `ibge_municipalities` com `status = 'published'` cujos municípios intersectam `target_geom` (via `ST_Intersects` preservando `geom` como operando direto para uso do índice GiST em `geo.municipalities`).
2. **Fontes híbridas sob demanda (`wfs_on_demand`):** a edição mais recente (ordenada por `updated_at DESC, collected_at DESC`) de cada `dataset_key` presente em `requested_layer_ids`.

> [!NOTE]
> Se uma camada WFS ainda não possuir registro em `geo.dataset_editions`, ou se o alvo estiver fora da cobertura municipal importada, o snapshot mantém apenas as edições encontradas sem inventar linhagem. Na comparação temporal, a ausência ou troca de edição é explicitada em `datasetEditionChanges`.

## 4. Semântica da comparação temporal (`GET /risk/analyses/compare`)

A comparação avalia `base` → `target` de forma determinística:

- **Identidade e geometria:** `sameArea` (`area_id` idênticos e não nulos), `geometryChanged` (`base.geometryHash !== target.geometryHash`) e `areaDeltaHa`.
- **Metodologia e escopo:** `methodologyChanged` e `layersChanged` (comparando os conjuntos ordenados de `requestedLayerIds`).
- **Deltas de resumo:** diferença numérica de `score` (somente quando ambos não nulos), `totalAffectedAreaHa`, `totalAffectedPct`, `totalEvidenceCount`, `layersWithOverlaps`, além de `severityChanged` e `completenessChanged`.
- **Deltas por camada:** união ordenada das camadas presentes em `base` ou `target`, informando status, cobertura, pontos, área/percentual de sobreposição, quantidade de evidências e variações.
- **Diff de evidências (`evidenceDiff`):**
  - Chave de identidade: `evidenceId` (`<layerId>:<featureKey>`).
  - Classificação: `added`, `removed`, `changed` (variação absoluta de `overlapAreaHa >= 0.01 ha` ou alteração em `status`/`title`) e `unchangedCount`.
  - Evidências de `added`, `removed` e `changed` são ordenadas deterministicamente por `Math.abs(overlapAreaHaDelta)` decrescente e `evidenceId` crescente.
- **Alertas obrigatórios de transparência (`warnings`):**
  - Execução `target` com `analyzedAt < base.analyzedAt` (ordem cronológica invertida).
  - `base` e `target` referentes a áreas diferentes (`!sameArea`).
  - Mudança de geometria (`geometryChanged`), de metodologia (`methodologyChanged`) ou do conjunto de camadas (`layersChanged`).
  - Qualquer análise com `completeness` igual a `partial` ou `insufficient` (lembrando que ausência de evidência não equivale a ausência comprovada de ocorrências).
  - Mudança nas edições de dados vinculadas (`datasetEditionChanges.length > 0`).

## 5. Decisão arquitetural dos formatos de exportação

Priorizando execução local, zero novas dependências npm, portabilidade e preparação para a `v0.8.0` (IA assistiva baseada em evidências):

| Formato | Entrega | Justificativa e salvaguardas |
|---|---|---|
| `JSON` (`format=json`, padrão) | Backend (`GET /risk/analyses/:id/report?format=json`) | Formato canônico estruturado (`schemaVersion: "1.0.0"`, `generatedAt`, `methodology`, `analysis`) para auditoria, integração programática e consumo futuro pela IA. |
| `CSV` (`format=csv`) | Backend (`GET /risk/analyses/:id/report?format=csv`) | UTF-8 com BOM (`\uFEFF`) para abertura direta em planilhas PT-BR, conforme RFC 4180 e **neutralização de formula injection** (prefixo `'` em células iniciadas por `=`, `+`, `-`, `@`, `\t`, `\r`). Emite 1 linha por evidência e 1 linha resumo por camada sem evidências (preservando `unavailable`, `outside_coverage`, `bbox_too_large` e zero confirmado). |
| `Markdown` (`format=md`) | Backend (`GET /risk/analyses/:id/report?format=md`) | Dossiê técnico legível em português, com escape de `|` e quebras de linha em células de tabela, pronto para revisão humana, versionamento e contexto da `v0.8.0`. |
| `PDF` (impressão nativa) | Frontend (`risk-report-dialog.tsx` + `@media print`) | Evita adicionar Puppeteer/PDFKit/fontes embutidas no servidor. Permite gerar PDF limpo diretamente do dossiê renderizado com metadados, score, completude, limitações e tabela de evidências. |

Todos os downloads do backend incluem `Content-Disposition: attachment; filename="agrorisk-relatorio-<shortId>.<ext>"`, onde `<shortId>` corresponde aos 8 primeiros caracteres hexadecimais do UUID da análise.

## 6. Segurança e invariantes

- SQL sempre parametrizado via `DatabaseService` (`statement_timeout` preservado).
- Validação estrita de entrada (`400` para UUID inválido, parâmetros desconhecidos, `format` inválido, `from > to`, `limit`/`offset` fora de faixa ou caractere NUL `\0`).
- Mensagens genéricas `503` em falhas de banco de dados.
- Evidências e atributos das fontes públicas WFS herdam a sanitização LGPD aplicada nas camadas WFS e no motor de risco (`v0.4.0`/`v0.5.0`), omitindo dados pessoais (ex.: CPF/CNPJ e nomes de titulares). O nome da área informado pelo usuário e eventual código CAR são mantidos para rastreabilidade no workspace local e devem ser revisados antes de compartilhamento externo.
