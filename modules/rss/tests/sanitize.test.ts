import { describe, expect, it } from 'vitest';
import { cleanText, safeHttpUrl } from '../server/sanitize.js';

describe('cleanText', () => {
  it('strips tags, decodes entities and collapses whitespace', () => {
    expect(cleanText('<p>Hello   <b>world</b> &amp; friends&nbsp;&hellip;</p>\n<p>Next</p>', 100)).toBe('Hello world & friends … Next');
  });

  it('drops script and style content, event handlers and javascript: links', () => {
    const out = cleanText('<script>steal()</script><style>a{}</style><img src=x onerror=alert(1)><a href="javascript:alert(2)" onclick="x()">click</a> ok', 100);
    expect(out).toBe('click ok');
  });

  it('strips escaped markup again and leaves no angle bracket', () => {
    const out = cleanText('&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;bold&lt;/b&gt; &amp;lt;i&amp;gt;', 100);
    expect(out).not.toMatch(/[<>]/);
    expect(out).not.toContain('alert');
    expect(out).toContain('bold');
  });

  it('cuts to maxLen with an ellipsis and removes control and bidi characters', () => {
    expect(cleanText('abcdefghij', 5)).toBe('abcd…');
    expect(cleanText('a\u0000b‮c​d', 20)).toBe('a b c d');
  });
});

describe('safeHttpUrl', () => {
  it('resolves relative links and keeps http(s) only', () => {
    expect(safeHttpUrl('/a/2?x=1&amp;y=2', 'https://news.example.com/feed/rss.xml')).toBe('https://news.example.com/a/2?x=1&y=2');
    expect(safeHttpUrl('ftp://x.example.com/a', 'https://news.example.com/')).toBeNull();
    expect(safeHttpUrl('javascript:alert(1)', 'https://news.example.com/')).toBeNull();
    expect(safeHttpUrl('data:text/html,<script>', 'https://news.example.com/')).toBeNull();
    expect(safeHttpUrl('https://user:pw@example.com/', 'https://news.example.com/')).toBeNull();
    expect(safeHttpUrl('', 'https://news.example.com/')).toBeNull();
  });
});
