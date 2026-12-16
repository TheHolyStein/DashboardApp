// Plain-text helpers for remote strings. Output is only ever rendered as text, never as HTML.

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', deg: '°', copy: '©', reg: '®',
  trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', times: '×', divide: '÷', plusmn: '±', frac12: '½',
  pi: 'π', Pi: 'Π', Omega: 'Ω', omega: 'ω', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', mu: 'μ',
  eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', Auml: 'Ä', ouml: 'ö',
  Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', szlig: 'ß', ntilde: 'ñ', Ntilde: 'Ñ', ccedil: 'ç', iacute: 'í', oacute: 'ó',
  uacute: 'ú', ecirc: 'ê', icirc: 'î', ocirc: 'ô', ucirc: 'û', euml: 'ë', iuml: 'ï', aring: 'å', Aring: 'Å',
  oslash: 'ø', aelig: 'æ', AElig: 'Æ', middot: '·', bull: '•', sect: '§', para: '¶', iexcl: '¡', iquest: '¿',
};

function codePoint(n: number): string {
  if (!Number.isInteger(n) || n < 0x20 || n > 0x10ffff || (n >= 0x7f && n < 0xa0) || (n >= 0xd800 && n < 0xe000)) return '';
  return String.fromCodePoint(n);
}

/** Decodes named and numeric HTML entities in ONE pass (so `&amp;lt;` becomes `&lt;`, not `<`); unknown names stay as written. */
export function decodeEntities(input: string): string {
  return input.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,9}));/g, (whole, dec?: string, hex?: string, name?: string) => {
    if (dec !== undefined) return codePoint(Number.parseInt(dec, 10));
    if (hex !== undefined) return codePoint(Number.parseInt(hex, 16));
    return name !== undefined ? (NAMED[name] ?? whole) : whole;
  });
}

/** Decode entities, drop control characters, collapse whitespace, cap length with an ellipsis. */
export function plain(input: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const s = decodeEntities(input).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : s;
}
