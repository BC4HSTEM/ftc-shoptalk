import type { ResolvedConfig } from '../shared/config/schema';

export type PublicConfig = Pick<ResolvedConfig, 'team' | 'process' | 'robots' | 'subsystems' | 'timers' | 'capture'> & {
  photoStorage: boolean;
};

const CONFIG_KEY = 'shoptalk.config';

/** Team config: from the network when possible, otherwise the last copy saved on this phone. */
export async function fetchConfig(): Promise<PublicConfig> {
  try {
    const r = await fetch('/api/config');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const config = (await r.json()) as PublicConfig;
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    return config;
  } catch (e) {
    const cached = localStorage.getItem(CONFIG_KEY);
    if (cached) return JSON.parse(cached) as PublicConfig;
    throw e;
  }
}

const AUTHOR_KEY = 'shoptalk.author';
export const getAuthor = () => localStorage.getItem(AUTHOR_KEY) ?? '';
export const setAuthor = (name: string) => localStorage.setItem(AUTHOR_KEY, name.trim());
