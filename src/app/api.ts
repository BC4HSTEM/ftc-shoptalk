import type { ResolvedConfig } from '../shared/config/schema';
import type { Role, RosterPerson } from '../shared/roster';
import type { Area } from '../shared/access';
import type { Overlap, QuestKind, QuestRole, QuestStatus, TaskStatus } from '../shared/quest';
import type { QuestEvent } from '../shared/questEvents';
import type { MemberProfile as MP, LeaveReason as LR } from '../shared/members';
import type { AlumniPerson as AP, AlumniStatus as AS, ItemInput as II } from '../shared/alumni';
import type { Suggestion } from '../shared/questplan';
import type { TeamSummary } from '../shared/teams';
import type { Kit, TeamForm } from '../shared/kits';

export type PublicConfig = Pick<ResolvedConfig, 'team' | 'process' | 'robots' | 'subsystems' | 'timers' | 'capture'> & {
  /** FLL Challenge: the season's missions (missing in a config saved before teams existed). */
  missions?: ResolvedConfig['missions'];
  /** ShopTalk Quest settings; missing in a config saved on the phone before Quest existed. */
  quest?: ResolvedConfig['quest'];
  photoStorage: boolean;
  joinCodeSet: boolean;
  /** Whisper model for on-device transcription, or null when the team transcribes another way. */
  speechModel: string | null;
  /** True when the team allows AI PARTY drafts ("Sort into PARTY with AI"). */
  aiDrafts?: boolean;
  /** What this team uses (missing in a config saved before teams existed: everything on). */
  features?: { quests: boolean; gameWatch: boolean };
  /** The kit's words for what a note is filed under (src/shared/kits.ts). */
  words?: { robots: string; robot: string; topics: string; topic: string };
  /** FLL teams: FIRST's newest Challenge Updates PDF; isNew for three weeks after it changes. */
  challengeUpdates?: { url: string; updated: string; isNew: boolean } | null;
  team: ResolvedConfig['team'] & { id?: string; logo?: string | null };
};
export type { TeamSummary };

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
  /** The team this device joined. */
  team?: TeamSummary | null;
  role: 'member' | 'mentor' | null;
  /** A program admin (mentor PIN): adds and edits teams, sees every team. */
  admin?: boolean;
  mentorUntil: string | null;
  /** Mentor areas this phone may use: all for a mentor, the ticked ones after a personal PIN (src/shared/access.ts). */
  areas: Area[];
  accessUntil: string | null;
  accessName: string | null;
  /** Who is at the keyboard: the person whose own PIN is on (null for the mentor PIN or no PIN). */
  person?: { id: number; name: string } | null;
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
    return { joined: localStorage.getItem(JOINED_KEY) === '1', role: null, mentorUntil: null, areas: [], accessUntil: null, accessName: null, person: null };
  }
}
export const joinTeam = async (code: string, team?: string) => {
  await api('/api/join', { body: team ? { code, team } : { code } });
  localStorage.setItem(JOINED_KEY, '1');
  forgetTeamCopies();
};

// ---------------------------------------------------------------- teams (docs/teams.md)

/** Active teams, for the team picker on a new device. */
export const fetchTeams = () => api<{ teams: TeamSummary[] }>('/api/teams').then((r) => r.teams);
/** Copies of one team's settings, roster and picked name kept on the phone: dropped when the device changes team. */
export function forgetTeamCopies() {
  for (const k of [CONFIG_KEY, ROSTER_KEY, AUTHOR_KEY]) localStorage.removeItem(k);
}
/** Program admins: work on another team from this device. */
export async function switchTeam(team: string) {
  const r = await api<{ team: TeamSummary }>('/api/team', { body: { team } });
  forgetTeamCopies();
  return r.team;
}
export type AdminTeam = TeamSummary & { active: boolean; editable: boolean; form: TeamForm };
export const adminTeams = () => api<{ teams: AdminTeam[] }>('/api/admin/teams').then((r) => r.teams);
export const createTeam = (name: string, kit: Kit, id?: string) =>
  api<{ team: AdminTeam }>('/api/admin/teams', { body: id ? { name, kit, id } : { name, kit } }).then((r) => r.team);
export const saveTeam = (id: string, form: TeamForm) => api<{ team: AdminTeam }>(`/api/admin/teams/${id}`, { method: 'PUT', body: form }).then((r) => r.team);
export const setTeamActive = (id: string, active: boolean) => api(`/api/admin/teams/${id}`, { method: 'PATCH', body: { active } });
export async function uploadTeamLogo(id: string, file: File) {
  const r = await fetch(`/api/admin/teams/${id}/logo`, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
  const body = (await r.json().catch(() => ({}))) as { error?: string; logo?: string };
  if (!r.ok) throw { status: r.status, message: body.error ?? `HTTP ${r.status}` } satisfies ApiError;
  return body.logo!;
}
export const removeTeamLogo = (id: string) => api(`/api/admin/teams/${id}/logo`, { method: 'DELETE' });
export const unlockMentor = (pin: string) => api<{ mentorUntil: string | null; accessUntil: string | null }>('/api/mentor', { body: { pin } });
/** A student signs in: name, then PIN. needNewPin: it was the starting PIN; send it again with their own as newPin. */
export const signInPerson = (personId: number, pin: string, newPin?: string) =>
  api<{ needNewPin: boolean; accessUntil?: string }>('/api/signin', { body: newPin ? { personId, pin, newPin } : { personId, pin } });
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

export type AdminPerson = RosterPerson & { hasPin: boolean; areas: Area[]; githubLogin: string | null; aiConsent: boolean };
export type PhoneSession = {
  id: string; label: string | null; createdAt: string; lastSeen: string; mentorUntil: string | null;
  accessUntil: string | null; accessName: string | null; current: boolean;
};

/** Mentors: a new PIN of their own for a mentor on this team's roster, shown once. */
export const giveMentorPin = (id: number) => api<{ name: string; pin: string }>(`/api/admin/roster/${id}/mentor-pin`, { method: 'POST' });
export const adminRoster = () => api<{ people: AdminPerson[] }>('/api/admin/roster').then((r) => r.people);
export const addPerson = (name: string, role: Role) => api<{ person: AdminPerson }>('/api/admin/roster', { body: { name, role } });
export const updatePerson = (id: number, patch: Partial<Pick<AdminPerson, 'name' | 'role' | 'active' | 'areas' | 'aiConsent'>> & { githubLogin?: string }) =>
  api<{ person: AdminPerson }>(`/api/admin/roster/${id}`, { method: 'PATCH', body: patch });
/** Back to the team's starting PIN: they choose a new one next time they sign in. */
export const resetPersonPin = (id: number) => api(`/api/admin/roster/${id}/pin`, { method: 'DELETE' });
/** Whether the team's starting PIN is set (the PIN itself is never sent back). */
export const startingPinSet = () => api<{ set: boolean }>('/api/admin/starting-pin').then((r) => r.set);
export const setStartingPin = (pin: string) => api('/api/admin/starting-pin', { method: 'PUT', body: { pin } });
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

// ---------------------------------------------------------------- ShopTalk Quest (docs/quest.md)

export type QuestMember = { personId: number; name: string; role: QuestRole };
export type Quest = {
  id: number; kind: QuestKind; status: QuestStatus; robotId: string; title: string; slug: string;
  problem: string; plan: string | null; doneWhen: string; ownerId: number | null; ownerName: string | null;
  seriesId: number | null; seriesOrder: number | null; deadline: string | null; reviewNote: string | null;
  members: QuestMember[];
};
export type QuestCard = Quest & { taskCount: number; tasksDone: number };
export type QuestTask = {
  id: number; questId: number; title: string; slug: string; details: string | null; files: string[];
  coderId: number | null; coderName: string | null; status: TaskStatus; branch: string;
};
export type QuestDetail = {
  quest: Quest & { mayMergeToTeam: boolean };
  branches: { base: string; quest: string };
  tasks: QuestTask[];
  overlaps: Overlap[];
  /** What GitHub saw on the quest's branches, newest first (Q2). */
  events: QuestEvent[];
};
export type NewQuestInput = { kind: QuestKind; robotId: string; title: string; problem: string; plan?: string; doneWhen: string };

export const listQuests = (robot?: string, status?: QuestStatus) => {
  const q = new URLSearchParams();
  if (robot) q.set('robot', robot);
  if (status) q.set('status', status);
  return api<{ quests: QuestCard[] }>(`/api/quests${q.size ? `?${q}` : ''}`).then((r) => r.quests);
};
export const getQuest = (id: number) => api<QuestDetail>(`/api/quests/${id}`);
export const createQuest = (q: NewQuestInput) => api<{ id: number; branch: string; status: QuestStatus }>('/api/quests', { body: q });
export const editQuest = (id: number, patch: Partial<Pick<Quest, 'title' | 'problem' | 'doneWhen'>> & { plan?: string }) =>
  api(`/api/quests/${id}`, { method: 'PATCH', body: patch });
export const proposeQuest = (id: number) => api(`/api/quests/${id}/propose`, { method: 'POST', body: {} });
export const joinQuest = (id: number, role: QuestRole) => api(`/api/quests/${id}/members`, { body: { role } });
export const leaveQuest = (id: number, role: QuestRole) => api(`/api/quests/${id}/members/${role}`, { method: 'DELETE' });
export const addTask = (id: number, t: { title: string; details?: string; files: string[] }) => api(`/api/quests/${id}/tasks`, { body: t });
export const planQuest = (id: number) => api<{ tasks: Suggestion[]; mentorTips?: string }>(`/api/quests/${id}/plan`, { body: {} });
export const editTask = (id: number, taskId: number, patch: Partial<Pick<QuestTask, 'title' | 'files' | 'status'>> & { details?: string }) =>
  api(`/api/quests/${id}/tasks/${taskId}`, { method: 'PATCH', body: patch });
export const claimTask = (id: number, taskId: number) => api<{ branch: string; base: string }>(`/api/quests/${id}/tasks/${taskId}/claim`, { method: 'POST', body: {} });
export const releaseTask = (id: number, taskId: number) => api(`/api/quests/${id}/tasks/${taskId}/claim`, { method: 'DELETE' });
export const reviewQuest = (id: number, decision: 'approve' | 'decline', note?: string) => api(`/api/admin/quests/${id}/review`, { body: { decision, note } });
export const setQuestStatus = (id: number, status: 'open' | 'done' | 'archived') => api(`/api/admin/quests/${id}`, { method: 'PATCH', body: { status } });

// ---------------------------------------------------------------- alumni (docs/alumni.md)

export type { AlumniItem, AlumniPerson, AlumniStatus, ItemInput } from '../shared/alumni';
type PersonReply = { person: AP };

export const alumniMe = () => api<{ codeSet: boolean; person: AP | null }>('/api/alumni/me');
export const alumniStart = (b: { code: string; name: string; gradYear: number | null; pin: string }) => api<PersonReply>('/api/alumni/start', { body: b });
export const alumniSignIn = (name: string, pin: string) => api<PersonReply>('/api/alumni/signin', { body: { name, pin } });
export const alumniSignOut = () => api('/api/alumni/signout', { method: 'POST' });
export const alumniSaveProfile = (patch: Partial<Pick<AP, 'name' | 'gradYear' | 'teamYears' | 'fllYears' | 'seasons' | 'teamRoles' | 'message'>>) =>
  api<PersonReply>('/api/alumni/me', { method: 'PATCH', body: patch });
export const alumniAddItem = (item: II) => api<PersonReply>('/api/alumni/me/items', { body: item });
export const alumniEditItem = (id: number, patch: Partial<Omit<II, 'kind'>>) => api<PersonReply>(`/api/alumni/me/items/${id}`, { method: 'PATCH', body: patch });
export const alumniRemoveItem = (id: number) => api<PersonReply>(`/api/alumni/me/items/${id}`, { method: 'DELETE' });
export const alumniChangePin = (current: string, next: string) => api('/api/alumni/me/pin', { body: { current, next } });
export const alumniBoard = () => api<{ people: AP[]; meId: number | null; mine: AP | null }>('/api/alumni/board');
export const adminAlumni = () => api<{ people: AP[] }>('/api/admin/alumni').then((r) => r.people);
export const adminSetAlumniStatus = (id: number, status: AS) => api(`/api/admin/alumni/${id}`, { method: 'PATCH', body: { status } });
export const adminAlumniPin = (id: number) => api<{ pin: string }>(`/api/admin/alumni/${id}/pin`, { body: {} }).then((r) => r.pin);
export const adminRemoveAlumniItem = (id: number) => api(`/api/admin/alumni/items/${id}`, { method: 'DELETE' });
export const adminRemoveAlumni = (id: number) => api(`/api/admin/alumni/${id}`, { method: 'DELETE' });
/** Uploads a picture (already shrunk on the phone) as the signed-in alumnus's own. */
export async function alumniUploadPhoto(photo: Blob): Promise<PersonReply> {
  let r: Response;
  try {
    r = await fetch('/api/alumni/me/photo', { method: 'PUT', headers: { 'content-type': photo.type || 'image/jpeg' }, body: photo });
  } catch {
    throw { status: 0, message: 'No connection. Try again when you have signal.' } satisfies ApiError;
  }
  const body = (await r.json().catch(() => ({}))) as PersonReply & { error?: string };
  if (!r.ok) throw { status: r.status, message: body.error ?? `HTTP ${r.status}` } satisfies ApiError;
  return body;
}
export const alumniRemovePhoto = () => api<PersonReply>('/api/alumni/me/photo', { method: 'DELETE' });
export const adminAlumniPhotoOk = (id: number, ok: boolean) => api(`/api/admin/alumni/${id}/photo`, { method: 'PATCH', body: { ok } });
export const adminRemoveAlumniPhoto = (id: number) => api(`/api/admin/alumni/${id}/photo`, { method: 'DELETE' });

// ---------------------------------------------------------------- team member profiles (docs/team.md)

export type { MemberItem, MemberProfile, LeaveReason } from '../shared/members';
type ProfileReply = { profile: MP };

export const membersBoard = () => api<{ people: MP[]; mine: MP | null }>('/api/members');
export const memberMe = () => api<ProfileReply>('/api/members/me').then((r) => r.profile);
export const memberSave = (patch: Partial<Pick<MP, 'teamRole' | 'seasons' | 'fllYears' | 'futurePlans'>>) => api<ProfileReply>('/api/members/me', { method: 'PATCH', body: patch });
export const memberAddItem = (item: { title: string; detail: string | null }) => api<ProfileReply>('/api/members/me/items', { body: item });
export const memberEditItem = (id: number, item: { title?: string; detail?: string | null }) => api<ProfileReply>(`/api/members/me/items/${id}`, { method: 'PATCH', body: item });
export const memberRemoveItem = (id: number) => api<ProfileReply>(`/api/members/me/items/${id}`, { method: 'DELETE' });
export async function memberUploadPhoto(photo: Blob): Promise<ProfileReply> {
  let r: Response;
  try {
    r = await fetch('/api/members/me/photo', { method: 'PUT', headers: { 'content-type': photo.type || 'image/jpeg' }, body: photo });
  } catch {
    throw { status: 0, message: 'No connection. Try again when you have signal.' } satisfies ApiError;
  }
  const body = (await r.json().catch(() => ({}))) as ProfileReply & { error?: string };
  if (!r.ok) throw { status: r.status, message: body.error ?? `HTTP ${r.status}` } satisfies ApiError;
  return body;
}
export const memberRemovePhoto = () => api<ProfileReply>('/api/members/me/photo', { method: 'DELETE' });
export const adminMembers = () => api<{ people: MP[] }>('/api/admin/members').then((r) => r.people);
export const adminSetMemberStatus = (id: number, status: 'shown' | 'hidden' | 'pending') => api(`/api/admin/members/${id}`, { method: 'PATCH', body: { status } });
export const adminMemberPhotoOk = (id: number, ok: boolean) => api(`/api/admin/members/${id}/photo`, { method: 'PATCH', body: { ok } });
export const adminRemoveMemberPhoto = (id: number) => api(`/api/admin/members/${id}/photo`, { method: 'DELETE' });
export const adminMoveToAlumni = (id: number, reason: LR, gradYear: number | null) =>
  api<{ alumniId: number; name: string; pin: string }>(`/api/admin/members/${id}/to-alumni`, { body: { reason, gradYear } });

// ---------------------------------------------------------------- team points (docs/points.md)

export const myPoints = () => api<MyPointsReply>('/api/points/me');
export const teamPoints = () => api<TeamPointsReply>('/api/points/team');
type MyPointsReply = import('../shared/points').MyPoints;
type TeamPointsReply = import('../shared/points').TeamPoints;
