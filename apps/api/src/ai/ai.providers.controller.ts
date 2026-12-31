import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { LocalAdminGuard } from './ai.local-guard.js';
import { AI_PROVIDERS_CATALOG } from './ai.providers-catalog.js';
import { AiProvidersService } from './ai.providers.service.js';
import {
  assertNoProviderParams,
  parseCreateProvider,
  parseProviderId,
  parseUpdateProvider,
} from './ai.providers.validation.js';

@Controller('ai/providers')
@UseGuards(LocalAdminGuard)
export class AiProvidersController {
  constructor(private readonly providers: AiProvidersService) {}

  @Get('catalog')
  catalog(@Query() query: unknown, @Body() body: unknown) {
    assertNoProviderParams(query, body);
    return Object.values(AI_PROVIDERS_CATALOG);
  }

  @Get()
  list(@Query() query: unknown, @Body() body: unknown) {
    assertNoProviderParams(query, body);
    return this.providers.list();
  }

  @Post()
  create(@Query() query: unknown, @Body() body: unknown) {
    assertNoProviderParams(query);
    return this.providers.create(parseCreateProvider(body));
  }

  @Post('deactivate')
  @HttpCode(200)
  deactivate(@Query() query: unknown, @Body() body: unknown) {
    assertNoProviderParams(query, body);
    return this.providers.deactivate();
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    assertNoProviderParams(query);
    return this.providers.update(
      parseProviderId(id),
      parseUpdateProvider(body),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    assertNoProviderParams(query, body);
    return this.providers.remove(parseProviderId(id));
  }

  @Post(':id/activate')
  @HttpCode(200)
  activate(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    assertNoProviderParams(query, body);
    return this.providers.activate(parseProviderId(id));
  }

  @Post(':id/models')
  @HttpCode(200)
  models(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    assertNoProviderParams(query, body);
    return this.providers.discoverModels(parseProviderId(id));
  }

  @Post(':id/test')
  @HttpCode(200)
  test(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    assertNoProviderParams(query, body);
    return this.providers.testConnection(parseProviderId(id));
  }
}
