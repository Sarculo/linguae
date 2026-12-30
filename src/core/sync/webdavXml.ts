import type { RemoteEntry } from './types';

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function extractFirstTagText(xml: string, localName: string): string | undefined {
  const re = new RegExp(
    `<(?:[A-Za-z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?${localName}>`,
    'i',
  );
  const match = re.exec(xml);
  if (!match || match[1] === undefined) {
    return undefined;
  }
  const value = decodeXmlEntities(match[1].trim());
  return value.length > 0 ? value : undefined;
}

function hasCollectionTag(xml: string): boolean {
  const re = /<(?:[A-Za-z0-9_-]+:)?collection(?:\s[^>]*)?\/?>/i;
  return re.test(xml);
}

function extractNameFromHref(href: string): string {
  let pathname = href;
  try {
    if (/^https?:\/\//i.test(href)) {
      pathname = new URL(href).pathname;
    }
  } catch {
    pathname = href;
  }
  const stripped = pathname.replace(/\/+$/, '');
  const idx = stripped.lastIndexOf('/');
  const rawName = idx === -1 ? stripped : stripped.slice(idx + 1);
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
}

/**
 * Pure TypeScript WebDAV XML multistatus parser (zero DOM dependency).
 * Handles arbitrary XML namespace prefixes (D:, d:, dav:, or none).
 */
export function parseMultistatusXml(xml: string): RemoteEntry[] {
  const entries: RemoteEntry[] = [];
  const responseRe =
    /<(?:[A-Za-z0-9_-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?response>/gi;

  let match: RegExpExecArray | null = responseRe.exec(xml);
  while (match !== null) {
    const block = match[1] ?? '';
    const href = extractFirstTagText(block, 'href');
    if (href) {
      const etag = extractFirstTagText(block, 'getetag');
      const lastModified = extractFirstTagText(block, 'getlastmodified');
      const lenStr = extractFirstTagText(block, 'getcontentlength');
      const contentLength =
        lenStr !== undefined && /^\d+$/.test(lenStr) ? Number.parseInt(lenStr, 10) : undefined;
      const isCollection = hasCollectionTag(block) || href.endsWith('/');
      const name = extractNameFromHref(href);

      const entry: RemoteEntry = {
        href,
        name,
        isCollection,
      };
      if (etag !== undefined) {
        entry.etag = etag;
      }
      if (lastModified !== undefined) {
        entry.lastModified = lastModified;
      }
      if (contentLength !== undefined) {
        entry.contentLength = contentLength;
      }
      entries.push(entry);
    }
    match = responseRe.exec(xml);
  }

  return entries;
}
