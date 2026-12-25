# Fontes Socioambientais Oficiais — v0.4.0

Registro técnico da sondagem ao vivo (somente leitura) realizada em `2026-12-25` para seleção das camadas socioambientais da **`v0.4.0`** do AgroRisk AI, em conformidade com a diretriz permanente de **arquitetura híbrida de dados geoespaciais** descrita em [AGENTS.md](../AGENTS.md).

## 1. Arquitetura híbrida adotada

- **Consultas sob demanda (sem importação massiva):** as camadas são consultadas diretamente nos geosserviços públicos oficiais via **OGC WFS 2.0.0** (`outputFormat=application/json`, `srsName=EPSG:4326`), com filtro obrigatório por `bbox` ou área de interesse (`areaId`).
- **Armadilha de ordem de eixos OGC comprovada ao vivo:** ao enviar `bbox` com `urn:ogc:def:crs:EPSG::4326`, o GeoServer interpreta a ordem `lat,lng` e retorna `0` feições para coordenadas `[lng, lat]`. O uso explícito de `bbox=minLng,minLat,maxLng,maxLat,EPSG:4326` preservou a ordem `[lng, lat]` e retornou as feições corretamente nos três serviços selecionados.
- **Papel do PostgreSQL/PostGIS:** sem nova migração e sem carga integral de bases nacionais/bioma na `v0.4.0`. O PostGIS (`EPSG:4674` → GeoJSON RFC 7946 `EPSG:4326`, `ST_ForcePolygonCCW`) é utilizado exclusivamente para validação geométrica (`ST_MakeValid`), normalização em `MultiPolygon`, cálculo geodésico de área (`::geography`) e interseção topológica exata (`ST_Intersects` / `ST_Intersection`) quando o filtro envolve `areaId`.
- **Respeito aos limites dos serviços oficiais:** limites máximos de extensão (`maxQuerySpanDeg`) e contagem (`defaultLimit` / `maxLimit`) por camada, timeout dedicado por fonte e cache em memória de TTL curto e tamanho limitado.
- **Transparência de cobertura e disponibilidade:** o sistema distingue explicitamente:
  - `available` com `0` feições: consulta oficial concluída com sucesso e nenhuma ocorrência no recorte.
  - `outside_coverage`: recorte fora do `WGS84BoundingBox` oficial da camada.
  - `bbox_too_large`: extensão da consulta acima do limite seguro sob demanda.
  - `unavailable` (`HTTP 503`): falha de rede, timeout ou erro da fonte oficial — **nunca** interpretado como ausência de ocorrências.

## 2. Fontes selecionadas e validadas ao vivo (`v0.4.0`)

Recorte usado na sondagem de validação (Rondônia): `bbox=-64.5,-11.5,-62.0,-9.5,EPSG:4326` com `count=1`.

### 2.1 `icmbio_ucs_federais` — Unidades de Conservação Federais (ICMBio / INDE)

- **Endpoint WFS:** `https://geoservicos.inde.gov.br/geoserver/ICMBio/ows`
- **Protocolo / Camada:** `OGC WFS 2.0.0` / `ICMBio:limiteucsfederais_a`
- **Título oficial:** *Limites das Unidades de Conservação Federais - ICMBio (Dez/2026)*
- **CRS nativo / saída:** `EPSG:4674` (SIRGAS 2000) / GeoJSON `EPSG:4326` (`MultiPolygon`, `[lng, lat]`)
- **`WGS84BoundingBox` oficial:** `[-73.991211, -34.011604, -25.290947, 5.271911]` (Nacional — UCs Federais)
- **Resultado da sondagem:** HTTP `200`, `0.67s`, `74.7 KB`, `6` feições no recorte (`numberMatched: 6`), amostra retornada: `PARQUE NACIONAL SERRA DA CUTIA` (`limiteucsfederais_a.24`).
- **Propriedades curadas:** `cd_cnuc`, `nome_uc`, `categoria`, `grupo`, `esfera`, `uf`, `municipio`, `ha_total`, `cria_ano`, `org_gestor`.
- **Licença / Atribuição:** Dados Abertos Federais — ICMBio / INDE.
- **Limites operacionais:** `maxQuerySpanDeg: 8`, `defaultLimit: 100`, `maxLimit: 250` (ajustado de `16°` para `8°` após validação ao vivo: um recorte de `~12°` na Amazônia retornou `35` polígonos densos / `7,7 MB`).

### 2.2 `icmbio_embargos` — Áreas Embargadas (ICMBio / INDE)

- **Endpoint WFS:** `https://geoservicos.inde.gov.br/geoserver/ICMBio/ows`
- **Protocolo / Camada:** `OGC WFS 2.0.0` / `ICMBio:embargos_icmbio`
- **Título oficial:** *Areas embargadas - ICMBio*
- **CRS nativo / saída:** `EPSG:4674` / GeoJSON `EPSG:4326` (`MultiPolygon`, `[lng, lat]`)
- **`WGS84BoundingBox` oficial:** `[-73.592972, -32.691593, -32.399632, 4.027117]` (Nacional — escopo de atuação do ICMBio; **não** substitui embargos de outros órgãos, como IBAMA ou órgãos estaduais).
- **Resultado da sondagem:** HTTP `200`, `0.43s`, `4.9 KB`, `265` feições no recorte (`numberMatched: 265`), amostra retornada: `embargos_icmbio.785` (`PARNA de Pacaás Novos`, `Campo Novo de Rondônia / RO`).
- **Higienização / Privacidade (LGPD):** expor apenas atributos ambientais e processuais (`numero_emb`, `numero_ai`, `tipo_infra`, `nome_uc`, `cnuc`, `municipio`, `uf`, `data`, `ano`, `julgamento`, `area`, `processo`), omitindo explicitamente `cpf_cnpj` e `autuado`.
- **Licença / Atribuição:** Dados Abertos Federais — ICMBio / INDE.
- **Limites operacionais:** `maxQuerySpanDeg: 6`, `defaultLimit: 150`, `maxLimit: 300`.

### 2.3 `inpe_deter_amz` — Alertas de Desmatamento DETER — Amazônia Legal (INPE / TerraBrasilis)

- **Endpoint WFS:** `https://terrabrasilis.dpi.inpe.br/geoserver/ows`
- **Protocolo / Camada:** `OGC WFS 2.0.0` / `deter-amz:deter_amz`
- **Título oficial:** *DETER Daily - Anonymous*
- **Abstract oficial:** *For anonymous users. Filtered by `areatotalkm >= 0.0625`* (alertas a partir de `6,25 ha`).
- **CRS nativo / saída:** `EPSG:4674` / GeoJSON `EPSG:4326` (`MultiPolygon`, `[lng, lat]`)
- **`WGS84BoundingBox` oficial:** `[-73.666239, -18.036441, -44.000391, 5.011899]` (Amazônia Legal — consultas fora desse limite retornam explicitamente `outside_coverage`).
- **Resultado da sondagem:** HTTP `200`, `12.36s`, `2.4 KB`, `11.997` feições no recorte amplo (`numberMatched: 11997`), amostra retornada: `deter_amz.53085_hist` (`DESMATAMENTO_CR`, `Nova Mamore / RO`, `2020-05-29`).
- **Propriedades curadas:** `gid`, `classname`, `view_date`, `publish_month`, `sensor`, `satellite`, `municipality`, `mun_geocod`, `uf`, `uc`, `areamunkm`, `areauckm`.
- **Licença / Atribuição:** Dados Abertos INPE / TerraBrasilis (`CC BY-SA 4.0`).
- **Limites operacionais:** `maxQuerySpanDeg: 3`, `defaultLimit: 100`, `maxLimit: 200`, timeout dedicado de `18s` para acomodar latência em recortes densos.

## 3. Fontes sondadas e postergadas

| Fonte | Endpoint sondado | Resultado em `2026-12-25` | Decisão |
|---|---|---|---|
| FUNAI — Terras Indígenas | `https://geoserver.funai.gov.br/geoserver/ows` | Falha TLS padrão (`curl: (60) unable to get local issuer certificate`; cadeia CA intermediária ausente no servidor). | Postergada por segurança (TLS não será desabilitado); reavaliar com bundle CA oficial ou espelho INDE. |
| IBAMA — Áreas Embargadas | `https://geoservicos.ibama.gov.br/arcgis/rest/services?f=pjson` | DNS inexistente (`NXDOMAIN`, `curl: (6)`). | Postergada; avaliar alternativas oficiais (`siscom.ibama.gov.br` / PAMGIA) em etapa futura. |
| MMA — CNUC (UCs todas esferas) | `https://geoservicos.inde.gov.br/geoserver/MMA/ows` | HTTP `200` (`3.45s`), porém publica camadas versionadas por data (`MMA:cnuc_26_07_31`, `MMA:cnuc_2026_03_atualizado`, etc.). | Candidata para `v0.6.0` (controle de edições e linhagem) para expandir UCs estaduais e municipais. |
| INPE — DETER Cerrado | `https://terrabrasilis.dpi.inpe.br/geoserver/ows` (`deter-cerrado-nb:deter_cerrado`) | Presente no `GetCapabilities` (`EPSG:4674`). | Candidata para expansão multibioma futura sem alteração estrutural do módulo. |
