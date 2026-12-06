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
  signInWithGoogle: (email: string, name: string, verified?: boolean) => Result;
  adoptUser: (user: UserRecord, remember?: boolean) => Result;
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
    // Local project bootstrap: the owner's account can always reach /admin.
    if (isOwnerEmail(found.email) && found.role !== 'admin') {
      return { ...found, role: 'admin' as const };
    }
    return found;
  }, [db.users, userId]);

  // A removed, closed or role-changed account must never keep a stale session.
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

      if (found && found.source !== 'google' && (await verifyPassword(password, found.secret))) {
        clearFailures(address);
        // The studio owner address is always an admin, even if the local record
        // was created before it was promoted. Admin sign-in reads this role.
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
        await serverSignIn(address, password);
        return enter(signedIn, remember);
      }

      // Not on this device, or the password was changed on another one: let the
      // API (the source of truth for accounts) verify it and cache the record.
      if (!found || found.source !== 'google') {
        const { serverSignIn } = await import('../lib/otp');
        const remote = await serverSignIn(address, password);
        if (remote.ok) {
          const secret = await hashPassword(password);
          const local: UserRecord = {
            ...remote.user,
            role: isOwnerEmail(address) ? 'admin' : remote.user.role,
            secret,
          };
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
                    projects:
                      local.role === 'admin'
                        ? current.projects
                        : [starterProject(local), ...current.projects],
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
      if (found.source === 'google') {
        return { ok: false, error: 'This account uses Google sign-in. Continue with Google instead.' };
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

  /**
   * Called only after `/auth/signup/verify` has accepted the Gmail code. This
   * is the point where the local account (and its starter plan) is written.
   */
  const completeSignup = useCallback(
    async (entry: UserRecord, password: string, remember = true): Promise<Result> => {
      const address = entry.email.trim().toLowerCase();
      if (!address) return { ok: false, error: 'The verified email address is missing.' };
      // No reserved/owner address: anyone can create an account. The studio
      // owner address simply lands as an admin (see below); nothing is
      // tombstoned or reserved on close.

      const secret = await hashPassword(password);
      const existing = db.users.find((item) => item.email === address);
      if (existing) {
        // Re-creating a previously-closed address revives it; no tombstone.
        const merged = {
          ...existing,
          ...entry,
          role: isOwnerEmail(address) || entry.role === 'admin' ? 'admin' : existing.role,
          source: 'password',
          secret,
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
        secret,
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
      if (found.source === 'google') {
        return { ok: false, error: 'This account signs in with Google, so it has no studio password.' };
      }
      const secret = await hashPassword(nextPassword);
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

  const signInWithGoogle = useCallback(
    (email: string, name: string, verified = false): Result => {
      const address = email.trim().toLowerCase();
      const cleanName = name.trim();
      if (!address) return { ok: false, error: 'Choose a Google account to continue.' };
      if (isOwnerEmail(address) && !verified) {
        return { ok: false, error: 'The studio owner account requires a verified Google response.' };
      }
      const existing = db.users.find((entry) => entry.email === address);
      if (existing) {
        return enter(existing, true);
      }
      const entry: UserRecord = {
        id: uid('user'),
        name: cleanName || address.split('@')[0],
        email: address,
        role: 'client',
        source: 'google',
        secret: '',
        createdAt: new Date().toISOString(),
      };
      const project = starterProject(entry);
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: [...current.users, entry],
            projects: [project, ...current.projects],
            deletedAccounts: (current.deletedAccounts ?? []).filter(
              (tombstone) => tombstone.email !== address,
            ),
          },
          entry.name,
          'joined with Google',
        ),
      );
      return enter(entry, true);
    },
    [db.users, enter],
  );

  /** Signs an account that was issued by the API (Google ID token verified server side) into this device. */
  const adoptUser = useCallback(
    (entry: UserRecord, remember = true): Result => {
      const existing = db.users.find((item) => item.id === entry.id || item.email === entry.email);
      const merged: UserRecord = existing ? { ...existing, ...entry, deletedAt: existing.deletedAt } : entry;
      mutate((current) => ({
        ...current,
        users: existing
          ? current.users.map((item) => (item.id === existing.id ? merged : item))
          : [...current.users, merged],
      }));
      return enter(merged, remember);
    },
    [db.users, enter],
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
      void import('../lib/designers').then(({ syncProfile }) => {
        const { avatarData: _avatarData, bannerData: _bannerData, ...profile } = cleanProfile;
        return syncProfile({ name: cleanName, profile });
      });
      return { ok: true, user: { ...user, name: cleanName, profile: cleanProfile } };
    },
    [user],
  );

  const changePassword = useCallback(
    async (currentPassword: string, nextPassword: string): Promise<Result> => {
      if (!user) return { ok: false, error: 'Sign in to change your password.' };
      if (user.source === 'google') {
        return { ok: false, error: 'This account signs in with Google, so it has no studio password.' };
      }
      if (!(await verifyPassword(currentPassword, user.secret))) {
        return { ok: false, error: 'That is not your current password.' };
      }
      const issue = passwordIssue(nextPassword);
      if (issue) return { ok: false, error: `Password: ${issue}` };
      if (nextPassword === currentPassword) {
        return { ok: false, error: 'Choose a password you have not used here before.' };
      }
      const secret = await hashPassword(nextPassword);
      mutate((current) =>
        withActivity(
          {
            ...current,
            users: current.users.map((entry) =>
              entry.id === user.id ? { ...entry, secret } : entry,
            ),
          },
          user.name,
          'changed their password',
        ),
      );
      return { ok: true, user };
    },
    [user],
  );

  const deleteAccount = useCallback(async (): Promise<Result> => {
    if (!user) return { ok: false, error: 'Sign in to manage your account.' };
    // Actually delete: remove the account entirely (no tombstone, no reserved
    // email). Also removes the server account and any pending sign-up.
    const { deleteServerAccount } = await import('../lib/otp');
    await deleteServerAccount();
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
    void import('../lib/tokenStore').then(({ writeAccessToken }) => writeAccessToken(null));
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, signIn, completeSignup, signInWithGoogle, adoptUser, resetPassword, signOut, updateProfile, changePassword, deleteAccount }),
    [user, signIn, completeSignup, signInWithGoogle, adoptUser, resetPassword, signOut, updateProfile, changePassword, deleteAccount],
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
