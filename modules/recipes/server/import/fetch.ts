import { DashError, type HostServices } from '@dash/contract';

/** Downloads the recipe page. Guard refusals (`forbidden`) pass through; every other failure becomes `upstream` (502). */
export async function fetchPage(host: HostServices, url: string): Promise<string> {
  try {
    const res = await host.http.fetch<string>(url, { as: 'text', maxBytes: 3_000_000, timeoutMs: 15_000, rule: 'publicUrl', headers: { Accept: 'text/html,application/xhtml+xml' } });
    if (res.status < 200 || res.status >= 300) throw new DashError('upstream', `the page answered ${res.status}`);
    const type = Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1];
    if (type && !/html|xml/i.test(type)) throw new DashError('invalid', 'the page is not HTML', { reason: 'not-html' });
    if (typeof res.data !== 'string') throw new DashError('upstream', 'the page is not text');
    return res.data;
  } catch (err) {
    if (err instanceof DashError) throw err;
    throw new DashError('upstream', 'the page could not be fetched');
  }
}
