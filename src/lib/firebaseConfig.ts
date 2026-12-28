import type { FirebaseOptions } from 'firebase/app';

/** Served automatically by Firebase Hosting, on the live site and on every preview. */
const URL_CONFIG = '/__/firebase/init.json';

/** The site has a server, but it could not be reached: worth trying again. */
export class ServeurInjoignable extends Error {
  constructor() {
    super('Connexion au serveur impossible. Vérifiez votre connexion internet, puis réessayez.');
    this.name = 'ServeurInjoignable';
  }
}

interface Options {
  /** True on a developer's computer, where having no Firebase is normal. */
  local: boolean;
  fetcher?: typeof fetch;
  /** Waiting time before each new attempt, in ms. */
  pauses?: number[];
  /** Longest wait for one answer, in ms. */
  timeout?: number;
}

/**
 * Reads the Firebase settings from the hosting. Returns null only on a
 * developer's computer without Firebase. On a deployed site a failure is a
 * network problem: it is retried, then thrown, so that it is never mistaken for
 * "no server" (which would offer the local mode and keep the data in the browser).
 */
export async function configFromHosting({ local, fetcher = fetch, pauses = [400, 1200], timeout = 8000 }: Options): Promise<FirebaseOptions | null> {
  for (let essai = 0; ; essai++) {
    try {
      const res = await fetcher(URL_CONFIG, { cache: 'no-store', signal: AbortSignal.timeout(timeout) });
      if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
        const json = (await res.json()) as FirebaseOptions;
        if (json.apiKey && json.projectId) return json;
      }
    } catch {
      // No network, too slow, or unreadable answer: same treatment as a bad answer.
    }
    if (local) return null;
    if (essai >= pauses.length) throw new ServeurInjoignable();
    await new Promise((resolve) => setTimeout(resolve, pauses[essai]));
  }
}
