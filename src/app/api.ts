import type { ResolvedConfig } from '../shared/config/schema';
import type { Role, RosterPerson } from '../shared/roster';
import type { Area } from '../shared/access';

export type PublicConfig = Pick<ResolvedConfig, 'team' | 'process' | 'robots' | 'subsystems' | 'timers' | 'capture'> & {
  photoStorage: boolean;
  joinCodeSet: boolean;
  /** Whisper model for on-device transcription, or null when the team transcribes another way. */
  speechModel: string | null;
  /** True when the team allows AI PARTY drafts ("Sort into PARTY with AI"). */
  aiDrafts?: boolean;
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

// ---------------------------------------------------------------- calling the server

export type ApiError = { status: number; message: string };

/** JSON request to the Worker. Throws ApiError with the server's own message when it says no. */
export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw { status: 0, message: 'No connection. Try again when you have signal.' } satisfies ApiError;
  }
  const body = (await r.json().catch(() => ({}))) as { error?: string; errors?: string[] };
  if (!r.ok) throw { status: r.status, message: body.error ?? body.errors?.join('; ') ?? `HTTP ${r.status}` } satisfies ApiError;
  return body as T;
}
export const errorText = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e));

// ---------------------------------------------------------------- sign-in

export type Me = {
  joined: boolean;
  role: 'member' | 'mentor' | null;
  mentorUntil: string | null;
  /** Mentor areas this phone may use: all for a mentor, the ticked ones after a personal PIN (src/shared/access.ts). */
  areas: Area[];
  accessUntil: string | null;
  accessName: string | null;
};
/** Whether this phone may use a mentor area. */
export const can = (me: Me, area: Area) => me.role === 'mentor' || (me.areas ?? []).includes(area);
const JOINED_KEY = 'shoptalk.joined';

/**
 * Whether this phone has joined. Offline, trust the last answer, so a joined phone can still
 * record at a competition with no signal (captures wait in the queue).
 */
export async function fetchMe(): Promise<Me> {
  try {
    const me = await api<Me>('/api/me');
    localStorage.setItem(JOINED_KEY, me.joined ? '1' : '');
    return me;
  } catch {
    return { joined: localStorage.getItem(JOINED_KEY) === '1', role: null, mentorUntil: null, areas: [], accessUntil: null, accessName: null };
  }
}
export const joinTeam = async (code: string) => {
  await api('/api/join', { body: { code } });
  localStorage.setItem(JOINED_KEY, '1');
};
export const unlockMentor = (pin: string) => api<{ mentorUntil: string | null; accessUntil: string | null }>('/api/mentor', { body: { pin } });
export const lockMentor = () => api('/api/mentor', { method: 'DELETE' });
export async function signOut() {
  await api('/api/signout', { method: 'POST' });
  localStorage.removeItem(JOINED_KEY);
  localStorage.removeItem(AUTHOR_KEY);
}

// ---------------------------------------------------------------- roster and who's talking

export type Person = Pick<RosterPerson, 'id' | 'name' | 'role'>;
const ROSTER_KEY = 'shoptalk.roster';
const AUTHOR_KEY = 'shoptalk.author';

/** Active roster names; the last copy is kept on the phone for offline use. */
export async function fetchRoster(): Promise<Person[]> {
  try {
    const { people } = await api<{ people: Person[] }>('/api/roster');
    localStorage.setItem(ROSTER_KEY, JSON.stringify(people));
    return people;
  } catch (e) {
    const cached = localStorage.getItem(ROSTER_KEY);
    if (cached) return JSON.parse(cached) as Person[];
    throw e;
  }
}

/** The person picked on this phone, as { id, name }. */
export function getAuthor(): Person | null {
  try {
    const p = JSON.parse(localStorage.getItem(AUTHOR_KEY) ?? 'null') as Person | null;
    return p && typeof p.id === 'number' ? p : null; // ignores names saved before sign-in existed
  } catch {
    return null;
  }
}
export const setAuthor = (p: Person | null) => (p ? localStorage.setItem(AUTHOR_KEY, JSON.stringify(p)) : localStorage.removeItem(AUTHOR_KEY));

// ---------------------------------------------------------------- mentors

export type AdminPerson = RosterPerson & { hasPin: boolean; areas: Area[] };
export type PhoneSession = {
  id: string; label: string | null; createdAt: string; lastSeen: string; mentorUntil: string | null;
  accessUntil: string | null; accessName: string | null; current: boolean;
};

export const adminRoster = () => api<{ people: AdminPerson[] }>('/api/admin/roster').then((r) => r.people);
export const addPerson = (name: string, role: Role) => api<{ person: AdminPerson }>('/api/admin/roster', { body: { name, role } });
export const updatePerson = (id: number, patch: Partial<Pick<AdminPerson, 'name' | 'role' | 'active' | 'areas'>>) =>
  api<{ person: AdminPerson }>(`/api/admin/roster/${id}`, { method: 'PATCH', body: patch });
/** A new personal PIN, shown once. */
export const newPersonPin = (id: number) => api<{ pin: string }>(`/api/admin/roster/${id}/pin`, { method: 'POST' }).then((r) => r.pin);
export const removePersonPin = (id: number) => api(`/api/admin/roster/${id}/pin`, { method: 'DELETE' });
export const adminSessions = () => api<{ sessions: PhoneSession[] }>('/api/admin/sessions').then((r) => r.sessions);
export const endSession = (id: string) => api(`/api/admin/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

// ---------------------------------------------------------------- Game Watch

export type GameChangeRow = import('../shared/gamewatch').GameChange & { id: number; foundAt: string };
export type GameDocument = { path: string; url: string; title: string; group: string; version: string; updated: string | null };
export type GameWatch = {
  watching: string | null;
  state: { checkedAt: string; ok: boolean; error: string | null; itemCount: number } | null;
  changes: GameChangeRow[];
  documents: GameDocument[];
};
const GAME_SEEN_KEY = 'shoptalk.gameSeenAt';
/** When this phone last opened the Game screen; a fresh phone starts two weeks back. */
export const gameSeenAt = () => localStorage.getItem(GAME_SEEN_KEY) ?? new Date(Date.now() - 14 * 864e5).toISOString();
export const markGameSeen = () => localStorage.setItem(GAME_SEEN_KEY, new Date().toISOString());
