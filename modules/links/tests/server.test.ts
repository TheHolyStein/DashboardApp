import { describe, expect, it } from 'vitest';
import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { MAX_LINKS, settings, isAllowedUrl } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runServerContractSuite(server, { moduleDir });

const one = (url: string, icon = '') => ({ links: [{ label: 'A', url, icon, newTab: false }] });

describe('link settings schema', () => {
  it('rejects javascript: and data: URLs', () => {
    expect(settings.safeParse(one('javascript:alert(1)')).success).toBe(false);
    expect(settings.safeParse(one('JavaScript:alert(1)')).success).toBe(false);
    expect(settings.safeParse(one('data:text/html,<script>alert(1)</script>')).success).toBe(false);
    expect(settings.safeParse(one('vbscript:msgbox')).success).toBe(false);
  });

  it('rejects protocol-relative, backslash and scheme-less addresses', () => {
    for (const url of ['//evil.example', '/\\evil.example', 'example.org', 'ftp://example.org', '/with space', 'https://exa mple.org']) {
      expect(settings.safeParse(one(url)).success, url).toBe(false);
    }
  });

  it('accepts http(s) addresses and single-slash in-app paths', () => {
    for (const url of ['https://example.org/a?b=1', 'http://192.168.1.10:8080/', '/', '/network', '/calendar/week']) {
      expect(settings.safeParse(one(url)).success, url).toBe(true);
    }
    expect(isAllowedUrl('')).toBe(false);
  });

  it('accepts theme icon keys and single emoji, rejects anything else as an icon', () => {
    expect(settings.safeParse(one('/', 'link')).success).toBe(true);
    expect(settings.safeParse(one('/', '🏠')).success).toBe(true);
    expect(settings.safeParse(one('/', '🇩🇪')).success).toBe(true);
    expect(settings.safeParse(one('/', 'not-an-icon')).success).toBe(false);
    expect(settings.safeParse(one('/', '<svg onload=x>')).success).toBe(false);
  });

  it('caps the list at 40 links and defaults to an empty grid', () => {
    expect(settings.parse({})).toEqual({ links: [], layout: 'grid' });
    const full = Array.from({ length: MAX_LINKS }, (_, i) => ({ label: `L${i}`, url: '/', icon: '', newTab: false }));
    expect(settings.safeParse({ links: full }).success).toBe(true);
    expect(settings.safeParse({ links: [...full, full[0]] }).success).toBe(false);
  });
});
