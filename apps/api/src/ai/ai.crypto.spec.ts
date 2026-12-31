import { ConfigService } from '@nestjs/config';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { AiCryptoService } from './ai.crypto.js';

const { home } = vi.hoisted(() => ({ home: vi.fn<() => string>() }));
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: home,
}));

function config(key?: string) {
  return { get: vi.fn().mockReturnValue(key) } as unknown as ConfigService;
}

let directory: string | undefined;
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

it('accepts equivalent hex and base64 keys and authenticates randomized ciphertext', async () => {
  const key = Buffer.alloc(32, 19);
  const writer = new AiCryptoService(config(key.toString('hex')));
  const reader = new AiCryptoService(config(key.toString('base64')));
  const plain = 'provider-key-1234';
  const payload = await writer.encrypt(plain);
  expect(writer.encryptionMode).toBe('env_key');
  expect(payload).toMatch(/^v1:[a-f0-9]{24}:[a-f0-9]{32}:[a-f0-9]+$/);
  expect(await writer.encrypt(plain)).not.toBe(payload);
  expect(await reader.decrypt(payload)).toBe(plain);
  const tampered = payload.slice(0, -1) + (payload.endsWith('0') ? '1' : '0');
  await expect(reader.decrypt(tampered)).rejects.toThrow();
  await expect(reader.decrypt('v2:invalid')).rejects.toThrow(
    'Invalid encrypted AI credential',
  );
  expect(writer.preview(plain)).toBe('••••1234');
  expect(writer.preview('1234567')).toBe('••••');
});

it.each(['', 'not-a-key', Buffer.alloc(31).toString('base64'), 'a'.repeat(65)])(
  'rejects an invalid configured key',
  (key) => {
    expect(() => new AiCryptoService(config(key))).toThrow('AI_ENCRYPTION_KEY');
  },
);

it('publishes one private local key when two instances initialize at once', async () => {
  directory = await mkdtemp(join(tmpdir(), 'agrorisk-crypto-'));
  home.mockReturnValue(directory);
  const first = new AiCryptoService(config());
  const second = new AiCryptoService(config());
  const [a, b] = await Promise.all([
    first.encrypt('first'),
    second.encrypt('second'),
  ]);
  expect(first.encryptionMode).toBe('local_keyfile');
  expect(await first.decrypt(b)).toBe('second');
  expect(await second.decrypt(a)).toBe('first');
  const parent = join(directory, '.config', 'agrorisk-ai');
  expect((await stat(parent)).mode & 0o777).toBe(0o700);
  expect((await stat(join(parent, 'ai-local.key'))).mode & 0o777).toBe(0o600);
});
