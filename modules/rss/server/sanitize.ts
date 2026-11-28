import sanitizeHtml from 'sanitize-html';

const BLOCKS = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|table|blockquote|section|article|pre|hr)\b[^>]*>/gi;
const MAX_PASSES = 4;
const MAX_INPUT = 200_000;
// Control characters, zero-width and bidi override characters have no place in headlines.
// eslint-disable-next-line no-control-regex
const UNWANTED = new RegExp('[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]', 'g');

/** Inverse of the escaping sanitize-html applies to text: it only ever produces these five. */
function unescapeOutput(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&amp;/g, '&');
}

function stripOnce(html: string): string {
  // allowedTags [] drops every tag, with the contents of script/style/textarea/option; entities in the text are decoded by the parser.
  const escaped = sanitizeHtml(html.replace(BLOCKS, ' '), { allowedTags: [], allowedAttributes: {} });
  return unescapeOutput(escaped);
}

/**
 * Feed text to plain text: tags (and the contents of script/style) removed, entities decoded, whitespace collapsed.
 * Escaped markup ("&lt;script&gt;" in a description) is decoded and stripped again, until nothing changes. No `<` or `>`
 * survives, so the result is inert wherever it ends up. Longer than `maxLen` is cut with an ellipsis.
 */
export function cleanText(html: string, maxLen: number): string {
  let text = html.length > MAX_INPUT ? html.slice(0, MAX_INPUT) : html;
  for (let i = 0; i < MAX_PASSES; i++) {
    const next = stripOnce(text);
    if (next === text) break;
    text = next;
  }
  text = text
    .replace(/[<>]/g, ' ')
    .replace(UNWANTED, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLen) return text;
  const cut = Array.from(text).slice(0, Math.max(0, maxLen - 1)).join('').trimEnd();
  return `${cut}…`;
}

/** An `http(s)` URL resolved against `base`, or null (relative-to-nothing, other schemes, unparsable). Returned as a normalised string. */
export function safeHttpUrl(raw: string | undefined | null, base: string): string | null {
  if (!raw) return null;
  const text = cleanText(raw, 2000);
  if (!text || /\s/.test(text)) return null;
  try {
    const u = new URL(text, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}
