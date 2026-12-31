import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AreasModule } from '../areas/areas.module.js';
import { MunicipalitiesModule } from '../municipalities/municipalities.module.js';
import { DatasetsModule } from '../datasets/datasets.module.js';
import { LayersModule } from '../layers/layers.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { AI_CONFIG, readAiConfig } from './ai.config.js';
import { AiController } from './ai.controller.js';
import { AiCryptoService } from './ai.crypto.js';
import { LocalAdminGuard } from './ai.local-guard.js';
import { AiProvidersController } from './ai.providers.controller.js';
import { AiProvidersService } from './ai.providers.service.js';
import { AiSsrfGuardService } from './ai.ssrf.js';
import { AiProvider } from './ai.provider.js';
import { AiRateLimiter } from './ai.rate-limit.js';
import { AiService } from './ai.service.js';

import { AiAgentService } from './ai.agent.service.js';
import { AiConversationsController } from './ai.conversations.controller.js';
import { AiConversationsService } from './ai.conversations.service.js';
import { AiDomainToolsRegistry } from './ai.tools.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    ReportsModule,
    AreasModule,
    MunicipalitiesModule,
    LayersModule,
    DatasetsModule,
    RiskModule,
  ],
  controllers: [AiController, AiProvidersController, AiConversationsController],
  providers: [
    { provide: AI_CONFIG, useFactory: readAiConfig, inject: [ConfigService] },
    AiProvider,
    AiRateLimiter,
    AiService,
    AiCryptoService,
    AiSsrfGuardService,
    LocalAdminGuard,
    AiProvidersService,
    AiAgentService,
    AiConversationsService,
    AiDomainToolsRegistry,
  ],
  exports: [
    AiProvidersService,
    AiCryptoService,
    AiSsrfGuardService,
    AiDomainToolsRegistry,
  ],
})
export class AiModule {}
