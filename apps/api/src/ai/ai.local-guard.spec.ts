import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { expect, it, vi } from 'vitest';
import { LocalAdminGuard } from './ai.local-guard.js';

function context(ip: string, remoteAddress?: string) {
  return {
    switchToHttp: vi.fn().mockReturnValue({
      getRequest: vi.fn().mockReturnValue({ ip, socket: { remoteAddress } }),
    }),
  } as unknown as ExecutionContext;
}

function guard(value?: string | boolean) {
  return new LocalAdminGuard({
    get: vi.fn().mockReturnValue(value),
  } as unknown as ConfigService);
}

it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('allows %s', (address) => {
  expect(guard().canActivate(context(address, address))).toBe(true);
});

it('checks both the socket peer and the request IP', () => {
  expect(() =>
    guard().canActivate(context('127.0.0.1', '198.51.100.2')),
  ).toThrow('restricted to localhost');
  expect(() =>
    guard().canActivate(context('198.51.100.2', '127.0.0.1')),
  ).toThrow('restricted to localhost');
});

it('enables remote access only for the literal true string', () => {
  const remote = context('198.51.100.2');
  expect(guard('true').canActivate(remote)).toBe(true);
  expect(() => guard(true).canActivate(remote)).toThrow(
    'restricted to localhost',
  );
});
