import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeFeedBytes, parseFeed } from '../server/parse.js';

const fixture = (name: string): Buffer => readFileSync(`${import.meta.dirname}/../fixtures/${name}`);
const text = (name: string): string => decodeFeedBytes(fixture(name));
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

describe('parseFeed', () => {
  it('parses each of the three formats to exact items', () => {
    const rss = parseFeed(text('rss2.xml'), 'https://news.example.com/feeds/rss.xml');
    expect(rss.title).toBe('Example & Co News');
    expect(rss.items).toEqual([
      {
        id: sha('story-1'),
        feedTitle: 'Example & Co News',
        title: 'First story',
        link: 'https://news.example.com/a/1',
        summary: 'Hello world & friends.',
        publishedAt: '2026-11-10T08:30:00.000Z',
        imageHash: null,
        imageUrl: 'https://news.example.com/img/1.jpg',
      },
      {
        id: sha('https://news.example.com/a/2'),
        feedTitle: 'Example & Co News',
        title: 'Second story',
        link: 'https://news.example.com/a/2',
        summary: 'Plain text summary',
        publishedAt: '2026-11-09T09:00:00.000Z',
        imageHash: null,
        imageUrl: 'https://news.example.com/img/2.png',
      },
      {
        id: sha('Third story'),
        feedTitle: 'Example & Co News',
        title: 'Third story',
        link: null,
        summary: 'No date here',
        publishedAt: null,
        imageHash: null,
        imageUrl: null,
      },
    ]);

    const atom = parseFeed(text('atom.xml'), 'https://atom.example.org/feed.atom');
    expect(atom.title).toBe('Atom Example');
    expect(atom.items).toEqual([
      {
        id: sha('urn:uuid:entry-1'),
        feedTitle: 'Atom Example',
        title: 'Atom one',
        link: 'https://atom.example.org/e/1',
        summary: 'Short summary',
        publishedAt: '2026-11-10T11:00:00.000Z',
        imageHash: null,
        imageUrl: null,
      },
      {
        id: sha('urn:uuid:entry-2'),
        feedTitle: 'Atom Example',
        title: 'Atom two',
        link: 'https://atom.example.org/e/2',
        summary: 'Body & more',
        publishedAt: '2026-11-09T12:00:00.000Z',
        imageHash: null,
        imageUrl: 'https://atom.example.org/pic.jpg',
      },
    ]);

    const rdf = parseFeed(text('rdf.xml'), 'https://rdf.example.net/index.rdf');
    expect(rdf.title).toBe('RDF Example');
    expect(rdf.items).toEqual([
      {
        id: sha('https://rdf.example.net/i/1'),
        feedTitle: 'RDF Example',
        title: 'RDF item',
        link: 'https://rdf.example.net/i/1',
        summary: 'RDF description',
        publishedAt: '2026-11-08T09:00:00.000Z',
        imageHash: null,
        imageUrl: null,
      },
    ]);
  });

  it('latin1 feed decodes umlauts', () => {
    const feed = parseFeed(decodeFeedBytes(fixture('latin1.xml')), 'https://latin.example.de/feed');
    expect(feed.title).toBe('Grüße aus Köln');
    expect(feed.items[0]?.title).toBe('Ärger über Öl');
    expect(feed.items[0]?.summary).toBe('Schöne Grüße');
  });

  it('relative link resolved', () => {
    const feed = parseFeed(text('rss2.xml'), 'https://news.example.com/feeds/rss.xml');
    expect(feed.items[1]?.link).toBe('https://news.example.com/a/2');
  });

  it('ftp: link dropped', () => {
    const feed = parseFeed(text('rss2.xml'), 'https://news.example.com/feeds/rss.xml');
    expect(feed.items[2]?.link).toBeNull();
  });

  it('hostile.xml: no "<", no "javascript:", no "onerror" anywhere in output; entity bomb does not expand; only 200 items kept', () => {
    const started = Date.now();
    const feed = parseFeed(text('hostile.xml'), 'https://evil.example.com/feed');
    const json = JSON.stringify(feed);
    expect(json).not.toContain('<');
    expect(json).not.toContain('>');
    expect(json).not.toContain('javascript:');
    expect(json).not.toContain('onerror');
    expect(json).not.toContain('onclick');
    expect(json).not.toContain('steal');
    expect(json).not.toContain('root:');
    expect(json).not.toContain('lollollol');
    expect(json.length).toBeLessThan(200_000);
    expect(feed.items).toHaveLength(200);
    expect(feed.items[0]?.link).toBeNull();
    expect(feed.items[1]?.link).toBe('https://evil.example.com/ok');
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('a DOCTYPE with an external entity is refused, not resolved', () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss version="2.0"><channel><title>&x;</title></channel></rss>';
    expect(() => parseFeed(xml, 'https://x.example.com/')).toThrow(/valid XML/);
  });

  it('rejects something that is not a feed', () => {
    expect(() => parseFeed('<html><body>hi</body></html>', 'https://x.example.com/')).toThrow(/not an RSS/);
    expect(() => parseFeed('', 'https://x.example.com/')).toThrow();
  });
});
