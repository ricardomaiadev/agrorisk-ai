import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { constants } from 'node:fs';
import { link, mkdir, open, unlink, writeFile } from 'node:fs/promises';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AiEncryptionMode } from './ai.types.js';

function parseKey(value: string): Buffer | undefined {
  if (value.length === 64 && /^[a-f\d]{64}$/i.test(value))
    return Buffer.from(value, 'hex');
  if (!/^[A-Za-z\d+/]{43}=?$/.test(value)) return undefined;
  const key = Buffer.from(value, 'base64');
  return key.toString('base64') === value.replace(/=?$/, '=') ? key : undefined;
}

async function readKeyFile(path: string): Promise<Buffer> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== 32 || (stat.mode & 0o077) !== 0) {
      throw new Error('AI local key must be a private 32-byte file');
    }
    const key = await file.readFile();
    if (key.length !== 32) throw new Error('Invalid AI local key');
    return key;
  } finally {
    await file.close();
  }
}

function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}

async function loadOrCreateLocalKey(): Promise<Buffer> {
  const directory = join(homedir(), '.config', 'agrorisk-ai');
  const path = join(directory, 'ai-local.key');
  try {
    return await readKeyFile(path);
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
  }

  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporaryPath = join(directory, `ai-local.${randomUUID()}.tmp`);
  const key = randomBytes(32);
  await writeFile(temporaryPath, key, { mode: 0o600, flag: 'wx' });
  try {
    // Publish a complete key atomically, even when multiple processes start together.
    await link(temporaryPath, path);
    return key;
  } catch (error) {
    if (!hasCode(error, 'EEXIST')) throw error;
    return await readKeyFile(path);
  } finally {
    await unlink(temporaryPath);
  }
}

@Injectable()
export class AiCryptoService {
  readonly encryptionMode: AiEncryptionMode;
  private key?: Promise<Buffer>;

  constructor(config: ConfigService) {
    const value = config.get<string>('AI_ENCRYPTION_KEY');
    this.encryptionMode = value === undefined ? 'local_keyfile' : 'env_key';
    if (value !== undefined) {
      const key = typeof value === 'string' ? parseKey(value) : undefined;
      if (!key)
        throw new Error(
          'AI_ENCRYPTION_KEY must be a 32-byte hex or base64 key',
        );
      this.key = Promise.resolve(key);
    }
  }

  private async getKey(): Promise<Buffer> {
    this.key ??= loadOrCreateLocalKey().catch((error: unknown) => {
      this.key = undefined;
      throw error;
    });
    return this.key;
  }

  async encrypt(plain: string): Promise<string> {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', await this.getKey(), iv);
    const ciphertext = Buffer.concat([
      cipher.update(plain, 'utf8'),
      cipher.final(),
    ]);
    return `v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
  }

  async decrypt(payload: string): Promise<string> {
    const parts = /^v1:([a-f\d]{24}):([a-f\d]{32}):((?:[a-f\d]{2})*)$/i.exec(
      payload,
    );
    if (!parts || parts[0] !== payload)
      throw new Error('Invalid encrypted AI credential');
    const [, iv, tag, ciphertext] = parts;
    const decipher = createDecipheriv(
      'aes-256-gcm',
      await this.getKey(),
      Buffer.from(iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  }

  preview(plain: string): string {
    return plain.length < 8 ? '••••' : `••••${plain.slice(-4)}`;
  }
}
