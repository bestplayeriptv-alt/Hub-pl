export type WebViewNavigationDecision =
  | { action: 'ALLOW'; url: string; domain: string }
  | { action: 'BLOCK'; reason: string; scheme: string }
  | { action: 'CONFIRM_EXTERNAL'; url: string; scheme: string }
  | { action: 'DOWNLOAD_EXTERNAL'; url: string; filename: string };

const BLOCKED_SCHEMES = new Set([
  'javascript',
  'vbscript',
  'data',
  'file',
  'blob',
  'content',
  'intent',
  'android-app',
  'about',
]);

const EXTERNAL_HANDOFF_SCHEMES = new Set(['tel', 'mailto', 'sms', 'market']);

const DOWNLOADABLE_EXTENSIONS = new Set([
  '.pdf',
  '.zip',
  '.rar',
  '.7z',
  '.apk',
  '.csv',
  '.xlsx',
  '.xls',
  '.docx',
  '.doc',
  '.pptx',
  '.tar',
  '.gz',
]);

export function extractScheme(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return '';
  const candidate = trimmed.slice(0, colonIdx).toLowerCase();
  if (!/^[a-z][a-z0-9+.-]*$/.test(candidate)) return '';
  return candidate;
}

export function extractDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function isValidPlatformUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.localhost')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getDownloadFilename(parsed: URL): string | null {
  const pathname = parsed.pathname.toLowerCase();
  for (const ext of DOWNLOADABLE_EXTENSIONS) {
    if (pathname.endsWith(ext)) {
      const parts = parsed.pathname.split('/');
      return parts[parts.length - 1] || `arquivo${ext}`;
    }
  }
  return null;
}

export function validateWebViewNavigation(rawUrl: string): WebViewNavigationDecision {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { action: 'BLOCK', reason: 'Endereço vazio ou inválido.', scheme: '' };
  }

  const trimmed = rawUrl.trim();
  if (trimmed === 'about:blank') {
    return { action: 'ALLOW', url: 'about:blank', domain: '' };
  }

  const scheme = extractScheme(trimmed);
  if (!scheme) {
    return { action: 'BLOCK', reason: 'Esquema de URL ausente ou malformado.', scheme: '' };
  }

  if (BLOCKED_SCHEMES.has(scheme)) {
    return {
      action: 'BLOCK',
      reason: `Esquema "${scheme}:" bloqueado por segurança no navegador interno.`,
      scheme,
    };
  }

  if (EXTERNAL_HANDOFF_SCHEMES.has(scheme)) {
    return { action: 'CONFIRM_EXTERNAL', url: trimmed, scheme };
  }

  if (scheme !== 'http' && scheme !== 'https') {
    return {
      action: 'BLOCK',
      reason: `Protocolo não suportado no navegador interno (${scheme}:).`,
      scheme,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { action: 'BLOCK', reason: 'Formato de URL inválido.', scheme };
  }

  if (parsed.username || parsed.password) {
    return {
      action: 'BLOCK',
      reason: 'URLs com credenciais embutidas são bloqueadas.',
      scheme,
    };
  }

  const downloadFilename = getDownloadFilename(parsed);
  if (downloadFilename) {
    return {
      action: 'DOWNLOAD_EXTERNAL',
      url: parsed.toString(),
      filename: downloadFilename,
    };
  }

  return {
    action: 'ALLOW',
    url: parsed.toString(),
    domain: parsed.hostname.replace(/^www\./i, '').toLowerCase(),
  };
}

export function isLikelyWebViewBlocked(params: {
  statusCode?: number;
  description?: string;
}): boolean {
  const { statusCode, description = '' } = params;
  if (statusCode && (statusCode === 403 || statusCode === 406 || statusCode === 429)) {
    return true;
  }
  const normalized = description.toLowerCase();
  return (
    normalized.includes('x-frame') ||
    normalized.includes('frame-ancestors') ||
    normalized.includes('refused to connect') ||
    normalized.includes('err_blocked_by_response') ||
    normalized.includes('disallowed') ||
    normalized.includes('unsafe')
  );
}
