import type { OutgoingHttpHeaders } from 'node:http';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AiAgentService } from './ai.agent.service.js';
import { AiConversationsService } from './ai.conversations.service.js';
import {
  assertEmptyConversationQuery,
  parseConversationId,
  parseConversationListQuery,
  parseConversationMessage,
  parseCreateConversation,
  parseRunsQuery,
} from './ai.conversations.validation.js';
import { LocalAdminGuard } from './ai.local-guard.js';
import { AiRateLimiter } from './ai.rate-limit.js';

@Controller('ai')
@UseGuards(LocalAdminGuard)
export class AiConversationsController {
  constructor(
    @Inject(AiConversationsService)
    private readonly conversations: AiConversationsService,
    @Inject(AiAgentService) private readonly agent: AiAgentService,
    @Inject(AiRateLimiter) private readonly limiter: AiRateLimiter,
  ) {}

  @Post('conversations')
  create(@Query() query: unknown, @Body() body: unknown) {
    assertEmptyConversationQuery(query);
    return this.conversations.create(parseCreateConversation(body));
  }

  @Get('conversations')
  list(@Query() query: unknown) {
    return this.conversations.list(parseConversationListQuery(query).limit);
  }

  @Get('conversations/:id')
  detail(@Param('id') id: string, @Query() query: unknown) {
    assertEmptyConversationQuery(query);
    return this.conversations.detail(parseConversationId(id));
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  remove(@Param('id') id: string, @Query() query: unknown) {
    assertEmptyConversationQuery(query);
    return this.conversations.remove(parseConversationId(id));
  }

  @Get('runs')
  runs(@Query() query: unknown) {
    return this.conversations.listRuns(parseRunsQuery(query));
  }

  @Post('conversations/:id/messages/stream')
  @HttpCode(200)
  async stream(
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
    @Res() reply: FastifyReply,
  ) {
    assertEmptyConversationQuery(query);
    const conversationId = parseConversationId(id);
    const message = parseConversationMessage(body);
    const { allowed, resetInSeconds } = this.limiter.consume();
    if (!allowed) {
      reply.header('Retry-After', String(resetInSeconds));
      throw new HttpException(
        { message: 'AI rate limit exceeded. Try again later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const disconnect = new AbortController();
    const close = () => {
      if (!reply.raw.writableEnded) disconnect.abort();
    };
    reply.raw.on('close', close);
    try {
      const turn = await this.agent.prepare(
        conversationId,
        message,
        disconnect.signal,
      );
      if (disconnect.signal.aborted) return;
      reply.hijack();
      reply.raw.writeHead(200, {
        ...(reply.getHeaders() as OutgoingHttpHeaders),
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      try {
        await this.agent.run(turn, disconnect.signal, (event, data) => {
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.write(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
            );
          }
        });
      } finally {
        if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.end();
      }
    } finally {
      reply.raw.off('close', close);
    }
  }
}
