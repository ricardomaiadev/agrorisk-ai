---
name: orchestrate
description: >-
  Orquestra o desenvolvimento contínuo do AgroRisk AI orientado a agentes,
  identificando tarefas pendentes no ROADMAP.md, planejando com base no código,
  delegando trabalho isolado ao Codex CLI, paralelizando frentes independentes,
  coordenando revisões independentes, validações e atualização do roadmap com
  aprovação humana. Use quando o usuário pedir para continuar o projeto, avançar
  o roadmap, executar a próxima etapa, finalizar a versão atual, iniciar a
  próxima versão ou orquestrar o desenvolvimento (inclusive em pedidos curtos
  como "continue o projeto", "próxima etapa" ou "/orchestrate").
---

# Orchestrate — Fluxo Orientado a Agentes do AgroRisk AI

Permite dar continuidade ao projeto com instruções curtas, sem repetir o fluxo operacional. Regras globais e invariantes técnicos estão em `AGENTS.md` (raiz) e `apps/api/AGENTS.md`; não os duplique nos prompts além do recorte necessário.

## Princípio de proporcionalidade

- Avalie o tamanho e o risco da entrega antes de delegar:
  - **Pequena/pontual** (1–2 arquivos, ajuste isolado): execute diretamente sem acionar Codex.
  - **Média/grande** (nova feature, endpoint, SQL espacial, integração front+back): orquestre com Codex CLI e paralelize frentes independentes.
- Carregue apenas os arquivos estritamente necessários ao contexto. Mantenha prompts ao Codex curtos, diretos e autossuficientes.

## Seleção de agentes e paralelismo real (capacidades verificadas)

Antes de delegar, considere apenas os agentes **efetivamente disponíveis no ambiente atual**:

- **Orquestrador principal (Gemini):** planejamento, contratos compartilhados, integração e frentes frontend/documentação.
- **Subagentes Antigravity (`define_subagent` / `invoke_subagent`, modelos `inherit` / `pro` / `flash` / `flash_lite`, `Workspace: share | branch | inherit`):** delegação paralela isolada de tarefas independentes dentro do Antigravity.
- **Codex CLI (`codex exec --sandbox workspace-write | read-only`, modelo OpenAI `gpt-6.2-sol`):** implementação de backend/testes e revisão/auditoria independente (cota e modelo independentes).
- **Subagente `browser`:** validação visual e interativa real via Chrome DevTools com gravação.

**Limitação verificada:** não invente nem simule delegações para modelos não expostos pelas ferramentas atuais (ex.: `Claude Opus`/`Claude Sonnet` via `invoke_subagent` quando ausentes do enum ou sem CLI `claude` autenticado). Caso modelos adicionais fiquem disponíveis no futuro via `/swarm` ou CLI autenticado, aplique a distribuição orientativa (arquitetura/segurança → Opus; frontend/features → Sonnet; backend/testes/auditoria → Codex; orquestração/integração → Gemini) mantendo fronteiras disjuntas.

**Registro obrigatório por agente executado:** modelo utilizado, Session ID / conversation ID, tarefa atribuída, modo de sandbox/workspace, duração, consumo reportado (quando disponível), arquivos modificados e resultado.

## 1. Diagnóstico automático e planejamento

1. Leia `ROADMAP.md`, `AGENTS.md` e o `AGENTS.md` do subprojeto afetado (se houver).
2. Inspecione `git status --short --branch` e `git log -n 5 --oneline`.
3. Identifique automaticamente a próxima tarefa pendente:
   - Priorize itens `[~]` ou `[ ]` da versão ativa antes de iniciar uma nova versão, salvo instrução explícita do usuário.
4. Leia apenas o código existente relevante à tarefa e planeje a solução mínima necessária para atender aos critérios da versão no `ROADMAP.md`.

## 2. Contratos, limites e aprovação arquitetural

Antes de delegar ou paralelizar:

1. Defina um **contrato compartilhado** explícito (rotas, parâmetros, validações, SRID/GeoJSON, payloads, códigos HTTP e tipos).
2. Particione os caminhos de escrita de forma **disjunta** (ex.: Codex em `apps/api/**`; orquestrador em `apps/web/**`).
3. **Prevenção de conflitos:** nunca edite concorrentemente os mesmos arquivos nem arquivos compartilhados da raiz (`package.json`, `package-lock.json`, `compose.yaml`, `.env*`, `AGENTS.md`, `ROADMAP.md`). Se uma alteração compartilhada for necessária, faça-a sequencialmente antes ou depois da execução delegada.
4. **Pare e peça aprovação humana** antes de:
   - decisões arquiteturais relevantes, novas dependências significativas, alterações destrutivas de banco ou ampliação de escopo;
   - **execução de qualquer comando fora do sandbox do Antigravity (`BypassSandbox: true`)**, informando previamente qual comando será executado e o motivo; tente sempre dentro do sandbox primeiro quando aplicável e isole apenas o comando estritamente necessário fora do sandbox.

## 3. Delegação ao Codex CLI e paralelização

1. Confirme o CLI apenas se ainda não validado na sessão:
   `bash -ic "codex --version"` (exige aprovação humana para rodar fora do sandbox com `BypassSandbox: true`, pois neste ambiente `codex` é carregado pelo shell interativo e utiliza rede/credenciais).
2. Grave o prompt em arquivo no diretório `scratch/` da conversa (evita problemas de escaping) contendo:
   - objetivo e contrato exato;
   - lista exclusiva de caminhos permitidos e proibidos;
   - comandos de validação exigidos no escopo do agente;
   - **cláusula obrigatória anti-recursão e anti-git:** proibido invocar `codex` recursivamente, criar subagentes aninhados ou executar `git commit`, `git push`, tags ou troca de branch.
3. Dispare a execução de implementação/testes em background (exige aprovação humana para `BypassSandbox: true`; `WaitMsBeforeAsync: 500`, `NotificationTimeoutSeconds: 420`):
   ```bash
   bash -ic "codex exec --sandbox workspace-write -o <scratch>/codex-summary.md - < <scratch>/codex-prompt.txt"
   ```
4. Enquanto o Codex executa sua frente isolada, implemente em paralelo a frente independente seguindo o mesmo contrato e valide build/lint locais dela. Aguarde a notificação de término sem polling em loop.
5. Se o Codex falhar ou estiver indisponível, informe o bloqueio claramente e não tente contornar permissões ou sandbox.

## 4. Acompanhamento e consolidação

Para **cada** execução do Codex (implementação ou revisão), registre e apresente no relatório final:

- **Session ID**
- **Modo de sandbox** (`workspace-write` ou `read-only`)
- **Status / exit code**
- **Caminho do log** (task log / `-o`)
- **Duração**
- **Consumo reportado** (`tokens used`)

Ao concluir a delegação, confira `git status --short`, revise o diff produzido contra o contrato e garanta que nenhum arquivo fora da fronteira foi alterado.

## 5. Revisão independente proporcional

- **Entregas pequenas:** revisão direta pelo orquestrador sobre o diff.
- **Entregas médias/grandes** (APIs, consultas PostGIS, segurança, concorrência, integração front+back): delegue revisão independente somente leitura ao Codex (exige aprovação humana para `BypassSandbox: true`, `NotificationTimeoutSeconds: 300`):
  ```bash
  bash -ic "codex exec --sandbox read-only -o <scratch>/codex-review.md - < <scratch>/codex-review-prompt.txt"
  ```
- Peça achados agrupados por severidade (`Crítico`, `Alto`, `Médio`, `Baixo`) com arquivo, linha, impacto e correção mínima.
- Corrija os achados relevantes sem ampliar escopo e registre itens adiados justificadamente.

## 6. Validações pertinentes

Execute conforme o escopo alterado:

- Código (dentro do sandbox padrão): `npm run build`, `npm run lint`, `npm run test` e `npm run test:e2e -w apps/api`.
- Consultas PostGIS: validação somente leitura e `EXPLAIN (ANALYZE, BUFFERS)` no banco local (`agrorisk-ai-db-1`) quando disponível (se exigir execução fora do sandbox, como `docker exec`, solicite aprovação humana prévia).
- Interface/MapLibre: validação visual interativa no navegador via subagente `browser` (use portas alternativas se `3000`/`5173` estiverem ocupadas e encerre ou identifique os processos).
- Se alguma verificação falhar ou estiver bloqueada (ex.: Chrome DevTools ou Docker indisponível), **relate o bloqueio explicitamente** sem simular aprovação.

## 7. Atualização do ROADMAP e aprovação humana

1. Atualize `ROADMAP.md` refletindo exclusivamente resultados comprovados (`[x]` apenas após verificação real; `[~]` quando houver pendência externa ou aprovação pendente).
2. Entregue um resumo conciso contendo:
   - tarefas realizadas e delegadas;
   - métricas das execuções do Codex (Session ID, status, logs, duração, tokens);
   - resultados das validações e bloqueios encontrados;
   - progresso atualizado no `ROADMAP.md`.
3. **Aguarde aprovação humana explícita** antes de executar comandos fora do sandbox do Antigravity (`BypassSandbox: true`), bem como antes de `git commit`, `git push`, criação de tags, merge ou início da próxima versão.
