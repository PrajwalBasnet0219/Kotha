import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  hashPassword,
  isOwnerEmail,
  mutate,
  passwordIssue,
  uid,
  useDb,
  verifyPassword,
  withActivity,
  type Role,
  type UserProfile,
  type UserRecord,
} from '../lib/store';

const SESSION_KEY = 'kotha:session';
const SESSION_STORAGE_KEY = 'kotha:session';

type Result = { ok: true; user: UserRecord } | { ok: false; error: string };

type AuthValue = {
  user: UserRecord | null;
  signIn: (email: string, password: string, remember?: boolean) => Promise<Result>;
  /** Called only after the API has verified the sign-up email code. */
  completeSignup: (user: UserRecord, password: string, remember?: boolean) => Promise<Result>;
  resetPassword: (email: string, nextPassword: string) => Promise<Result>;
  signOut: () => void;
  updateProfile: (patch: { name?: string; profile?: UserProfile }) => Result;
  changePassword: (current: string, next: string) => Promise<Result>;
  deleteAccount: () => Promise<Result>;
};

const AuthContext = createContext<AuthValue | null>(null);

function readSession(): string | null {
  try {
    const raw =
      window.localStorage.getItem(SESSION_KEY) ??
      window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: string; exp?: number };
    if (parsed.exp && parsed.exp < Date.now()) {
      window.localStorage.removeItem(SESSION_KEY);
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed.userId ?? null;
  } catch {
    return null;
  }
}

function writeSession(userId: string | null, remember = true): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    if (userId) {
      const value = JSON.stringify({ userId, exp: Date.now() + 12 * 60 * 60 * 1000 });
      if (remember) window.localStorage.setItem(SESSION_KEY, value);
      else window.sessionStorage.setItem(SESSION_STORAGE_KEY, value);
    }
  } catch {
    /* session still lives in memory */
  }
  // Notify live sync on sign-in/out.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('kotha:session-changed'));
}


const ATTEMPTS_KEY = 'kotha:auth-attempts';
const MAX_ATTEMPTS = 5;

type Attempts = Record<string, { count: number; first: number; lockedUntil?: number }>;

function readAttempts(): Attempts {
  try {
    return JSON.parse(window.localStorage.getItem(ATTEMPTS_KEY) ?? '{}') as Attempts;
  } catch {
    return {};
  }
}

/** Returns a lock message while throttled, otherwise null. */
function readLock(email: string): string | null {
  const entry = readAttempts()[email];
  if (!entry) return null;
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) return 'Too many attempts. Try again in 30 minutes.';
  if (entry.lockedUntil && entry.lockedUntil <= Date.now()) {
    const all = readAttempts();
    delete all[email];
    window.localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(all));
  }
  return null;
}

/** Records a failed attempt; returns remaining tries, or 0 when locked. */
function recordFailure(email: string): number {
  const all = readAttempts();
  const previous = all[email];
  const expired = !previous || previous.first < Date.now() - 15 * 60 * 1000;
  const count = expired ? 1 : previous.count + 1;
  if (count >= MAX_ATTEMPTS) {
    all[email] = { count, first: expired ? Date.now() : previous.first, lockedUntil: Date.now() + 30 * 60 * 1000 };
    window.localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(all));
    return 0;
  }
  all[email] = { count, first: expired ? Date.now() : previous.first };
  window.localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(all));
  return MAX_ATTEMPTS - count;
}

function clearFailures(email: string): void {
  const all = readAttempts();
  delete all[email];
  window.localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(all));
}

function starterProject(user: UserRecord) {
  return {
    id: uid('prj'),
    name: 'My first plan',
    owner: user.name,
    ownerId: user.id,
    status: 'draft' as const,
    rooms: 0,
    area: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const [userId, setUserId] = useState<string | null>(() => readSession());

  const user = useMemo(() => {
    const found = db.users.find((entry) => entry.id === userId);
    if (!found || found.deletedAt) return null;
    // Owner bootstrap for /admin.
    if (isOwnerEmail(found.email) && found.role !== 'admin') {
      return { ...found, role: 'admin' as const };
    }
    return found;
  }, [db.users, userId]);

  // Drop stale sessions for removed/closed/role-changed accounts.
  useEffect(() => {
    if (userId) {
      const found = db.users.find((entry) => entry.id === userId);
      if (!found || found.deletedAt) {
        setUserId(null);
        writeSession(null);
      }
    }
  }, [db.users, userId]);

  const enter = useCallback((entry: UserRecord, remember = true): Result => {
    setUserId(entry.id);
    writeSession(entry.id, remember);
    return { ok: true, user: entry };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string, remember = true): Promise<Result> => {
      const address = email.trim().toLowerCase();
      if (!address || !password) {
        return { ok: false, error: 'Enter your email and password to continue.' };
      }
      const lock = readLock(address);
      if (lock) return { ok: false, error: lock };

      const found = db.users.find((entry) => entry.email === address);

      if (found && (await verifyPassword(password, found.secret))) {
        clearFailures(address);
        // Upgrade legacy FNV digests on successful sign-in.
        if (found.secret && !found.secret.startsWith('pbkdf2$')) {
          const upgradedSecret = await hashPassword(password);
          found.secret = upgradedSecret;
          mutate((current) => ({
            ...current,
            users: current.users.map((item) =>
              item.id === found.id ? { ...item, secret: upgradedSecret } : item,
            ),
          }));
        }
        // Owner address is always admin.
        const signedIn: UserRecord =
          isOwnerEmail(address) && found.role !== 'admin'
            ? { ...found, role: 'admin' as const }
            : found;
        if (signedIn !== found) {
          mutate((current) => ({
            ...current,
            users: current.users.map((item) => (item.id === found.id ? signedIn : item)),
          }));
        }
        mutate((current) => withActivity(current, found.name, 'signed in'));
        // Best-effort server session for cross-account admin/server features.
        const { serverSignIn } = await import('../lib/otp');
        const remote = await serverSignIn(address, password);
        // Upload device-only photos (set before image sync existed) once.
        if (remote.ok && (found.profile?.avatarData || found.profile?.bannerData)) {
          const rp = remote.user.profile ?? {};
          const lp = found.profile ?? {};
          if ((lp.avatarData && !rp.avatarData) || (lp.bannerData && !rp.bannerData)) {
            const { syncProfile } = await import('../lib/designers');
            void syncProfile({
              name: found.name,
              profile: {
                ...lp,
                ...rp,
                avatarData: rp.avatarData || lp.avatarData,
                bannerData: rp.bannerData || lp.bannerData,
                avatarUrl: rp.avatarUrl || lp.avatarUrl,
                bannerUrl: rp.bannerUrl || lp.bannerUrl,
              },
            });
          }
        }
        return enter(signedIn, remember);
      }

      // Not on device / changed elsewhere: verify via API.
      {
        const { serverSignIn } = await import('../lib/otp');
        const remote = await serverSignIn(address, password);
        if (remote.ok) {
          const secret = await hashPassword(password);
          // Keep richer local profile bits.
          const lp = found?.profile ?? {};
          const rp = remote.user.profile ?? {};
          const local: UserRecord = {
            ...remote.user,
            profile: {
              ...lp,
              ...rp,
              avatarData: rp.avatarData || lp.avatarData,
              bannerData: rp.bannerData || lp.bannerData,
              avatarUrl: rp.avatarUrl || lp.avatarUrl,
              bannerUrl: rp.bannerUrl || lp.bannerUrl,
              headline: rp.headline || lp.headline,
              studio: rp.studio || lp.studio,
              location: rp.location || lp.location,
              bio: rp.bio || lp.bio,
              specialties: rp.specialties?.length ? rp.specialties : lp.specialties,
            },
            role: isOwnerEmail(address) ? 'admin' : remote.user.role,
            secret,
          };
          if (remote.user.settings) {
            void import('../lib/studioSync').then((m) =>
              m.applyAccountSettings(remote.user.settings),
            );
          }
          // Upload any device-only photo from before image sync existed.
          if (local.profile?.avatarData || local.profile?.bannerData) {
            void import('../lib/designers').then(({ syncProfile }) =>
              syncProfile({ name: local.name, profile: local.profile }),
            );
          }
          clearFailures(address);
          mutate((current) =>
            withActivity(
              found
                ? {
                    ...current,
                    users: current.users.map((item) => (item.id === found.id ? local : item)),
                  }
                : {
                    ...current,
                    users: [...current.users, local],
                    // Starter comes from sync pull.
                    projects: current.projects,
                  },
              local.name,
              'signed in',
            ),
          );
          return enter(local, remember);
        }
      }

      if (!found) {
        recordFailure(address);
        return { ok: false, error: 'Those details did not match an account.' };
      }
      const remaining = recordFailure(address);
      return {
        ok: false,
        error: remaining
          ? `That password does not match. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
          : 'Too many attempts. Try again in 30 minutes.',
      };
    },
    [db.users, enter],
  );

  /** Writes the local account + starter plan after the API verified the signup code. */
  const completeSignup = useCallback(
    async (entry: UserRecord, _password: string, remember = true): Promise<Result> => {
      const address = entry.email.trim().toLowerCase();
      if (!address) return { ok: false, error: 'The verified email address is missing.' };
      // No reserved addresses; owner address just becomes admin.

      const existing = db.users.find((item) => item.email === address);
      if (existing) {
        // Revive a previously closed address (no tombstone).
        const merged = {
          ...existing,
          ...entry,
          role: isOwnerEmail(address) || entry.role === 'admin' ? 'admin' : existing.role,
          source: 'password',
          // Server owns password hashes; nothing secret stored locally.
          secret: '',
          deletedAt: undefined,
        } as UserRecord;
        mutate((current) => ({
          ...current,
          users: current.users.map((item) => (item.id === existing.id ? merged : item)),
        }));
        return enter(merged, remember);
      }

      const local: UserRecord = {
        ...entry,
        id: entry.id || uid('user'),
        email: address,
        name: entry.name.trim() || address.split('@')[0],
        role: isOwnerEmail(address)
          ? 'admin'
          : entry.role === 'admin'
            ? 'admin'
            : entry.role === 'designer'
              ? 'designer'
              : 'client',
        source: 'password',
        secret: '',
        createdAt: entry.createdAt || new Date().toISOString(),
      };
      const project = starterProject(local);
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: [...current.users, local],
            projects: [project, ...current.projects],
          },
          local.name,
          `joined as a ${local.role}`,
        ),
      );
      return enter(local, remember);
    },
    [db.users, db.deletedAccounts, enter],
  );

  /** Applies a password that the API has already checked against a reset code. */
  const resetPassword = useCallback(
    async (email: string, nextPassword: string): Promise<Result> => {
      const address = email.trim().toLowerCase();
      const issue = passwordIssue(nextPassword);
      if (issue) return { ok: false, error: `Password: ${issue}` };
      const found = db.users.find((item) => item.email === address && !item.deletedAt);
      if (!found) {
        return { ok: false, error: 'This device does not have that account yet. Sign in to load it again.' };
      }
      const secret = '';
      const updated: UserRecord = { ...found, secret };
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: current.users.map((item) => (item.id === found.id ? updated : item)),
          },
          found.name,
          'reset their password',
        ),
      );
      return { ok: true, user: updated };
    },
    [db.users],
  );

  const updateProfile = useCallback(
    (patch: { name?: string; profile?: UserProfile }): Result => {
      if (!user) return { ok: false, error: 'Sign in to edit your profile.' };
      const cleanName = patch.name === undefined ? user.name : patch.name.trim();
      if (!cleanName) return { ok: false, error: 'Add your name so the studio knows who is drawing.' };
      const cleanProfile: UserProfile = { ...user.profile, ...patch.profile };
      if (cleanProfile.specialties) {
        cleanProfile.specialties = cleanProfile.specialties
          .map((entry) => entry.trim())
          .filter(Boolean)
          .slice(0, 8);
      }
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: current.users.map((entry) =>
              entry.id === user.id ? { ...entry, name: cleanName, profile: cleanProfile } : entry,
            ),
            projects: current.projects.map((project) =>
              project.ownerId === user.id ? { ...project, owner: cleanName } : project,
            ),
          },
          cleanName,
          'updated their profile',
        ),
      );
      void import('../lib/designers').then(({ syncProfile }) =>
        syncProfile({ name: cleanName, profile: cleanProfile }),
      );
      return { ok: true, user: { ...user, name: cleanName, profile: cleanProfile } };
    },
    [user],
  );

  const changePassword = useCallback(
    async (currentPassword: string, nextPassword: string): Promise<Result> => {
      if (!user) return { ok: false, error: 'Sign in to change your password.' };
      const issue = passwordIssue(nextPassword);
      if (issue) return { ok: false, error: `Password: ${issue}` };
      if (nextPassword === currentPassword) {
        return { ok: false, error: 'Choose a password you have not used here before.' };
      }
      // Server verifies current password and stores the new hash.
      const { changeServerPassword } = await import('../lib/otp');
      const changed = await changeServerPassword(currentPassword, nextPassword);
      if (!changed.ok) return { ok: false, error: changed.error };
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: current.users.map((entry) =>
              entry.id === user.id ? { ...entry, secret: '' } : entry,
            ),
          },
          user.name,
          'changed their password',
        ),
      );
      return { ok: true, user: { ...user, secret: '' } };
    },
    [user],
  );

  const deleteAccount = useCallback(async (): Promise<Result> => {
    if (!user) return { ok: false, error: 'Sign in to manage your account.' };
    // Hard delete: no tombstone; email becomes reusable.
    const { deleteServerAccount } = await import('../lib/otp');
    const removed = await deleteServerAccount();
    if (!removed) return { ok: false, error: 'Could not permanently delete your account. Please try again.' };
    const { writeAccessToken } = await import('../lib/tokenStore');
    writeAccessToken(null);
    const email = user.email.toLowerCase();
    mutate((current) =>
      withActivity(
        {
          ...current,
          users: current.users.filter((entry) => entry.id !== user.id && entry.email.toLowerCase() !== email),
          deletedAccounts: [], // nothing is reserved; the address can be reused
        },
        user.name,
        'closed and deleted their account',
      ),
    );
    setUserId(null);
    writeSession(null);
    return { ok: true, user };
  }, [user]);

  const signOut = useCallback(() => {
    setUserId(null);
    writeSession(null);
    void import('../lib/otp').then(({ serverSignOut }) => serverSignOut());
    void import('../lib/tokenStore').then(({ writeAccessToken }) => writeAccessToken(null));
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, signIn, completeSignup, resetPassword, signOut, updateProfile, changePassword, deleteAccount }),
    [user, signIn, completeSignup, resetPassword, signOut, updateProfile, changePassword, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function roleHome(role: Role): string {
  return role === 'admin' ? '/admin' : '/studio';
}
