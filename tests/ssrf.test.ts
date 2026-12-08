import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SsrfProtectionError,
  assertSafeOutboundUrl,
  isPrivateOrReservedIp,
  safeFetchText,
  validateExternalUrlSyntax,
} from '../src/server/security/ssrf.ts';

test('bloqueia IPs privados, loopback, link-local e IPv4-mapped IPv6', () => {
  const blockedIps = [
    '127.0.0.1',
    '127.0.1.1',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ];

  for (const ip of blockedIps) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Esperava bloqueio para IP ${ip}`);
  }

  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);
});

test('rejeita esquemas perigosos e hosts internos na validação sintática de URL', () => {
  const invalidUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'http://localhost:3000',
    'http://api.localhost/test',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://127.0.0.1:8080/admin',
    'http://169.254.169.254/latest/meta-data/',
    'https://user:pass@example.com/',
    'http://[::1]:3000/',
  ];

  for (const url of invalidUrls) {
    assert.throws(
      () => validateExternalUrlSyntax(url),
      SsrfProtectionError,
      `Esperava SsrfProtectionError para ${url}`
    );
  }
});

test('bloqueia DNS rebinding que resolve domínio público para IP privado', async () => {
  await assert.rejects(
    () =>
      assertSafeOutboundUrl('https://evil-rebind.example.com', async () => [
        { address: '10.0.0.42', family: 4 },
      ]),
    SsrfProtectionError
  );
});

test('bloqueia redirecionamento HTTP para endereço interno', async () => {
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
  const mockFetch: typeof fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1:3000/api/admin/users' },
    });

  await assert.rejects(
    () =>
      safeFetchText('https://example.com', {
        resolver: publicDns,
        fetchImpl: mockFetch,
      }),
    SsrfProtectionError
  );
});
