import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export interface DnsLookupResult {
  address: string;
  family: number;
}

export type DnsResolver = (hostname: string) => Promise<DnsLookupResult[]>;

export class SsrfProtectionError extends Error {
  readonly code = 'SSRF_BLOCKED';
  constructor(message: string) {
    super(message);
    this.name = 'SsrfProtectionError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
  '::',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return -1;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidrV4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (ipInt < 0 || baseInt < 0) return false;
  const mask = prefixLen === 0 ? 0 : (~((1 << (32 - prefixLen)) - 1)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function parseIpv6Hextets(ip: string): number[] | null {
  const clean = ip.split('%')[0].toLowerCase();
  const halves = clean.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;

  const missing = 8 - (left.length + right.length);
  if (halves.length === 2 && missing < 0) return null;

  const all = [
    ...left,
    ...(halves.length === 2 ? Array(missing).fill('0') : []),
    ...right,
  ];
  if (all.length !== 8) return null;

  const numbers = all.map((part) => Number.parseInt(part, 16));
  if (numbers.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return numbers;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(ip);

  if (version === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt < 0) return true;
    return (
      inCidrV4(ipInt, '0.0.0.0', 8) || // Current network / unspecified
      inCidrV4(ipInt, '10.0.0.0', 8) || // RFC 1918
      inCidrV4(ipInt, '100.64.0.0', 10) || // CGNAT RFC 6598
      inCidrV4(ipInt, '127.0.0.0', 8) || // Loopback
      inCidrV4(ipInt, '169.254.0.0', 16) || // Link-local / Cloud metadata
      inCidrV4(ipInt, '172.16.0.0', 12) || // RFC 1918
      inCidrV4(ipInt, '192.0.0.0', 24) || // IETF Protocol Assignments
      inCidrV4(ipInt, '192.0.2.0', 24) || // TEST-NET-1
      inCidrV4(ipInt, '192.88.99.0', 24) || // 6to4 Relay Anycast
      inCidrV4(ipInt, '192.168.0.0', 16) || // RFC 1918
      inCidrV4(ipInt, '198.18.0.0', 15) || // Benchmarking
      inCidrV4(ipInt, '198.51.100.0', 24) || // TEST-NET-2
      inCidrV4(ipInt, '203.0.113.0', 24) || // TEST-NET-3
      inCidrV4(ipInt, '224.0.0.0', 4) || // Multicast
      inCidrV4(ipInt, '240.0.0.0', 4) // Reserved / broadcast
    );
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;

    // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIp(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(v4);
        }
      }
    }

    const hextets = parseIpv6Hextets(ip);
    if (hextets) {
      const [h0, h1, h2, h3] = hextets;
      // :: and ::1 (unspecified / loopback)
      if (hextets.slice(0, 7).every((h) => h === 0) && (hextets[7] === 0 || hextets[7] === 1)) {
        return true;
      }
      // 100::/64 Discard-Only
      if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
      // 64:ff9b::/96 NAT64 well-known prefix
      if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0) return true;
      // 2001::/32 Teredo and 2001:db8::/32 Documentation
      if (h0 === 0x2001 && (h1 === 0x0000 || h1 === 0x0db8)) return true;
      // 2002::/16 6to4
      if (h0 === 0x2002) return true;
    }

    // ULA fc00::/7 (fc00..fdff), Link-local fe80::/10, Multicast ff00::/8
    const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (Number.isNaN(firstHextet)) return true;
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8
    return false;
  }

  return true;
}

const defaultResolver: DnsResolver = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
};

export function validateExternalUrlSyntax(rawUrl: string): URL {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new SsrfProtectionError('URL inválida ou vazia.');
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    throw new SsrfProtectionError('URL excede o limite de 2048 caracteres.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfProtectionError('Formato de URL inválido. Informe http:// ou https://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfProtectionError('Apenas os protocolos http e https são permitidos.');
  }

  if (parsed.username || parsed.password) {
    throw new SsrfProtectionError('Credenciais embutidas na URL não são permitidas.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new SsrfProtectionError('Domínio ausente na URL.');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa')
  ) {
    throw new SsrfProtectionError('Endereços locais ou internos não são permitidos.');
  }

  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    throw new SsrfProtectionError('Endereços IP privados, loopback ou reservados são bloqueados.');
  }

  return parsed;
}

export async function resolveAndValidateOutboundUrl(
  rawUrl: string,
  resolver: DnsResolver = defaultResolver
): Promise<{ url: URL; addresses: DnsLookupResult[] }> {
  const parsed = validateExternalUrlSyntax(rawUrl);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  const ipFamily = net.isIP(hostname);
  if (ipFamily !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new SsrfProtectionError('Endereço IP privado ou reservado bloqueado.');
    }
    return { url: parsed, addresses: [{ address: hostname, family: ipFamily }] };
  }

  let resolved: DnsLookupResult[];
  try {
    resolved = await resolver(hostname);
  } catch {
    throw new SsrfProtectionError('Não foi possível resolver o domínio informado.');
  }

  if (!resolved.length) {
    throw new SsrfProtectionError('Domínio sem registros DNS válidos.');
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new SsrfProtectionError(
        'O domínio resolve para um endereço interno ou privado bloqueado pela proteção SSRF.'
      );
    }
  }

  return { url: parsed, addresses: resolved };
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  resolver: DnsResolver = defaultResolver
): Promise<URL> {
  const { url } = await resolveAndValidateOutboundUrl(rawUrl, resolver);
  return url;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  resolver?: DnsResolver;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResponse {
  finalUrl: string;
  status: number;
  contentType: string;
  bodyText: string;
}

async function fetchWithPinnedAddresses(
  parsedUrl: URL,
  pinnedAddresses: DnsLookupResult[],
  timeoutMs: number,
  maxBytes: number
): Promise<{ status: number; location: string | null; contentType: string; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const transport = parsedUrl.protocol === 'https:' ? https : http;
    const expectedHost = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');

    const pinnedLookup: net.LookupFunction = (hostname, opts, callback) => {
      if (hostname.toLowerCase().replace(/^\[|\]$/g, '') !== expectedHost) {
        callback(new SsrfProtectionError('Tentativa de resolução para host inesperado.'), '', 4);
        return;
      }

      const preferred =
        opts.family === 4 || opts.family === 6
          ? pinnedAddresses.filter((r) => r.family === opts.family)
          : pinnedAddresses;
      const chosenList = preferred.length > 0 ? preferred : pinnedAddresses;
      const chosen = chosenList[0];

      if (!chosen || isPrivateOrReservedIp(chosen.address)) {
        callback(new SsrfProtectionError('Endereço IP bloqueado pela política de rede.'), '', 4);
        return;
      }

      if (opts.all) {
        callback(
          null,
          chosenList.map((r) => ({ address: r.address, family: r.family }))
        );
        return;
      }

      callback(null, chosen.address, chosen.family);
    };

    const req = transport.request(
      parsedUrl,
      {
        method: 'GET',
        lookup: pinnedLookup,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'HubDePlataformas-MetadataBot/1.0',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
          Connection: 'close',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLocation = res.headers.location;
        const location = Array.isArray(rawLocation) ? rawLocation[0] ?? null : rawLocation ?? null;
        const rawCt = res.headers['content-type'];
        const contentType = Array.isArray(rawCt) ? rawCt.join('; ') : rawCt ?? '';

        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location, contentType, bodyText: '' });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let finished = false;

        res.on('data', (chunk: Buffer) => {
          if (finished) return;
          totalBytes += chunk.byteLength;
          if (totalBytes > maxBytes) {
            const allowed = maxBytes - (totalBytes - chunk.byteLength);
            if (allowed > 0) {
              chunks.push(chunk.subarray(0, allowed));
            }
            finished = true;
            res.destroy();
            resolve({
              status,
              location,
              contentType,
              bodyText: Buffer.concat(chunks).toString('utf8'),
            });
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (finished) return;
          finished = true;
          resolve({
            status,
            location,
            contentType,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('error', (err) => {
          if (!finished) reject(err);
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite excedido ao consultar a URL.'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.end();
  });
}

export async function safeFetchText(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResponse> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 3;
  const resolver = options.resolver ?? defaultResolver;
  const fetchImpl = options.fetchImpl;

  let validated = await resolveAndValidateOutboundUrl(rawUrl, resolver);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const currentUrl = validated.url.toString();

    if (!fetchImpl) {
      const result = await fetchWithPinnedAddresses(
        validated.url,
        validated.addresses,
        timeoutMs,
        maxBytes
      );

      if (result.status >= 300 && result.status < 400) {
        if (!result.location) {
          throw new SsrfProtectionError('Redirecionamento inválido sem destino.');
        }
        if (hop === maxRedirects) {
          throw new SsrfProtectionError('Limite de redirecionamentos excedido.');
        }
        const nextUrl = new URL(result.location, currentUrl).toString();
        validated = await resolveAndValidateOutboundUrl(nextUrl, resolver);
        continue;
      }

      return {
        finalUrl: currentUrl,
        status: result.status,
        contentType: result.contentType,
        bodyText: result.bodyText,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'HubDePlataformas-MetadataBot/1.0',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new SsrfProtectionError('Redirecionamento inválido sem destino.');
      }
      if (hop === maxRedirects) {
        throw new SsrfProtectionError('Limite de redirecionamentos excedido.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      validated = await resolveAndValidateOutboundUrl(nextUrl, resolver);
      continue;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const reader = response.body?.getReader();
    if (!reader) {
      return {
        finalUrl: currentUrl,
        status: response.status,
        contentType,
        bodyText: '',
      };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          const allowed = maxBytes - (totalBytes - value.byteLength);
          if (allowed > 0) {
            chunks.push(value.slice(0, allowed));
          }
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const merged = Buffer.concat(chunks);
    return {
      finalUrl: currentUrl,
      status: response.status,
      contentType,
      bodyText: merged.toString('utf8'),
    };
  }

  throw new SsrfProtectionError('Falha ao seguir redirecionamentos com segurança.');
}
