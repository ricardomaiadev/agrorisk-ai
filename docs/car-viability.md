# Viabilidade Técnica e Legal — Dados Públicos do CAR (SICAR)

Registro de referência da avaliação realizada na **Entrega 1 da `v0.3.0`** (2026-12-23), alinhada às diretrizes permanentes de [AGENTS.md](../AGENTS.md).

## 1. Portais oficiais e formatos

- **Consulta e mapas individuais:** `https://consulta.car.gov.br` (substituiu o antigo `consultapublica.car.gov.br`).
- **Download seletivo (UF/município/tema):** `https://consulta.car.gov.br/geoservices`.
- **Formatos predominantes:** GeoPackage (`.gpkg`), CSV e KML (Shapefile `.shp` deixou de ser o padrão direto em downloads em massa).
- **Serviços OGC:** o ecossistema SICAR utiliza infraestrutura GeoServer, porém a disponibilidade/estabilidade para consumo nacional direto varia; conectores remotos sob demanda ficam previstos a partir da `v0.4.0`.

## 2. Condições de uso, privacidade e natureza jurídica

- **Dados públicos abertos:** perímetros gerais e macro-feições declaradas possuem caráter público nos termos da **Lei de Acesso à Informação (Lei nº 12.527/2011)**.
- **Privacidade:** dados pessoais sensíveis de proprietários/posseiros são protegidos pela **LGPD (Lei nº 13.709/2018)** e não constam nas bases públicas abertas.
- **Caráter declaratório:** os registros públicos do CAR **não substituem** análise técnica oficial de órgãos ambientais nem certidões cartoriais.

## 3. Restrições técnicas identificadas

- Não há busca pública por CPF, CNPJ ou nome de pessoa física/jurídica.
- O portal impõe mecanismos anti-bot (**CAPTCHA**), inviabilizando raspagem automatizada direta.
- A base nacional completa é volumosa e exige armazenamento/manutenção desproporcional para o escopo atual.

## 4. Política adotada pelo AgroRisk AI na `v0.3.0`

1. **Sem importação nacional massiva** e **sem scraping/contorno de CAPTCHA**.
2. **Separação estrita de procedência:**
   - `drawn`: áreas de interesse desenhadas manualmente no mapa (nunca classificadas como CAR oficial).
   - `imported`: áreas de interesse importadas via GeoJSON genérico (por padrão, nunca auto-promovidas a CAR oficial).
   - `car_official`: reservado a perímetros públicos identificados com **código CAR canônico** (`UF-0000000-...` em maiúsculas) e **fonte oficial rastreável** (`sourceName`, ex.: `SICAR / consulta.car.gov.br`).
3. **Unicidade canônica:** `carCode` é aceito apenas para registros `car_official`, evitando que uma AOI genérica bloqueie o cadastro de um imóvel oficial.
4. **Transparência de cobertura:** toda área fora ou parcialmente fora da malha municipal importada exibe alerta explícito indicando que ausência de dados não implica ausência de ocorrências.
