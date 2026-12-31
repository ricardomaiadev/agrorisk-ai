import { Injectable } from '@nestjs/common';
import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';

const deniedIpv4 = new BlockList();
const deniedIpv6 = new BlockList();
const ipv4Ranges = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const;
for (const [network, bits] of ipv4Ranges) deniedIpv4.addSubnet(network, bits);
const ipv6Ranges = [
  ['::', 96],
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const;
for (const [network, bits] of ipv6Ranges)
  deniedIpv6.addSubnet(network, bits, 'ipv6');

const loopbackHosts = new Set(['127.0.0.1', '::1', 'localhost']);
const loopbackAddresses = new Set(['127.0.0.1', '::1']);
const unsafeUrl = () =>
  new Error('AI provider URL is invalid or resolves to a disallowed address');

function parseUrl(rawUrl: string, allowQuery = false): {
  url: URL;
  hostname: string;
  loopback: boolean;
} {
  const authority = /^https?:\/\/([^/?]+)/i.exec(rawUrl)?.[1];
  const forbidden = allowQuery
    ? // oxlint-disable-next-line eslint/no-control-regex
      /[#\\\s\u0000-\u001f\u007f]/u
    : // oxlint-disable-next-line eslint/no-control-regex
      /[?#\\\s\u0000-\u001f\u007f]/u;
  if (
    !authority ||
    authority.includes('@') ||
    // Reject controls before the URL parser can strip or normalize them.
    forbidden.test(rawUrl)
  ) {
    throw unsafeUrl();
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw unsafeUrl();
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const rawHost = /^\[[^\]]+\]|^[^:]+/.exec(authority)?.[0].toLowerCase();
  const loopback = loopbackHosts.has(hostname) && rawHost === url.hostname;
  return { url, hostname, loopback };
}

async function resolveHost(hostname: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<LookupAddress[]>((resolve, reject) => {
    const abort = () =>
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error('Request aborted'),
      );
    signal.addEventListener('abort', abort, { once: true });
    void lookup(hostname, { all: true, verbatim: true })
      .then(resolve, () => reject(unsafeUrl()))
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

@Injectable()
export class AiSsrfGuardService {
  private async resolveUrl(
    rawUrl: string,
    allowLoopback: boolean,
    signal: AbortSignal,
    allowQuery = false,
  ) {
    signal.throwIfAborted();
    const { url, hostname, loopback } = parseUrl(rawUrl, allowQuery);
    if (
      (loopback && !allowLoopback) ||
      (!loopback && url.protocol !== 'https:')
    )
      throw unsafeUrl();

    const family = isIP(hostname);
    const addresses = family
      ? [{ address: hostname, family }]
      : await resolveHost(hostname, signal);
    if (!addresses.length) throw unsafeUrl();

    for (const entry of addresses) {
      const { address } = entry;
      const addressFamily = isIP(address);
      if (loopback) {
        if (!loopbackAddresses.has(address)) throw unsafeUrl();
      } else if (
        !addressFamily ||
        (addressFamily === 6
          ? deniedIpv6.check(address, 'ipv6')
          : deniedIpv4.check(address))
      ) {
        throw unsafeUrl();
      }
    }

    return { url, hostname, address: addresses[0].address };
  }

  async assertSafeUrl(
    rawUrl: string,
    allowLoopback: boolean,
    signal = AbortSignal.timeout(5000),
  ): Promise<URL> {
    return (await this.resolveUrl(rawUrl, allowLoopback, signal, false)).url;
  }

  createPinnedFetch(
    baseUrl: URL,
    allowLoopback: boolean,
    maxBytes: number,
  ): typeof fetch {
    return async (input, init) => {
      const rawUrl = input instanceof Request ? input.url : String(input);
      if (parseUrl(rawUrl, true).url.origin !== baseUrl.origin)
        throw unsafeUrl();
      return this.fetchPinned(
        rawUrl,
        input,
        init,
        allowLoopback,
        maxBytes,
        true,
      );
    };
  }

  safeFetch(
    url: string | URL,
    init: RequestInit,
    allowLoopback: boolean,
    maxBytes: number,
  ): Promise<Response> {
    return this.fetchPinned(
      String(url),
      url,
      init,
      allowLoopback,
      maxBytes,
      false,
    );
  }

  private async fetchPinned(
    rawUrl: string,
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    allowLoopback: boolean,
    maxBytes: number,
    allowQuery: boolean,
  ): Promise<Response> {
    parseUrl(rawUrl, allowQuery);
    let request: Request;
    try {
      request = new Request(input, { ...init, redirect: 'error' });
    } catch {
      throw new Error('AI provider request is invalid');
    }
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(120000),
    ]);
    const { url, hostname, address } = await this.resolveUrl(
      rawUrl,
      allowLoopback,
      signal,
      allowQuery,
    );
    const headers = Object.fromEntries(request.headers.entries());
    headers.host = url.host;
    headers['accept-encoding'] = 'identity';
    const body = request.body
      ? Buffer.from(await request.arrayBuffer())
      : undefined;
    if (body) headers['content-length'] = String(body.length);

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      const requestFn = url.protocol === 'https:' ? httpsRequest : httpRequest;
      // Dial the vetted IP directly while retaining the original HTTP Host and TLS identity.
      const outgoing = requestFn(
        {
          hostname: address,
          port: url.port,
          path: url.pathname + url.search,
          method: request.method,
          headers,
          agent: false,
          signal,
          ...(url.protocol === 'https:' && !isIP(hostname)
            ? { servername: hostname }
            : {}),
        },
        (incoming) => {
          const status = incoming.statusCode ?? 0;
          if (status < 200 || status > 599) {
            incoming.destroy();
            fail(new Error('AI provider returned an invalid status'));
            return;
          }
          if (status >= 300 && status < 400) {
            incoming.destroy();
            fail(new Error('AI provider redirects are disallowed'));
            return;
          }

          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value !== undefined)
              responseHeaders.set(
                name,
                Array.isArray(value) ? value.join(', ') : value,
              );
          }
          const bodyAllowed =
            status !== 204 && status !== 205 && request.method !== 'HEAD';
          if (!bodyAllowed) {
            incoming.resume();
            settled = true;
            resolve(new Response(null, { status, headers: responseHeaders }));
            return;
          }

          let length = 0;
          let streamEnded = false;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              incoming.on('data', (chunk: Buffer) => {
                if (streamEnded) return;
                length += chunk.length;
                if (length > maxBytes) {
                  streamEnded = true;
                  incoming.destroy();
                  controller.error(
                    new Error('AI provider response exceeds the byte limit'),
                  );
                  return;
                }
                controller.enqueue(new Uint8Array(chunk));
              });
              incoming.on('end', () => {
                if (streamEnded) return;
                streamEnded = true;
                controller.close();
              });
              incoming.on('error', () => {
                if (streamEnded) return;
                streamEnded = true;
                controller.error(
                  new Error('AI provider response was interrupted'),
                );
              });
            },
            cancel() {
              streamEnded = true;
              incoming.destroy();
              outgoing.destroy();
            },
          });

          settled = true;
          resolve(new Response(stream, { status, headers: responseHeaders }));
        },
      );
      outgoing.on('error', () => fail(new Error('AI provider request failed')));
      outgoing.on('close', () =>
        fail(new Error('AI provider connection closed')),
      );
      outgoing.end(body);
    });
  }
}
