# AgroRisk AI — Regras Globais do Repositório

Este arquivo define apenas invariantes válidos para todo o monorepo.

- Instruções específicas do backend ficam em `apps/api/AGENTS.md` (não duplicadas aqui).
- O escopo, critérios de conclusão e progresso oficial estão em `ROADMAP.md`.
- O fluxo reutilizável de orquestração multiagente está em `.agents/skills/orchestrate/SKILL.md`.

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
