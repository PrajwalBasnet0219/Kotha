import { getDb, getUiSettings, isOwnerEmail, mutate, setUiSetting, uid, withActivity, type Activity, type ProjectRecord, type UserRecord } from './store';
import { getTheme, setTheme } from './theme';
import { MUSIC_MUTE_EVENT, MUSIC_VOLUME_KEY, readMusicMuted, writeMusicMuted } from './music';
import { soundEnabled, setSoundEnabled } from './sound';
import { readDesignDefaults, writeDesignDefaults } from '../blueprint/designDefaults';
import { readOpeningTypes, replaceOpeningTypes, type CustomOpeningType } from './openingTypes';
import type { Roof } from '../blueprint/types';
import { polygonArea } from '../blueprint/geometry';
import { readAccessToken, writeAccessToken } from './tokenStore';

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(/\/$/, '');
const SESSION_KEY = 'kotha:session';
const BLUEPRINT_PREFIX = 'kotha:blueprint:';

type ServerProject = ProjectRecord & { projectId?: string; blueprint?: unknown };
type ServerUser = Partial<UserRecord> & { id: string; name: string; email?: string };
type SyncPayload = { projects?: ServerProject[]; users?: ServerUser[]; activity?: Activity[] };
type ApiBody<T> = { data?: T; error?: { message?: string } };

let started = false;
let pushTimer: number | null = null;
let syncTimer: number | null = null;
let pushing = false;
let queued = false;
let applyingRemote = false;
let syncEtag = '';
let syncEtagUser = '';
let syncPushFailed = false;
let syncFailures = 0;
let nextSyncRetryAt = 0;

const SYNCED_IDS_KEY = 'kotha:synced-project-ids';

/** Server-acknowledged ids; only these may be pruned by an authoritative pull. */
function readSyncedIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SYNCED_IDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeSyncedIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    /* Best-effort; keeping local plans is safer. */
  }
}

function accessToken(): string { return readAccessToken(); }

function readSavedSession(): { userId?: string; exp?: number } | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY) ?? window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as { userId?: string; exp?: number }) : null;
  } catch {
    return null;
  }
}

function sessionUserId(): string { return readSavedSession()?.userId ?? ''; }

export async function refreshAccessToken(): Promise<string> {
  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (!response.ok) return '';
    const body = (await response.json().catch(() => null)) as { data?: { accessToken?: string } } | null;
    const token = body?.data?.accessToken ?? '';
    writeAccessToken(token || null);
    return token;
  } catch {
    return '';
  }
}

async function tokenOrRefresh(): Promise<string> {
  if (accessToken()) return accessToken();
  // Skip refresh probe for public visitors.
  if (!sessionUserId()) return '';
  return refreshAccessToken();
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T | null> {
  // 20s ceiling; later ticks retry with backoff.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20_000);
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  try {
    const response = await fetch(`${API_BASE}${path}`, { credentials: 'include', ...options, signal: controller.signal });
    if (!response.ok) {
      // Log the server reason (silent null hid sync failures).
      const detail = await response.text().catch(() => '');
      console.warn(`[kotha] ${options.method ?? 'GET'} ${path} failed (${response.status}): ${detail.slice(0, 600)}`);
      return null;
    }
    const body = (await response.json()) as ApiBody<T>;
    return (body.data ?? null) as T | null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function authedRequest<T>(path: string, options: RequestInit = {}): Promise<T | null> {
  const token = await tokenOrRefresh();
  if (!token) return null;
  return request<T>(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers ?? {}) },
  });
}

function readSavedBlueprint(projectId: string): unknown | undefined {
  try {
    const raw = window.localStorage.getItem(`${BLUEPRINT_PREFIX}${projectId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { floors?: unknown[] };
    return Array.isArray(parsed?.floors) && parsed.floors.length ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function incomingProject(project: ProjectRecord): Record<string, unknown> {
  return {
    ...project,
    id: project.id,
    projectId: project.id,
    // Legacy rows can carry note: null, which rejects the whole sync payload; strip it.
    reviews: (project.reviews ?? []).map((entry) => ({
      ...entry,
      note: entry.note ? entry.note : undefined,
    })),
    blueprint: readSavedBlueprint(project.id),
  };
}

export interface MergeRemoteOptions {
  /** Server snapshot covers all projects for this user/admin; prune local extras. */
  authoritative?: boolean;
}

function mergeRemote(
  projects: ServerProject[] = [],
  users: ServerUser[] = [],
  activity: Activity[] = [],
  options: MergeRemoteOptions = {},
): void {
  if (!projects.length && !users.length && !activity.length) return;
  let selfSettings: unknown;
  applyingRemote = true;
  try {
    mutate((current) => {
      const projectMap = new Map(current.projects.map((project) => [project.id, project]));
      for (const remote of projects) {
        const id = String(remote.id ?? remote.projectId ?? '').trim();
        if (!id) continue;
        const existing = projectMap.get(id);
        if (remote.blueprint && typeof remote.blueprint === 'object') {
          try {
            const key = `${BLUEPRINT_PREFIX}${id}`;
            const existingRaw = window.localStorage.getItem(key);
            let localTime = -Infinity;
            if (existingRaw) {
              try {
                const localDoc = JSON.parse(existingRaw) as { updatedAt?: string };
                const parsed = localDoc.updatedAt ? Date.parse(localDoc.updatedAt) : NaN;
                if (Number.isFinite(parsed)) localTime = parsed;
              } catch {
                /* unreadable cache can be replaced */
              }
            }
            const remoteDoc = remote.blueprint as { updatedAt?: string };
            const remoteTime = remoteDoc.updatedAt ? Date.parse(remoteDoc.updatedAt) : NaN;
            if (!existingRaw || (Number.isFinite(remoteTime) && remoteTime >= localTime)) {
              window.localStorage.setItem(key, JSON.stringify(remote.blueprint));
              window.dispatchEvent(new CustomEvent('kotha:remote-blueprint-changed', { detail: { projectId: id } }));
            }
          } catch {
            /* project metadata can still render without cached drawing */
          }
        }
        const mine = Boolean(remote.ownerId && remote.ownerId === sessionUserId());
        const existingUpdatedMs = existing?.updatedAt ? Date.parse(existing.updatedAt) : -Infinity;
        const remoteUpdatedMs = remote.updatedAt ? Date.parse(remote.updatedAt) : NaN;
        // A sync started before a local edit can return older metadata; don't revert it.
        const remoteOlder =
          Boolean(existing) &&
          Number.isFinite(remoteUpdatedMs) &&
          remoteUpdatedMs < (Number.isFinite(existingUpdatedMs) ? existingUpdatedMs : -Infinity);

        if (remoteOlder && existing) {
          // Keep local metadata, but refresh preview (permission) state.
          projectMap.set(id, { ...existing, preview: remote.preview ?? existing?.preview });
        } else projectMap.set(id, {
          ...(existing ?? {}),
          ...remote,
          id,
          ownerId: remote.ownerId || existing?.ownerId || '',
          owner: remote.owner || existing?.owner || '',
          name: remote.name || existing?.name || 'Untitled plan',
          rooms: Number(remote.rooms ?? existing?.rooms ?? 0),
          area: Number(remote.area ?? existing?.area ?? 0),
          updatedAt: remote.updatedAt || existing?.updatedAt || new Date().toISOString(),
          status: remote.status || existing?.status || 'draft',
          share: remote.share ?? existing?.share,
          listing: remote.listing ?? existing?.listing,
          preview: remote.preview ?? existing?.preview,
          likes: remote.likes ?? existing?.likes ?? [],
          reviews: remote.reviews?.length ? remote.reviews : existing?.reviews ?? remote.reviews ?? [],
          // Owner copy is writable; shared copy stays read-only.
          remoteOnly: mine ? false : existing?.remoteOnly ?? Boolean(remote.remoteOnly),
        });
      }

      const removedBlueprints: string[] = [];

      // Authoritative pull prunes only server-acknowledged ids.
      if (options.authoritative) {
        const serverIds = new Set(
          projects.map((remote) => String(remote.id ?? remote.projectId ?? '').trim()).filter(Boolean),
        );
        const syncedIds = readSyncedIds();
        for (const key of [...projectMap.keys()]) {
          if (serverIds.has(key)) continue;
          if (!syncedIds.has(key)) continue;
          projectMap.delete(key);
          removedBlueprints.push(key);
          syncedIds.delete(key);
        }
        for (const id of serverIds) syncedIds.add(id);
        writeSyncedIds(syncedIds);
      }

      const userMap = new Map(current.users.map((user) => [user.id, user]));
      // Reconcile by email too; server IDs win.
      const emailMap = new Map(current.users.map((user) => [user.email.trim().toLowerCase(), user]));
      for (const remote of users) {
        const id = String(remote.id ?? '').trim();
        if (!id) continue;
        const remoteEmail = (remote.email ?? '').trim().toLowerCase();
        const existing = userMap.get(id) ?? (remoteEmail ? emailMap.get(remoteEmail) : undefined);
        userMap.set(id, {
          id,
          name: remote.name || existing?.name || 'Studio member',
          email: remote.email || existing?.email || '',
          role: remote.role ?? existing?.role ?? 'client',
          source: remote.source ?? existing?.source ?? 'password',
          secret: existing?.secret ?? '',
          createdAt: remote.createdAt || existing?.createdAt || new Date(0).toISOString(),
          profile: { ...(existing?.profile ?? {}), ...(remote.profile ?? {}) },
          settings: remote.settings ?? existing?.settings,
          deletedAt: existing?.deletedAt,
        });
        if (id === sessionUserId() && remote.settings && typeof remote.settings === 'object') {
          selfSettings = remote.settings;
        }
        if (existing && existing.id !== id) userMap.delete(existing.id);
      }

      // Drop leftover blank-email stubs.
      for (const [key, entry] of [...userMap.entries()]) {
        if (entry.email?.trim()) continue;
        const match = [...userMap.values()].find((other) => other !== entry && other.name === entry.name && other.email?.trim());
        if (match) userMap.delete(key);
      }

      const activityMap = new Map(current.activity.map((entry) => [entry.id, entry]));
      for (const entry of activity) {
        if (!entry?.id || !entry.action) continue;
        activityMap.set(entry.id, { ...activityMap.get(entry.id), ...entry });
      }

      for (const id of removedBlueprints) {
        try {
          window.localStorage.removeItem(`${BLUEPRINT_PREFIX}${id}`);
        } catch {
          /* cache already gone */
        }
        window.dispatchEvent(new CustomEvent('kotha:remote-blueprint-changed', { detail: { projectId: id, removed: true } }));
      }

      return {
        ...current,
        projects: [...projectMap.values()],
        users: [...userMap.values()],
        activity: [...activityMap.values()].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 500),
      };
    });
  } finally {
    applyingRemote = false;
  }
  if (selfSettings) applyAccountSettings(selfSettings);
}

function currentUser(): UserRecord | null {
  const id = sessionUserId();
  return getDb().users.find((entry) => entry.id === id) ?? null;
}

/** Sync rooms/area from the saved drawing before push so cards don't show creation defaults. */
function refreshProjectTotals(): void {
  const db = getDb();
  const updates = new Map<string, { rooms: number; area: number }>();
  for (const project of db.projects) {
    const doc = readSavedBlueprint(project.id) as
      | { floors?: Array<{ rooms?: Array<{ kind?: string; points?: Array<{ x: number; y: number }> }> }> }
      | undefined;
    if (!doc?.floors?.length) continue;
    let rooms = 0;
    let areaMm2 = 0;
    for (const floor of doc.floors) {
      for (const room of floor.rooms ?? []) {
        if (room.kind !== 'room' || !room.points?.length) continue;
        rooms += 1;
        areaMm2 += Math.abs(polygonArea(room.points));
      }
    }
    const area = areaMm2 / 1_000_000;
    if (rooms !== project.rooms || Math.abs(area - project.area) > 0.05) {
      updates.set(project.id, { rooms, area });
    }
  }
  if (updates.size === 0) return;
  applyingRemote = true;
  try {
    mutate((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        updates.has(project.id)
          ? { ...project, rooms: updates.get(project.id)!.rooms, area: updates.get(project.id)!.area }
          : project,
      ),
    }));
  } finally {
    applyingRemote = false;
  }
}

function projectsToSend(): Record<string, unknown>[] {
  refreshProjectTotals();
  const db = getDb();
  const user = currentUser();
  const userId = sessionUserId();
  const admin = user?.role === 'admin' || Boolean(user?.email && isOwnerEmail(user.email));
  // Admins push every plan; others only their own. Server + merge check `updatedAt`.
  if (admin) return db.projects.slice(0, 200).map(incomingProject);
  return db.projects
    .filter((project) => !project.remoteOnly && (!userId || project.ownerId === userId))
    .slice(0, 200)
    .map(incomingProject);
}

function activityToSend(): Activity[] {
  const db = getDb();
  const actorId = sessionUserId();
  return db.activity.slice(0, 100).map((entry) => ({ ...entry, actorId: entry.actorId || actorId }));
}

/** Pull public market plans for anyone; include admin-owned profiles when present. */
export async function refreshPublicMarket(): Promise<void> {
  const data = await request<{ projects?: ServerProject[]; users?: ServerUser[] }>('/studio/market');
  if (!data) return;
  mergeRemote(data.projects ?? [], data.users ?? []);
}

/** Add a starter plan once the server snapshot confirms the account has none; also removes duplicate empty starters left by older sign-ins. */
function ensureStarterProject(): void {
  const userId = sessionUserId();
  if (!userId) return;
  const db = getDb();
  const user = db.users.find((entry) => entry.id === userId);
  if (!user || user.role === 'admin') return;
  const own = db.projects.filter((p) => p.ownerId === userId);
  const emptyStarters = own.filter(
    (p) => p.name === 'My first plan' && p.rooms === 0 && !p.seal && !(p.reviews?.length) && !p.listing,
  );
  let projects = db.projects;
  if (emptyStarters.length > 1) {
    const [keep, ...drop] = [...emptyStarters].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const dropIds = new Set(drop.map((p) => p.id));
    projects = projects.filter((p) => !dropIds.has(p.id));
    for (const id of dropIds) {
      try { window.localStorage.removeItem(`${BLUEPRINT_PREFIX}${id}`); } catch { /* cache gone */ }
      void removeRemoteProject(id);
    }
    void keep;
  }
  if (projects.some((p) => p.ownerId === userId)) {
    if (projects !== db.projects) {
      applyingRemote = true;
      try { mutate((c) => ({ ...c, projects })); } finally { applyingRemote = false; }
    }
    return;
  }
  const starter = {
    id: uid('prj'),
    name: 'My first plan',
    owner: user.name,
    ownerId: user.id,
    status: 'draft' as const,
    rooms: 0,
    area: 0,
    updatedAt: new Date().toISOString(),
  };
  applyingRemote = true;
  try {
    mutate((c) => withActivity({ ...c, projects: [starter, ...c.projects] }, user.name, `created “${starter.name}”`));
  } finally {
    applyingRemote = false;
  }
  scheduleStudioPush();
}

/** Pull a complete authorized snapshot without pushing stale local edits back. */
export async function pullStudioFromServer(): Promise<void> {
  const userId = sessionUserId();
  if (syncEtagUser !== userId) {
    syncEtag = '';
    syncEtagUser = userId;
  }

  const token = await tokenOrRefresh();
  if (token) {
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (syncEtag) headers['If-None-Match'] = syncEtag;
      const response = await fetch(`${API_BASE}/studio/sync`, { credentials: 'include', headers });
      if (response.status === 304) {
        ensureStarterProject();
        window.dispatchEvent(new CustomEvent('kotha:server-changed'));
        return;
      }
      if (response.ok) {
        syncEtag = response.headers.get('etag') ?? syncEtag;
        const body = (await response.json().catch(() => null)) as ApiBody<SyncPayload> | null;
        const data = body?.data;
        if (data) {
          mergeRemote(data.projects ?? [], data.users ?? [], data.activity ?? [], { authoritative: true });
        }
        ensureStarterProject();
      }
    } catch {
      /* periodic + event refresh can retry; local data remains available */
    }
  } else await refreshPublicMarket();
  window.dispatchEvent(new CustomEvent('kotha:server-changed'));
}

/** Bidirectional sync for signed-in owners; admins receive every account's work. */
export async function pushStudioToServer(): Promise<void> {
  if (pushing) {
    queued = true;
    return;
  }
  pushing = true;
  try {
    const payload = { projects: projectsToSend(), activity: activityToSend() };
    const data = await authedRequest<SyncPayload>('/studio/sync', { method: 'POST', body: JSON.stringify(payload) });
    if (!data) {
      // Push failed: keep every local plan and retry before pulling, with
      // exponential backoff (6s doubling to a 2-minute cap).
      syncPushFailed = true;
      syncFailures += 1;
      const delayMs = Math.min(120_000, 6_000 * 2 ** Math.min(syncFailures - 1, 5));
      nextSyncRetryAt = Date.now() + delayMs;
      console.warn(`[kotha] studio sync push failed; plans stay on this device and will retry in ${Math.round(delayMs / 1000)}s.`);
      return;
    }
    syncPushFailed = false;
    syncFailures = 0;
    nextSyncRetryAt = 0;
    mergeRemote(data.projects ?? [], data.users ?? [], data.activity ?? [], { authoritative: true });
  } finally {
    pushing = false;
    if (queued) {
      queued = false;
      scheduleStudioPush();
    }
  }
}

export function scheduleStudioPush(delay = 1200): void {
  if (applyingRemote || typeof window === 'undefined') return;
  if (!accessToken() && !sessionUserId()) return;
  if (pushing) {
    queued = true;
    return;
  }
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void pushStudioToServer();
  }, delay);
}

export async function refreshStudio(): Promise<void> {
  if (!accessToken() && !sessionUserId()) {
    await refreshPublicMarket();
    return;
  }
  if (accessToken() || (await tokenOrRefresh())) await pushStudioToServer();
  else await refreshPublicMarket();
}

export async function toggleRemoteLike(projectId: string, _userId: string): Promise<void> {
  const data = await authedRequest<{ project?: ServerProject }>(`/studio/plans/${encodeURIComponent(projectId)}/like`, {
    method: 'POST',
    body: '{}',
  }).catch(() => null);
  // With no server account, just re-read public state; the local like stays optimistic.
  if (data?.project) {
    mergeRemote([{ id: data.project.id, likes: data.project.likes ?? [] } as ServerProject]);
  } else scheduleStudioPush(100);
}

export async function removeRemoteProject(projectId: string): Promise<void> {
  const token = await tokenOrRefresh();
  if (!token) return;
  try {
    await fetch(`${API_BASE}/studio/plans/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    /* local removal still holds; next sync reconciles */
  }
}

export async function findPersonByEmail(email: string): Promise<{ id: string; name: string; role?: string } | null> {
  const data = await authedRequest<{ user?: { id: string; name: string; role?: string } | null }>('/studio/find-person', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  return data?.user ?? null;
}

export async function fetchPerson(id: string): Promise<UserRecord | null> {
  const data = await authedRequest<{ user?: ServerUser | null }>(`/studio/people/${encodeURIComponent(id)}`);
  if (!data?.user) return null;
  const remote = data.user;
  return {
    id: remote.id,
    name: remote.name,
    email: remote.email ?? '',
    role: remote.role ?? 'client',
    source: 'password',
    secret: '',
    createdAt: remote.createdAt ?? new Date(0).toISOString(),
    profile: remote.profile ?? {},
  };
}

export async function fetchSharedPlan(projectId: string, share?: string | null): Promise<{ ok: true; access?: string } | { ok: false; error: string; status?: number }> {
  const query = share ? `?share=${encodeURIComponent(share)}` : '';
  const token = await tokenOrRefresh();
  try {
    const response = await fetch(`${API_BASE}/studio/plans/${encodeURIComponent(projectId)}${query}`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    const body = (await response.json().catch(() => null)) as ApiBody<{ project?: ServerProject | null; blueprint?: unknown; access?: string }> | null;
    if (!response.ok) {
      return { ok: false, status: response.status, error: body?.error?.message || 'That sheet is not shared, or the link has expired.' };
    }
    const remote = body?.data?.project;
    if (!remote) return { ok: false, error: 'That plan is not on the shared studio server.' };
    mergeRemote([remote]);
    if (body?.data?.blueprint && typeof body.data.blueprint === 'object') {
      try {
        window.localStorage.setItem(`${BLUEPRINT_PREFIX}${projectId}`, JSON.stringify(body.data.blueprint));
      } catch {
        /* server copy still renders in memory if local storage is full */
      }
    }
    return { ok: true, access: body?.data?.access };
  } catch {
    return { ok: false, error: 'The shared studio server could not be reached. Check your connection.' };
  }
}

/* ---- account settings sync (theme, notifications, music, layout) ---- */

type AccountSettings = {
  theme?: string;
  notifications?: Record<string, unknown>;
  musicMuted?: boolean;
  musicVolume?: number;
  railCollapsed?: boolean;
  sideCollapsed?: boolean;
  adminChartType?: string;
  adminChartMetric?: string;
  soundEnabled?: boolean;
  humanHeight?: number;
  roof?: Roof | null;
  openingTypes?: CustomOpeningType[];
};

let applyingSettings = false;
let settingsHydrated = false;
let settingsTimer: number | null = null;

function readFlag(key: string): boolean | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? undefined : raw === '1';
  } catch {
    return undefined;
  }
}

function snapshotSettings(): AccountSettings {
  const defaults = readDesignDefaults();
  const out: AccountSettings = {
    theme: getTheme(),
    notifications: { ...getUiSettings() },
    musicMuted: readMusicMuted(),
    soundEnabled: soundEnabled(),
    humanHeight: defaults.humanHeight,
    roof: defaults.roof,
    openingTypes: readOpeningTypes(),
  };
  try {
    const volume = Number(window.localStorage.getItem(MUSIC_VOLUME_KEY));
    if (Number.isFinite(volume)) out.musicVolume = Math.min(1, Math.max(0, volume));
    const rail = readFlag('kotha:rail-collapsed');
    if (rail !== undefined) out.railCollapsed = rail;
    const side = readFlag('kotha:side-collapsed');
    if (side !== undefined) out.sideCollapsed = side;
    const chartType = window.localStorage.getItem('kotha:admin-chart-type');
    if (chartType) out.adminChartType = chartType;
    const chartMetric = window.localStorage.getItem('kotha:admin-chart-metric');
    if (chartMetric) out.adminChartMetric = chartMetric;
  } catch {
    /* private mode: theme/notifications/music still sync */
  }
  return out;
}

/** Apply server preferences locally without echoing them back as edits. */
export function applyAccountSettings(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const s = raw as AccountSettings;
  settingsHydrated = true;
  applyingSettings = true;
  try {
    if (s.theme === 'light' || s.theme === 'dark') setTheme(s.theme);
    if (s.notifications && typeof s.notifications === 'object') {
      for (const key of ['notifications', 'notifActivity', 'notifListings', 'notifHandover'] as const) {
        const value = s.notifications[key];
        if (typeof value === 'boolean') setUiSetting(key, value);
      }
    }
    if (typeof s.musicMuted === 'boolean') writeMusicMuted(s.musicMuted);
    if (typeof s.soundEnabled === 'boolean') setSoundEnabled(s.soundEnabled);
    if (typeof s.humanHeight === 'number' || s.roof !== undefined) {
      const current = readDesignDefaults();
      writeDesignDefaults({
        humanHeight:
          typeof s.humanHeight === 'number' && Number.isFinite(s.humanHeight)
            ? Math.min(2400, Math.max(800, s.humanHeight))
            : current.humanHeight,
        roof: s.roof === null ? null : s.roof && typeof s.roof === 'object' ? s.roof : current.roof,
      });
    }
    if (Array.isArray(s.openingTypes)) replaceOpeningTypes(s.openingTypes);
    try {
      if (typeof s.musicVolume === 'number' && Number.isFinite(s.musicVolume)) {
        window.localStorage.setItem(MUSIC_VOLUME_KEY, String(Math.min(1, Math.max(0, s.musicVolume))));
      }
      if (typeof s.railCollapsed === 'boolean') window.localStorage.setItem('kotha:rail-collapsed', s.railCollapsed ? '1' : '0');
      if (typeof s.sideCollapsed === 'boolean') window.localStorage.setItem('kotha:side-collapsed', s.sideCollapsed ? '1' : '0');
      if (typeof s.adminChartType === 'string' && s.adminChartType) window.localStorage.setItem('kotha:admin-chart-type', s.adminChartType);
      if (typeof s.adminChartMetric === 'string' && s.adminChartMetric) window.localStorage.setItem('kotha:admin-chart-metric', s.adminChartMetric);
    } catch {
      /* private mode */
    }
  } finally {
    applyingSettings = false;
  }
}

function scheduleSettingsPush(): void {
  // Only push after server settings have been seen once, so a fresh device
  // cannot clobber newer server preferences before its first pull lands.
  if (applyingSettings || !settingsHydrated || typeof window === 'undefined') return;
  if (!sessionUserId()) return;
  if (settingsTimer !== null) window.clearTimeout(settingsTimer);
  settingsTimer = window.setTimeout(() => {
    settingsTimer = null;
    void authedRequest('/auth/me/settings', {
      method: 'PUT',
      body: JSON.stringify(snapshotSettings()),
    });
  }, 800);
}

export function startStudioSync(): () => void {
  if (started || typeof window === 'undefined') return () => undefined;
  started = true;
  const onChange = () => scheduleStudioPush();
  const onBlueprint = () => scheduleStudioPush(1500);
  const onServerChanged = () => {
    // Retry a failed push before pulling so a snapshot can't race ahead of local work.
    if (syncPushFailed) {
      if (Date.now() >= nextSyncRetryAt) void pushStudioToServer();
    } else void pullStudioFromServer();
  };
  const onSession = () => {
    syncEtag = '';
    syncEtagUser = sessionUserId();
    void refreshStudio();
  };
  const onPreference = () => scheduleSettingsPush();
  window.addEventListener('kotha:db-changed', onChange);
  window.addEventListener('kotha:blueprint-changed', onBlueprint);
  window.addEventListener('kotha:session-changed', onSession);
  window.addEventListener('kotha:theme', onPreference);
  window.addEventListener(MUSIC_MUTE_EVENT, onPreference);
  window.addEventListener('kotha:settings', onPreference);
  window.addEventListener('kotha:ui-preference', onPreference);
  window.addEventListener('kotha:sound', onPreference);
  void refreshStudio();

  // Changes push immediately; ETag makes periodic checks cheap; guards stop loops.
  const tick = onServerChanged;
  // Visible tabs poll every few seconds so plans move live; hidden tabs back off.
  let stopped = false;
  const loop = () => {
    if (stopped) return;
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
    syncTimer = window.setTimeout(() => {
      if (visible) tick();
      loop();
    }, visible ? 6_000 : 60_000);
  };
  loop();
  window.addEventListener('visibilitychange', tick);
  window.addEventListener('focus', tick);
  window.addEventListener('online', tick);

  return () => {
    window.removeEventListener('kotha:db-changed', onChange);
    window.removeEventListener('kotha:blueprint-changed', onBlueprint);
    window.removeEventListener('kotha:session-changed', onSession);
    window.removeEventListener('kotha:theme', onPreference);
    window.removeEventListener(MUSIC_MUTE_EVENT, onPreference);
    window.removeEventListener('kotha:settings', onPreference);
    window.removeEventListener('kotha:ui-preference', onPreference);
    window.removeEventListener('kotha:sound', onPreference);
    if (settingsTimer !== null) window.clearTimeout(settingsTimer);
    settingsTimer = null;
    stopped = true;
    window.removeEventListener('visibilitychange', tick);
    window.removeEventListener('focus', tick);
    window.removeEventListener('online', tick);
    if (pushTimer !== null) window.clearTimeout(pushTimer);
    if (syncTimer !== null) window.clearTimeout(syncTimer);
    pushTimer = null;
    syncTimer = null;
    started = false;
  };
}

export type ServerShare = { token: string; createdAt: string; expiresAt: string; revoked?: boolean };

/** Ask the server to mint a share token. Returns null when offline. */
export async function createServerShare(projectId: string, days = 7): Promise<ServerShare | null> {
  const result = await authedRequest<{ share: ServerShare | null }>(
    `/studio/plans/${encodeURIComponent(projectId)}/share`,
    { method: 'POST', body: JSON.stringify({ days }) },
  );
  return result?.share ?? null;
}

export async function revokeServerShare(projectId: string): Promise<boolean> {
  const result = await authedRequest<{ revoked: boolean }>(
    `/studio/plans/${encodeURIComponent(projectId)}/share/revoke`,
    { method: 'POST', body: '{}' },
  );
  return Boolean(result?.revoked);
}

export type PlanInvitee = { id: string; name: string; email: string; expiresAt?: string };

export type InviteResult =
  | { ok: true; person: PlanInvitee; emailed: boolean; already: boolean }
  | { ok: false; error: string };

/** Invite an existing account by email; the server requires an exact active match. */
export async function inviteToPlan(projectId: string, email: string): Promise<InviteResult> {
  // The plan must exist on the server before anyone can be invited to it.
  await pushStudioToServer();
  const result = await authedRequest<{
    invited: boolean;
    reason?: string;
    emailed?: boolean;
    already?: boolean;
    person?: PlanInvitee;
  }>(`/studio/plans/${encodeURIComponent(projectId)}/invites`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  if (!result) return { ok: false, error: 'The studio server could not be reached. Try again in a moment.' };
  if (!result.invited || !result.person) {
    return {
      ok: false,
      error:
        result.reason === 'owner'
          ? 'That is the owner of this plan.'
          : 'No Kotha Studio account uses that email.',
    };
  }
  return { ok: true, person: result.person, emailed: Boolean(result.emailed), already: Boolean(result.already) };
}

export async function listPlanInvitees(projectId: string): Promise<PlanInvitee[]> {
  const result = await authedRequest<{ people: PlanInvitee[] }>(
    `/studio/plans/${encodeURIComponent(projectId)}/invites`,
  );
  return result?.people ?? [];
}

export async function removePlanInvitee(projectId: string, userId: string): Promise<boolean> {
  const result = await authedRequest<{ removed: boolean }>(
    `/studio/plans/${encodeURIComponent(projectId)}/invites/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
  return Boolean(result?.removed);
}
