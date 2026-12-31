import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AiRateLimiter } from './ai.rate-limit.js';
import { AiService } from './ai.service.js';
import {
  assertEmptyAiQuery,
  parseAiQueryBody,
  parseAiSynthesisBody,
} from './ai.validation.js';

@Controller('ai')
export class AiController {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(AiRateLimiter) private readonly rateLimiter: AiRateLimiter,
  ) {}

  @Get('status')
  status(@Query() query: Record<string, unknown>) {
    assertEmptyAiQuery(query);
    return this.ai.status();
  }

  @Post('synthesize')
  @HttpCode(200)
  synthesize(
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    assertEmptyAiQuery(query);
    const request = parseAiSynthesisBody(body);
    this.consume(reply);
    return this.ai.synthesize(request);
  }

  @Post('query')
  @HttpCode(200)
  query(
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    assertEmptyAiQuery(query);
    const request = parseAiQueryBody(body);
    this.consume(reply);
    return this.ai.query(request);
  }

  private consume(reply: FastifyReply): void {
    const { allowed, resetInSeconds } = this.rateLimiter.consume();
    if (!allowed) {
      reply.header('Retry-After', String(resetInSeconds));
      throw new HttpException(
        { message: 'AI rate limit exceeded. Try again later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
