import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';
import type { AreasService } from '../areas/areas.service.js';
import type { DatasetsService } from '../datasets/datasets.service.js';
import type { LayersService } from '../layers/layers.service.js';
import type { MunicipalitiesService } from '../municipalities/municipalities.service.js';
import type { ReportsService } from '../reports/reports.service.js';
import type { RiskService } from '../risk/risk.service.js';
import { AiDomainToolsRegistry } from '../ai/ai.tools.js';
import { createAgroRiskMcpServer } from './mcp-server.js';

function createRegistry() {
  const findAllAreas = vi.fn().mockResolvedValue({
    type: 'FeatureCollection',
    features: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        bbox: [-63, -10, -62, -9],
        properties: {
          name: 'Área Teste MCP',
          origin: 'drawn',
          areaHa: 120.5,
          coverage: { status: 'full' },
        },
      },
    ],
  });
  const analyzeRisk = vi.fn();
  const createReport = vi.fn();
  const getMethodology = vi.fn().mockReturnValue({ version: '1.0.0' });

  const areas = {
    findAll: findAllAreas,
    findById: vi.fn(),
  } as unknown as AreasService;
  const municipalities = { findAll: vi.fn() } as unknown as MunicipalitiesService;
  const layers = {
    getCatalog: vi.fn().mockReturnValue([]),
    getFeatures: vi.fn(),
  } as unknown as LayersService;
  const risk = {
    getMethodology,
    analyze: analyzeRisk,
  } as unknown as RiskService;
  const reports = {
    create: createReport,
    list: vi.fn(),
    findOne: vi.fn(),
    compare: vi.fn(),
  } as unknown as ReportsService;
  const datasets = {
    findEditions: vi.fn(),
    checkQuality: vi.fn(),
    findRuns: vi.fn(),
  } as unknown as DatasetsService;

  return {
    registry: new AiDomainToolsRegistry(
      areas,
      municipalities,
      layers,
      risk,
      reports,
      datasets,
    ),
    findAllAreas,
    createReport,
    analyzeRisk,
  };
}

async function sendRpc(
  transport: InMemoryTransport,
  message: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('MCP RPC timed out')),
      5000,
    );
    transport.onmessage = (incoming) => {
      const payload = incoming as unknown as Record<string, unknown>;
      if (payload.id === message.id) {
        clearTimeout(timer);
        resolve(payload);
      }
    };
    void transport.send(message as never).catch((error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

describe('createAgroRiskMcpServer', () => {
  it('registers all 11 domain tools and executes list_areas and get_risk_methodology', async () => {
    const { registry, findAllAreas } = createRegistry();
    const server = createAgroRiskMcpServer(registry);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await clientTransport.start();

    try {
      const init = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'vitest-mcp-client', version: '1.0.0' },
        },
      });
      expect(init.result).toMatchObject({
        serverInfo: { name: 'agrorisk-ai', version: '0.8.0' },
      });

      const list = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      });
      const tools = (list.result as { tools: Array<{ name: string }> }).tools;
      expect(tools).toHaveLength(11);
      expect(tools.map((t) => t.name)).toContain('list_areas');
      expect(tools.map((t) => t.name)).toContain('run_risk_analysis');
      expect(tools.map((t) => t.name)).toContain(
        'get_dataset_lineage_and_quality',
      );

      const call = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_areas', arguments: {} },
      });
      expect(findAllAreas).toHaveBeenCalledTimes(1);
      const result = call.result as {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
      };
      expect(result.isError).toBe(false);
      expect(JSON.parse(result.content[0]!.text)).toMatchObject({
        count: 1,
        items: [{ name: 'Área Teste MCP' }],
      });

      const methodology = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_risk_methodology', arguments: {} },
      });
      const methResult = methodology.result as {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
      };
      expect(methResult.isError).toBe(false);
      expect(JSON.parse(methResult.content[0]!.text)).toHaveProperty('version');
    } finally {
      await server.close();
      await clientTransport.close();
    }
  });

  it('blocks snapshot persistence by default on run_risk_analysis and flags invalid input errors', async () => {
    const { registry, createReport, analyzeRisk } = createRegistry();
    const server = createAgroRiskMcpServer(registry);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await clientTransport.start();

    try {
      await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'vitest-mcp-client', version: '1.0.0' },
        },
      });

      const blocked = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'run_risk_analysis',
          arguments: {
            areaId: '11111111-1111-4111-8111-111111111111',
            persistSnapshot: true,
            userConfirmedPersistence: true,
          },
        },
      });
      expect(createReport).not.toHaveBeenCalled();
      expect(analyzeRisk).not.toHaveBeenCalled();
      const blockedResult = blocked.result as {
        isError?: boolean;
        content: Array<{ text: string }>;
      };
      expect(blockedResult.isError).toBe(false);
      expect(JSON.parse(blockedResult.content[0]!.text)).toMatchObject({
        status: 'confirmation_required',
        requiresPersistenceConfirmation: true,
      });

      const invalid = await sendRpc(clientTransport, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'get_area_detail',
          arguments: { areaId: 'not-a-uuid' },
        },
      });
      const invalidResult = invalid.result as {
        isError?: boolean;
        content: Array<{ text: string }>;
      };
      expect(invalidResult.isError).toBe(true);
    } finally {
      await server.close();
      await clientTransport.close();
    }
  });
});
