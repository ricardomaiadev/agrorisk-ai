# Motor Determinístico de Análise de Riscos — `v0.5.0`

Especificação técnica autoral, determinística, reproduzível e auditável do motor de análise de riscos socioambientais do AgroRisk AI (`methodologyVersion: "1.0.0"`), alinhada às diretrizes permanentes de [AGENTS.md](../AGENTS.md) e às fontes oficiais validadas em [socioenvironmental-sources.md](socioenvironmental-sources.md).

## 1. Princípios e arquitetura

- **Determinismo e explicabilidade:** toda classificação de severidade e pontuação (`0..100`) deriva exclusivamente de regras explícitas, parâmetros versionados e interseções geométricas verificáveis no PostGIS — sem caixa-preta e sem cópia de metodologias confidenciais de terceiros.
- **Arquitetura híbrida preservada:** o motor reutiliza sob demanda as 3 camadas oficiais da `v0.4.0` (`icmbio_ucs_federais`, `icmbio_embargos`, `inpe_deter_amz`) via `LayersWfsClient`, aproveitando cache em memória (`TTL 5 min` por `bbox` exato) e higienização LGPD (`cpf_cnpj` e `autuado` nunca são expostos). **Sem importações massivas, sem novas dependências e sem nova migração de banco.**
- **Processamento espacial e anti-dupla-contagem (`EPSG:4674` → `EPSG:4326`):**
  - Interseções calculadas no PostGIS em `EPSG:4674` com área geodésica (`::geography`).
  - A área líquida sobreposta **por camada** é calculada via `ST_Union(clipped_geom)` (evitando dupla contagem quando dois polígonos da mesma camada se sobrepõem sobre o imóvel).
  - A área líquida **total afetada entre todas as camadas** também é calculada via `ST_Union` das interseções de todas as camadas (garantindo `0% <= totalAffectedPct <= 100%`).
- **Evidências geográficas verificáveis:** cada feição intersectada produz uma evidência contendo o **polígono recortado exato da interseção** (`MultiPolygon` CCW RFC 7946 em `EPSG:4326`), `bbox`, área geodésica sobreposta (`ha`) e percentual sobre a AOI (`%`).

## 2. Completude e transparência (`completeness`)

Cada análise reporta explicitamente a completude das evidências avaliadas:

| Valor | Critério objetivo |
|---|---|
| `complete` | Todas as camadas solicitadas foram avaliadas com `status: 'evaluated'`, `coverageStatus: 'full'`, `truncated: false` e `invalidGeometriesSkipped === 0`. |
| `partial` | Pelo menos uma camada foi avaliada, mas ao menos uma ficou `unavailable`, `outside_coverage`, `bbox_too_large`, `coverageStatus: 'partial'`, `truncated: true` ou com `invalidGeometriesSkipped > 0`. |
| `insufficient` | Nenhuma camada solicitada pôde ser avaliada com sucesso (todas indisponíveis, fora da cobertura ou acima de `maxQuerySpanDeg`). |

**Regra de transparência (nunca mascarar lacunas como ausência de risco):**

- `score: 0` e `severity: 'none'` ocorrem **somente** quando `completeness === 'complete'` e zero sobreposições são detectadas.
- Se zero sobreposições forem detectadas com `completeness !== 'complete'` (`partial` ou `insufficient`), o resultado é **`score: null`** e **`severity: 'inconclusive'`**.
- Se houver evidência positiva comprovada (`>= 1` interseção real) enquanto outra camada estiver incompleta, o motor calcula `score` (`1..100`) e `severity` sobre as evidências confirmadas, mantém `completeness: 'partial'` e emite `confidenceNote` explicando que o risco real pode ser superior.

## 3. Regras determinísticas de pontuação (`methodologyVersion: "1.0.0"`)

### 3.1 Pontuação e severidade por camada

1. **`icmbio_embargos` — Áreas Embargadas (ICMBio) | máx. `50` pts**
   - Sem sobreposição (`overlapAreaHa === 0`): `0` pts, severidade `'none'`.
   - Com sobreposição (`overlapAreaHa > 0`):
     - Base: `35` pts.
     - Proporcional: `min(15, round(layerOverlapPct * 0.30))` pts.
     - Severidade da camada: `'critical'` se `layerOverlapPct >= 10` ou `layerOverlapAreaHa >= 50`; caso contrário `'high'`.

2. **`icmbio_ucs_federais` — Unidades de Conservação Federais (ICMBio) | máx. `45` pts**
   - Sem sobreposição: `0` pts, severidade `'none'`.
   - Com sobreposição — classifica o grupo oficial (`grupo` / `status`, normalizado sem acento e em minúsculas):
     - **Proteção Integral** (ao menos 1 feição contendo `protecao integral`): base `30` pts + `min(15, round(layerOverlapPct * 0.25))` pts (máx. `45`); severidade `'critical'` se `layerOverlapPct >= 10` ou `layerOverlapAreaHa >= 100`, senão `'high'`.
     - **Uso Sustentável** (ou grupo não informado): base `15` pts + `min(15, round(layerOverlapPct * 0.20))` pts (máx. `30`); severidade `'high'` se `layerOverlapPct >= 25`, `'medium'` se `layerOverlapPct >= 5`, senão `'low'`.

3. **`inpe_deter_amz` — Alertas DETER (Amazônia Legal / INPE) | máx. `35` pts**
   - Sem sobreposição: `0` pts, severidade `'none'`.
   - Com sobreposição:
     - Base: `15` pts.
     - Proporcional: `min(15, round(layerOverlapPct * 0.30))` pts.
     - Bônus de recorrência: `+5` pts se `intersectedFeatureCount >= 3` alertas distintos (teto `35` pts).
     - Severidade da camada: `'high'` se `layerOverlapPct >= 10` ou `intersectedFeatureCount >= 5`; `'medium'` se `layerOverlapPct >= 1` ou `intersectedFeatureCount >= 2`; senão `'low'`.

### 3.2 Bônus de risco composto

- **`multi_layer_overlap`:** `+10` pts quando **`>= 2` camadas distintas** apresentam sobreposição simultânea na AOI.

### 3.3 Agregação final e faixas de severidade

- `score = min(100, soma dos fatores)` (inteiro `0..100`, ou `null` quando `inconclusive`).
- Cada componente somado é registrado explicitamente em `scoreBreakdown` (`code`, `layerId`, `label`, `points`, `rationale`).

| Score | `severity` | Rótulo |
|---|---|---|
| `0` (somente com `complete`) | `none` | Sem restrições detectadas |
| `1..24` | `low` | Baixo |
| `25..49` | `medium` | Moderado |
| `50..74` | `high` | Alto |
| `75..100` | `critical` | Crítico |
| `null` (`partial`/`insufficient` sem evidências) | `inconclusive` | Inconclusivo |

## 4. Fronteira com versões futuras

- **Persistência de execuções/snapshots, comparação histórica e exportação de relatórios** pertencem à `v0.7.0`.
- **Síntese executiva assistiva por IA** ancorada estritamente nos resultados determinísticos deste motor pertence à `v0.8.0`.
