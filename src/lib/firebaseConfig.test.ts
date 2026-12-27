import { describe, expect, it, vi } from 'vitest';
import { configFromHosting, ServeurInjoignable } from './firebaseConfig';

const CONFIG = { apiKey: 'k', projectId: 'p' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const html = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
const rapide = { pauses: [0, 0] };

describe('configFromHosting', () => {
  it('returns the settings at the first good answer', async () => {
    const fetcher = vi.fn(async () => json(CONFIG));
    expect(await configFromHosting({ local: false, fetcher, ...rapide })).toEqual(CONFIG);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('tries again after a network failure or a server error', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json(CONFIG));
    expect(await configFromHosting({ local: false, fetcher, ...rapide })).toEqual(CONFIG);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('never reports a deployed site as having no server', async () => {
    for (const fetcher of [vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))), vi.fn(async () => html()), vi.fn(async () => json({}))]) {
      await expect(configFromHosting({ local: false, fetcher, ...rapide })).rejects.toBeInstanceOf(ServeurInjoignable);
      expect(fetcher).toHaveBeenCalledTimes(3);
    }
  });

  it('gives up on an answer that never comes', async () => {
    const fetcher = vi.fn<typeof fetch>((_url, init) => new Promise((_ok, ko) => init!.signal!.addEventListener('abort', () => ko(init!.signal!.reason))));
    await expect(configFromHosting({ local: false, fetcher, pauses: [], timeout: 10 })).rejects.toBeInstanceOf(ServeurInjoignable);
  });

  it('returns null at once on a developer computer without Firebase', async () => {
    const fetcher = vi.fn(async () => html());
    expect(await configFromHosting({ local: true, fetcher, ...rapide })).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
