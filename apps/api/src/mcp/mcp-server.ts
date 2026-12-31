import { McpServer } from '@modelcontextprotocol/server';
import {
  AiDomainToolsRegistry,
  createToolTurnContext,
} from '../ai/ai.tools.js';

export interface AgroRiskMcpServerOptions {
  allowPersistSnapshot?: boolean;
}

const READ_ONLY_TOOLS = new Set([
  'list_areas',
  'get_area_detail',
  'search_municipalities',
  'list_layers',
  'query_layer_features',
  'get_risk_methodology',
  'list_risk_analyses',
  'get_risk_analysis',
  'compare_risk_analyses',
  'get_dataset_lineage_and_quality',
]);

function isErrorPayload(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    (value as { status?: unknown }).status === 'error'
  );
}

export function createAgroRiskMcpServer(
  toolsRegistry: AiDomainToolsRegistry,
  options: AgroRiskMcpServerOptions = {},
): McpServer {
  const allowPersistSnapshot = options.allowPersistSnapshot === true;
  const server = new McpServer({
    name: 'agrorisk-ai',
    version: '0.8.0',
  });

  for (const definition of toolsRegistry.getToolDefinitions()) {
    server.registerTool(
      definition.name,
      {
        description: definition.description,
        inputSchema: definition.inputSchema,
        annotations: {
          readOnlyHint: READ_ONLY_TOOLS.has(definition.name),
          destructiveHint: false,
          openWorldHint:
            definition.name === 'query_layer_features' ||
            definition.name === 'run_risk_analysis',
        },
      },
      async (args: unknown) => {
        const context = createToolTurnContext(null, null, allowPersistSnapshot);
        const result = await definition.execute(args ?? {}, context);
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          isError: isErrorPayload(result),
        };
      },
    );
  }

  return server;
}
