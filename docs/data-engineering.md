# Engenharia de Dados, Linhagem e Operação Local — `v0.6.0`

Documentação técnica e guia operacional dos pipelines idempotentes, controle de versões/edições, metadados de linhagem e validação de qualidade do AgroRisk AI, alinhada às diretrizes permanentes de [AGENTS.md](../AGENTS.md) e à governança de fontes de [socioenvironmental-sources.md](socioenvironmental-sources.md).

## 1. Arquitetura híbrida de dados

- **Bases territoriais de referência (`postgis_reference`):** conjuntos estáveis e compactos (ex.: malha municipal IBGE por UF/edição) são ingeridos de forma seletiva, idempotente e reproduzível no PostgreSQL/PostGIS (`EPSG:4674`, índice GiST).
- **Bases socioambientais oficiais (`wfs_on_demand`):** mantidas sob demanda via **OGC WFS 2.0.0** (`icmbio_ucs_federais`, `icmbio_embargos`, `inpe_deter_amz`), evitando importações nacionais massivas. O pipeline de engenharia de dados verifica disponibilidade, `GetCapabilities`, ordem de eixos, higienização LGPD e amostra real, registrando metadados de linhagem.
- **Zero dependências externas adicionais:** execução local com Node.js `24.x`, `pg`, `node-pg-migrate` e container GDAL isolado (`--network=none`) para leitura/conversão de shapefiles IBGE.

## 2. Modelo de linhagem e controle de edições (Migração `003`)

### 2.1 `geo.dataset_editions`

Registro canônico e idempotente (`UNIQUE (dataset_key, scope_key, edition)`):

- `id` (`uuid`, PK)
- `dataset_key` (`text`, ex.: `ibge_municipalities`, `icmbio_ucs_federais`, `icmbio_embargos`, `inpe_deter_amz`)
- `scope_key` (`text`, ex.: `RO`, `BR`, `AMZ_LEGAL`)
- `edition` (`text`, ex.: `2025`, `2026-12`)
- `access_mode` (`'postgis_reference' | 'wfs_on_demand'`)
- `source_name`, `source_url`, `license`
- `source_checksum` (`char(64)` SHA-256 hex opcional para arquivos locais/baixados)
- `srid` (`integer`, padrão `4674`)
- `validated_feature_count` (`integer`, `>= 0`)
- `status` (`'published' | 'verified' | 'failed'`)
- `validation_summary` (`jsonb`)
- `collected_at`, `published_at`, `updated_at` (`timestamptz`)

### 2.2 `geo.dataset_runs`

Histórico auditável de execuções de pipelines (incluindo simulações `--dry-run` e falhas):

- `id` (`uuid`, PK), `edition_id` (`uuid`, FK opcional para `geo.dataset_editions`)
- `dataset_key`, `scope_key`, `edition`, `pipeline_name`
- `dry_run` (`boolean`), `status` (`'succeeded' | 'failed'`)
- `rows_changed`, `validated_feature_count` (`integer`)
- `source_checksum`, `validation_summary` (`jsonb`), `error_message`
- `started_at`, `finished_at` (`timestamptz`)

### 2.3 Backfill automático na migração `003`

A migração `003_create_dataset_lineage.sql` registra automaticamente de forma idempotente as UFs e edições já presentes em `geo.municipalities` (por exemplo, `RO / 2025 / 52 municípios`) com `status = 'published'`, garantindo consistência imediata de linhagem em bases existentes.

## 3. Pipelines idempotentes e gates de qualidade

### 3.1 Ingestão municipal IBGE (`import:municipalities`)

```bash
# Simulação completa sem alterar geo.municipalities nem publicar edição
npm run import:municipalities -w apps/api -- --state=RO --year=2025 --dry-run

# Publicação idempotente oficial (cria/atualiza edição e registra run)
npm run import:municipalities -w apps/api -- --state=RO --year=2025

# Modo offline/reproduzível a partir de arquivo local (.zip ou .geojson)
npm run import:municipalities -w apps/api -- --state=RO --year=2025 --input=/caminho/RO_Municipios_2025.zip
```

**Gates obrigatórios antes do `COMMIT`:**
1. Presença de `CD_MUN`, `NM_MUN`, `SIGLA_UF` e CRS válido.
2. Contagem esperada (quando conhecida, ex.: `RO:2025 = 52`), unicidade e padrão IBGE da UF.
3. Cálculo de checksum **SHA-256** do artefato de entrada.
4. No PostGIS (dentro de transação `BEGIN`): `ST_IsValid`, `NOT ST_IsEmpty`, `ST_SRID = 4674`, `ST_GeometryType = 'ST_MultiPolygon'`, área geodésica > `0` e presença do índice GiST.
5. Em qualquer falha: `ROLLBACK` integral e registro `status = 'failed'` em `geo.dataset_runs`.
6. Em `--dry-run`: validação completa com `ROLLBACK` dos dados territoriais e registro `dry_run = true` em `geo.dataset_runs` (sem publicar/alterar `geo.dataset_editions`).

### 3.2 Validação de qualidade e integridade (`validate:data`)

```bash
npm run validate:data -w apps/api
```

Executa em `BEGIN READ ONLY` as verificações determinísticas de integridade:
1. `municipalities_geometry_integrity`: validade, não-vazio, SRID `4674`, `MultiPolygon`, área > `0`, sem duplicatas `(ibge_code, source_year)`.
2. `areas_geometry_integrity`: validade, não-vazio, SRID `4674`, `MultiPolygon`, área > `0`.
3. `spatial_indexes_present`: confirma existência dos índices GiST (`municipalities_geom_gist` e `areas_of_interest_geom_gist`).
4. `lineage_count_consistency`: confirma que cada `(state_abbr, source_year)` em `geo.municipalities` possui edição `'published'` em `geo.dataset_editions` com `validated_feature_count` idêntico à contagem real.

Emite JSON estruturado no `stdout` e retorna exit code `0` (`healthy`) ou `1` (`degraded`).

### 3.3 Verificação de fontes WFS oficiais (`verify:sources`)

```bash
# Verificar todas as fontes WFS e atualizar linhagem
npm run verify:sources -w apps/api

# Apenas simulação sem gravar no banco
npm run verify:sources -w apps/api -- --dry-run

# Verificar apenas uma camada específica
npm run verify:sources -w apps/api -- --layer=icmbio_ucs_federais
```

Valida TLS padrão, `GetCapabilities` (XML `application/xml` / `text/xml` anunciando a camada e `application/json`), consulta `GetFeature` (`count=1`, `outputFormat=application/json`, `bbox=...,EPSG:4326`), retorno GeoJSON válido com ordem `[lng, lat]` e sinalização de campos PII (`cpf_cnpj`, `autuado`) em `icmbio_embargos` sem expor seus valores, registrando `verified` ou `failed` em `geo.dataset_editions` e `geo.dataset_runs`.

## 4. Fluxo operacional local recomendado

1. **Subir banco e aplicar migrações:**
   ```bash
   docker compose up -d db
   npm run migration:up -w apps/api
   ```
2. **Validar nova carga municipal em modo seguro antes de publicar:**
   ```bash
   npm run import:municipalities -w apps/api -- --state=RO --year=2025 --dry-run
   npm run import:municipalities -w apps/api -- --state=RO --year=2025
   ```
3. **Executar auditoria de qualidade local:**
   ```bash
   npm run validate:data -w apps/api
   ```
4. **Verificar disponibilidade das fontes WFS sob demanda:**
   ```bash
   npm run verify:sources -w apps/api
   ```
5. **Consultar metadados e qualidade via API:**
   - `GET /datasets` — catálogo de edições e linhagem
   - `GET /datasets/runs` — histórico de execuções
   - `GET /datasets/quality` — status determinístico de integridade do banco
