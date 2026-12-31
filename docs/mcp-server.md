# Servidor MCP Local (`stdio`) — AgroRisk AI

O AgroRisk AI expõe um servidor **Model Context Protocol (MCP)** local sobre `stdio` (`@modelcontextprotocol/server`), reutilizando integralmente o mesmo `AiDomainToolsRegistry` utilizado pelo agente interno — **sem duplicação de lógica de negócio**.

## Pré-requisitos

1. PostgreSQL/PostGIS local ativo e migrações aplicadas (`npm run migration:up -w apps/api`).
2. Build atualizado do backend:
   ```bash
   npm run build -w apps/api
   ```

## Execução

Para clientes MCP (transporte `stdio` limpo), execute **sempre** o binário diretamente com `node`:

```bash
node /caminho/para/agrorisk-ai/apps/api/dist/mcp/mcp-stdio.js
```

> **Importante:** o canal `stdout` é exclusivo para frames JSON-RPC 2.0 do protocolo MCP. Não utilize `npm run mcp:stdio` na configuração de clientes MCP porque o `npm` imprime banner no `stdout`. O NestJS é inicializado com `logger: false` e qualquer diagnóstico vai apenas para `stderr`.

## Exemplo de configuração em clientes MCP compatíveis

```json
{
  "mcpServers": {
    "agrorisk-ai": {
      "command": "node",
      "args": ["/caminho/para/agrorisk-ai/apps/api/dist/mcp/mcp-stdio.js"],
      "env": {
        "DATABASE_URL": "postgresql://agrorisk:agrorisk@127.0.0.1:5432/agrorisk"
      }
    }
  }
}
```

## Ferramentas expostas (11, zero destrutivas)

- `list_areas` — lista áreas de interesse/imóveis cadastrados e status de cobertura.
- `get_area_detail` — detalha área específica, municípios intersectados e cobertura.
- `search_municipalities` — busca municípios na malha IBGE importada por nome/UF/ponto.
- `list_layers` — lista o catálogo de camadas socioambientais oficiais.
- `query_layer_features` — consulta sob demanda (WFS oficial) feições de uma camada por área ou `bbox`.
- `get_risk_methodology` — retorna pesos, regras e faixas da metodologia determinística.
- `run_risk_analysis` — executa análise determinística de risco (stateless por padrão).
- `list_risk_analyses` — lista snapshots históricos de análise de risco.
- `get_risk_analysis` — detalha snapshot histórico e suas evidências.
- `compare_risk_analyses` — compara dois snapshots e retorna deltas e avisos de comparabilidade.
- `get_dataset_lineage_and_quality` — consulta edições, execuções e qualidade das bases no PostGIS.

## Política de segurança

- Transporte **exclusivamente local** (`stdio`); não abre porta HTTP nem expõe endpoints remotos.
- Nenhuma ferramenta destrutiva (`DELETE`) é exposta.
- **Persistência bloqueada por padrão:** `run_risk_analysis` só permite gravar um snapshot no histórico quando **`MCP_ALLOW_PERSIST_SNAPSHOT=true`** estiver configurado explicitamente no ambiente **e** o cliente enviar `persistSnapshot: true` + `userConfirmedPersistence: true`. Sem isso, retorna `confirmation_required`.
- Credenciais de provedores LLM não são expostas nem necessárias para o servidor MCP.
