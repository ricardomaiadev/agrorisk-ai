import { NestFactory } from '@nestjs/core';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { AiDomainToolsRegistry } from '../ai/ai.tools.js';
import { AppModule } from '../app.module.js';
import { createAgroRiskMcpServer } from './mcp-server.js';

async function main(): Promise<void> {
  // Never emit NestJS logs to stdout because stdout is reserved for MCP JSON-RPC frames.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });

  const toolsRegistry = app.get(AiDomainToolsRegistry);
  const allowPersistSnapshot =
    process.env.MCP_ALLOW_PERSIST_SNAPSHOT === 'true';
  const server = createAgroRiskMcpServer(toolsRegistry, {
    allowPersistSnapshot,
  });
  const transport = new StdioServerTransport();

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = (): Promise<void> => {
    shutdownPromise ??= Promise.allSettled([
      server.close(),
      app.close(),
    ]).then(() => undefined);
    return shutdownPromise;
  };

  const exitAfterShutdown = () => {
    void shutdown().finally(() => process.exit(0));
  };

  process.once('SIGINT', exitAfterShutdown);
  process.once('SIGTERM', exitAfterShutdown);
  process.stdin.once('end', exitAfterShutdown);

  await server.connect(transport);
  process.stderr.write(
    `[agrorisk-mcp] stdio server ready (allowPersistSnapshot=${allowPersistSnapshot})\n`,
  );
}

main().catch(() => {
  process.stderr.write(
    '[agrorisk-mcp] fatal: failed to start MCP stdio server\n',
  );
  process.exit(1);
});
