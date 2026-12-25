# AgroRisk AI — Regras Globais do Repositório

Este arquivo define apenas invariantes válidos para todo o monorepo.

- Instruções específicas do backend ficam em `apps/api/AGENTS.md` (não duplicadas aqui).
- O escopo, critérios de conclusão e progresso oficial estão em `ROADMAP.md`.
- O fluxo reutilizável de orquestração multiagente está em `.agents/skills/orchestrate/SKILL.md`.

## Diretrizes permanentes do projeto

- Projeto autoral de portfólio, aprendizado e consolidação técnica em agronegócio, geoprocessamento, engenharia de software, engenharia de dados e inteligência artificial.
- Independência e conformidade: priorizar código desenvolvido de forma independente, dados públicos autorizados e referências verificáveis; não utilizar códigos, documentos ou metodologias confidenciais de terceiros.
- Open source e execução local: priorizar tecnologias open source, fontes gratuitas e execução local; qualquer dependência paga exige justificativa e aprovação humana prévia.
- Cobertura nacional progressiva: arquitetura sem dependências estruturais de Rondônia (RO permanece apenas como conjunto inicial para desenvolvimento e validação); expandir bases geográficas progressivamente, evitando importações massivas prematuras.
- Determinismo e transparência de cobertura: operações geoespaciais devem ser determinísticas e verificáveis (futuramente a IA utilizará ferramentas do sistema para executar, interpretar e contextualizar análises baseadas em evidências); informar explicitamente quando uma área estiver fora da cobertura territorial dos dados importados, sem interpretar ausência de dados como ausência de ocorrências.
- Evolução controlada: incorporar sensoriamento remoto e inteligência climática progressivamente nas versões futuras, sem ampliar o escopo atual.
- Arquitetura híbrida de dados geoespaciais: priorizar consultas sob demanda a APIs e geosserviços públicos oficiais (WFS, OGC API Features, ArcGIS REST, STAC, WCS e protocolos aplicáveis), evitando o armazenamento integral de grandes bases geográficas.
- Papel do PostgreSQL/PostGIS: utilizar para dados territoriais de referência, áreas de interesse, processamento espacial, resultados, evidências e persistência seletiva.
- Restrição a cargas volumosas: bases como CAR, PRODES, DETER e imagens de satélite não devem ser importadas integralmente sem justificativa técnica e aprovação explícita; quando não houver serviço público adequado, avaliar importações seletivas por região ou período.
- Governança de fontes e cobertura: priorizar serviços gratuitos e autorizados, respeitando licenças, limites de consumo, disponibilidade e rastreabilidade; diferenciar ausência de ocorrências de indisponibilidade ou cobertura insuficiente da fonte.

## Arquitetura e comandos

- Monorepo npm Workspaces (`apps/*`), Node.js `24.x`, TypeScript `6`:
  - `apps/api` (`@agrorisk/api`): NestJS 12, Fastify, ESM, `pg`/PostGIS, Vitest.
  - `apps/web` (`@agrorisk/web`): React 19, Vite 8, Tailwind CSS 4, MapLibre GL 5, shadcn/Base UI.
- Validações na raiz: `npm run build`, `npm run lint`, `npm run test` e `npm run test:e2e -w apps/api`.

## Invariantes geoespaciais e de API

- Persistência em PostGIS no SRID oficial `EPSG:4674` (SIRGAS 2000) com índice GiST sobre `geom`.
- Respostas GeoJSON (RFC 7946) da API sempre em `EPSG:4326`: ordem `[lng, lat]`, anéis em sentido anti-horário (`ST_ForcePolygonCCW`), `bbox` derivado da geometria efetivamente entregue e omitido quando a coleção estiver vazia.
- Filtros espaciais (`bbox`, ponto) devem transformar o operando de consulta de `4326` para `4674`, preservando `geom` como operando direto para uso do índice GiST.
- SQL sempre parametrizado, validação estrita de entrada (`400` para parâmetros inválidos, incluindo caractere NUL `\0`) e mensagens genéricas em falhas de banco (`503`).

## Convenções do frontend (`apps/web`)

- Respeitar `verbatimModuleSyntax` (`import type`), `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters` e `oxlint`.
- Consumir a API via `VITE_API_BASE_URL` (padrão `/api` com proxy configurável por `VITE_API_PROXY_TARGET` / `PORT` em `apps/web/vite.config.ts`) e validar `Content-Type` antes do parse JSON.

## Governança e limites para agentes

- Nunca executar `git commit`, `git push`, criação de tags ou troca de branch sem aprovação humana explícita.
- Não ampliar escopo além da tarefa/versão ativa nem adicionar dependências ou alterar arquivos compartilhados da raiz (`package.json`, `package-lock.json`, `compose.yaml`, `.env*`) sem alinhamento prévio.
- Agentes externos delegados (ex.: Codex CLI) devem editar apenas os caminhos atribuídos e **nunca** invocar `codex` recursivamente nem disparar subagentes aninhados.
