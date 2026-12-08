import {
  SsrfProtectionError,
  assertSafeOutboundUrl,
  safeFetchText,
  type DnsResolver,
} from '../security/ssrf.ts';
import { isValidSafeIconUrl } from '../validation/validators.ts';

export interface InspectedMetadata {
  url: string;
  domain: string;
  name: string;
  title: string;
  description: string;
  icon: string | null;
  reachable: boolean;
  warning: string | null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagAttr(tag: string, attrName: string): string | null {
  const regex = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = tag.match(regex);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

function extractMetaContent(html: string, keys: string[]): string | null {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const normalizedKeys = new Set(keys.map((k) => k.toLowerCase()));

  for (const tag of metaTags) {
    const nameAttr = (extractTagAttr(tag, 'name') || extractTagAttr(tag, 'property') || '').toLowerCase();
    if (normalizedKeys.has(nameAttr)) {
      const content = extractTagAttr(tag, 'content');
      if (content) return content;
    }
  }
  return null;
}

function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return null;
  const cleaned = decodeHtmlEntities(match[1]);
  return cleaned || null;
}

function extractIconHref(html: string, baseUrl: string): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  const candidates: Array<{ href: string; priority: number }> = [];

  for (const tag of linkTags) {
    const rel = (extractTagAttr(tag, 'rel') || '').toLowerCase();
    if (!rel.includes('icon')) continue;
    const href = extractTagAttr(tag, 'href');
    if (!href) continue;

    let priority = 1;
    if (rel.includes('apple-touch-icon')) priority = 3;
    else if (rel === 'icon' || rel === 'shortcut icon') priority = 2;

    try {
      const resolved = new URL(href, baseUrl).toString();
      if (isValidSafeIconUrl(resolved)) {
        candidates.push({ href: resolved, priority });
      }
    } catch {
      // ignore invalid link href
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  if (candidates[0]) return candidates[0].href;

  try {
    const origin = new URL(baseUrl).origin;
    return `${origin}/favicon.ico`;
  } catch {
    return null;
  }
}

function deriveNameFromDomain(domain: string): string {
  const label = domain.split('.')[0] || domain;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export async function inspectPlatformUrl(
  rawUrl: string,
  deps: { resolver?: DnsResolver; fetchImpl?: typeof fetch } = {}
): Promise<InspectedMetadata> {
  const validatedUrl = await assertSafeOutboundUrl(rawUrl, deps.resolver);
  const normalizedDomain = validatedUrl.hostname.replace(/^www\./i, '').toLowerCase();
  const fallbackName = deriveNameFromDomain(normalizedDomain);
  const fallbackIcon = `${validatedUrl.origin}/favicon.ico`;

  try {
    const response = await safeFetchText(validatedUrl.toString(), {
      resolver: deps.resolver,
      fetchImpl: deps.fetchImpl,
      timeoutMs: 5000,
      maxBytes: 1024 * 1024,
      maxRedirects: 3,
    });

    const finalParsed = new URL(response.finalUrl);
    const finalDomain = finalParsed.hostname.replace(/^www\./i, '').toLowerCase();
    const isHtml = response.contentType.toLowerCase().includes('text/html') || response.bodyText.includes('<html');

    if (!isHtml) {
      return {
        url: response.finalUrl,
        domain: finalDomain,
        name: deriveNameFromDomain(finalDomain),
        title: deriveNameFromDomain(finalDomain),
        description: '',
        icon: `${finalParsed.origin}/favicon.ico`,
        reachable: response.status >= 200 && response.status < 400,
        warning:
          response.status >= 400
            ? `O site respondeu com status ${response.status}. Você pode revisar os dados manualmente antes de salvar.`
            : null,
      };
    }

    const html = response.bodyText;
    const htmlTitle = extractTitle(html);
    const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
    const ogSiteName = extractMetaContent(html, ['og:site_name', 'application-name']);
    const description =
      extractMetaContent(html, ['description', 'og:description', 'twitter:description']) ?? '';
    const icon = extractIconHref(html, response.finalUrl);

    const bestTitle = (ogTitle || htmlTitle || deriveNameFromDomain(finalDomain)).slice(0, 120);
    const bestName = (ogSiteName || htmlTitle?.split(/[|\-–—·]/)[0]?.trim() || deriveNameFromDomain(finalDomain)).slice(
      0,
      80
    );

    return {
      url: response.finalUrl,
      domain: finalDomain,
      name: bestName || deriveNameFromDomain(finalDomain),
      title: bestTitle,
      description: description.slice(0, 320),
      icon,
      reachable: response.status >= 200 && response.status < 400,
      warning:
        response.status >= 400
          ? `O site retornou HTTP ${response.status}. Confira o nome e a descrição antes de confirmar.`
          : null,
    };
  } catch (error) {
    if (error instanceof SsrfProtectionError) {
      throw error;
    }

    return {
      url: validatedUrl.toString(),
      domain: normalizedDomain,
      name: fallbackName,
      title: fallbackName,
      description: '',
      icon: fallbackIcon,
      reachable: false,
      warning:
        'Não foi possível ler os metadados automaticamente (tempo limite ou bloqueio do site). Preencha ou ajuste os dados antes de salvar.',
    };
  }
}
