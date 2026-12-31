import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { AiSsrfGuardService } from './ai.ssrf.js';

const { lookup, request, tlsRequest } = vi.hoisted(() => ({
  lookup: vi.fn(),
  request: vi.fn(),
  tlsRequest: vi.fn(),
}));
vi.mock('node:http', () => ({ request }));
vi.mock('node:https', () => ({ request: tlsRequest }));
vi.mock('node:dns/promises', () => ({ lookup }));

const guard = new AiSsrfGuardService();
afterEach(() => {
  lookup.mockReset();
  request.mockReset();
  tlsRequest.mockReset();
});

it.each(['127.0.0.1', '[::1]', 'localhost'])(
  'allows only explicit loopback with opt-in (%s)',
  async (host) => {
    lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(
      guard.assertSafeUrl(`http://${host}:11434/v1`, true),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      guard.assertSafeUrl(`https://${host}:11434/v1`, false),
    ).rejects.toThrow('disallowed');
  },
);

it.each([
  'https://169.254.169.254/latest',
  'https://10.1.2.3',
  'https://172.16.0.1',
  'https://192.168.1.1',
  'https://100.64.0.1',
  'https://[::ffff:127.0.0.1]',
  'https://[::ffff:203.0.113.10]',
  'https://[::]',
  'https://[fd00::1]',
  'https://[fe80::1]',
  'https://[ff02::1]',
  'https://127.0.0.2',
  'https://127.1',
  'https://0.0.0.5',
  'https://224.1.1.1',
  'https://240.1.1.1',
  'https://user:secret@example.com/v1',
  'https://@example.com/v1',
  'http://example.com',
  'file:///tmp/test',
  'https://example.com/v1?',
  'https://example.com/v1#',
])('rejects %s with loopback opt-in', async (url) => {
  await expect(guard.assertSafeUrl(url, true)).rejects.toThrow('disallowed');
});

it.each(['https://93.184.216.34', 'https://[2606:4700::1111]'])(
  'allows public HTTPS addresses (%s)',
  async (url) => {
    await expect(guard.assertSafeUrl(url, false)).resolves.toBeInstanceOf(URL);
  },
);

it('rejects mixed DNS results and revalidates before connecting', async () => {
  lookup.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);
  const base = await guard.assertSafeUrl('https://provider.example/v1', false);
  lookup.mockResolvedValueOnce([
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ]);
  await expect(
    guard.createPinnedFetch(base, false, 1024)(new URL('models', base)),
  ).rejects.toThrow('disallowed');
  expect(lookup).toHaveBeenCalledWith('provider.example', {
    all: true,
    verbatim: true,
  });
});

it('dials only the pinned IP, rejects redirects and bounds response bytes', async () => {
  lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
  request.mockImplementation(
    (options: { path: string }, onResponse: (stream: Readable) => void) => {
      const outgoing = new EventEmitter();
      return Object.assign(outgoing, {
        end: vi.fn(() => {
          const incoming = Readable.from([Buffer.from('12345')]);
          const redirect = options.path === '/redirect';
          Object.assign(incoming, {
            statusCode: redirect ? 302 : 200,
            headers: redirect ? { location: '/secret' } : {},
          });
          onResponse(incoming);
        }),
      });
    },
  );
  const origin = 'http://localhost:11434';
  const reply = await guard.safeFetch(`${origin}/ok`, {}, true, 5);
  expect(await reply.text()).toBe('12345');
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      hostname: '127.0.0.1',
      headers: expect.objectContaining({ host: 'localhost:11434' }),
      agent: false,
    }),
    expect.any(Function),
  );
  await expect(
    guard.safeFetch(`${origin}/redirect`, {}, true, 20),
  ).rejects.toThrow('redirects');
  const largeResponse = await guard.safeFetch(`${origin}/large`, {}, true, 4);
  await expect(largeResponse.text()).rejects.toThrow('byte limit');
  expect(request).toHaveBeenCalledTimes(3);
});

it('preserves the TLS hostname and blocks cross-origin requests', async () => {
  lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  tlsRequest.mockImplementation(
    (_options: unknown, onResponse: (stream: Readable) => void) => {
      const outgoing = new EventEmitter();
      return Object.assign(outgoing, {
        end: vi.fn(() =>
          onResponse(
            Object.assign(Readable.from([Buffer.from('{}')]), {
              statusCode: 200,
              headers: {},
            }),
          ),
        ),
      });
    },
  );
  const fetch = guard.createPinnedFetch(
    new URL('https://provider.example/v1'),
    false,
    1024,
  );
  await expect(fetch('https://other.example/v1/models')).rejects.toThrow(
    'disallowed',
  );
  expect(lookup).not.toHaveBeenCalled();
  await expect(
    fetch('https://provider.example/v1/models'),
  ).resolves.toMatchObject({ status: 200 });
  expect(tlsRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      hostname: '93.184.216.34',
      servername: 'provider.example',
      path: '/v1/models',
    }),
    expect.any(Function),
  );
});

it('preserves query strings in createPinnedFetch (e.g. Gemini ?alt=sse) and streams chunks before end', async () => {
  lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  let incomingRef: Readable | null = null;
  tlsRequest.mockImplementation(
    (_options: unknown, onResponse: (stream: Readable) => void) => {
      const outgoing = new EventEmitter();
      return Object.assign(outgoing, {
        end: vi.fn(() => {
          incomingRef = new Readable({ read() {} });
          Object.assign(incomingRef, {
            statusCode: 200,
            headers: { 'content-type': 'text/event-stream' },
          });
          onResponse(incomingRef);
          incomingRef.push('data: {"ok":true}\n\n');
        }),
        destroy: vi.fn(),
      });
    },
  );
  const fetch = guard.createPinnedFetch(
    new URL('https://provider.example/v1beta'),
    false,
    1024,
  );
  const response = await fetch(
    'https://provider.example/v1beta/models/gemini-3.5-flash:streamGenerateContent?alt=sse',
  );
  expect(tlsRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      path: '/v1beta/models/gemini-3.5-flash:streamGenerateContent?alt=sse',
    }),
    expect.any(Function),
  );
  const reader = response.body!.getReader();
  const firstChunk = await reader.read();
  expect(firstChunk.done).toBe(false);
  expect(new TextDecoder().decode(firstChunk.value)).toBe(
    'data: {"ok":true}\n\n',
  );
  // Upstream has not ended yet! Proof that streaming is real and unbuffered.
  incomingRef!.push(null);
  const secondChunk = await reader.read();
  expect(secondChunk.done).toBe(true);
});
