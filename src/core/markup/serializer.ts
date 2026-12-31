import type { MarkupToken } from './parser';

/** Escape literal `{{` sequences so they survive round-tripping through bodyMarkup. */
export function escapeLiteralBraces(text: string): string {
  return text.replace(/\{\{/g, '\\{{');
}

/** Escape literal `{{` and `[^` sequences in plain text tokens. */
export function escapeLiteralText(text: string): string {
  return escapeLiteralBraces(text).replace(/\[\^/g, '\\[^');
}

/** Serialize typed markup tokens back into canonical {{surface|id}} / [^id] bodyMarkup. */
export function serializeBodyMarkup(tokens: readonly MarkupToken[]): string {
  let out = '';
  for (const token of tokens) {
    if (token.type === 'text') {
      out += escapeLiteralText(token.value);
    } else if (token.type === 'noteCitation') {
      out += `[^${token.citationId}]`;
    } else {
      out += `{{${escapeLiteralBraces(token.surface)}|${token.annotationId}}}`;
    }
  }
  return out;
}
