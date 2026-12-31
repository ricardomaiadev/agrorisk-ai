import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyRequest } from 'fastify';

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

@Injectable()
export class LocalAdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.config.get('AI_ALLOW_REMOTE_ADMIN') === 'true') return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const peer = request.socket.remoteAddress;
    if (
      loopback.has(peer ?? request.ip) &&
      (!request.ip || loopback.has(request.ip))
    )
      return true;
    throw new ForbiddenException(
      'AI administration endpoints are restricted to localhost',
    );
  }
}
