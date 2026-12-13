import { useSyncExternalStore } from 'react';
import { safeImageSrc } from './safe';

export type Role = 'client' | 'designer' | 'admin';

/** Local project owner: this account may reach every dashboard. */
export const OWNER_EMAILS = ['reikuozaki96@gmail.com'];
export const OWNER_EMAIL = OWNER_EMAILS[0];
export const isOwnerEmail = (email: string) =>
  OWNER_EMAILS.includes(email.trim().toLowerCase());
export type ProductState = 'published' | 'draft' | 'archived';
export type ProjectState = 'draft' | 'in-review' | 'ready';

/** The eight-state publishing lifecycle from the studio's flow map. */
export type LifecycleState =
  | 'draft'
  | 'submitted'
  | 'in-review'
  | 'approved'
  | 'published'
  | 'changes-requested'
  | 'rejected'
  | 'unpublished'
  | 'superseded';

export type ProjectSeal = {
  /** SHA-256 of the normalised geometry at submission. */
  hash: string;
  at: string;
  by: string;
  version: number;
};

export type ProjectReview = {
  id: string;
  actor: string;
  action: string;
  note?: string;
  at: string;
};

export type ProjectShare = {
  token: string;
  createdAt: string;
  expiresAt: string;
  revoked?: boolean;
};

/** Public-facing detail a person can add to their account. No image uploads. */
export type UserProfile = {
  headline?: string;
  studio?: string;
  bio?: string;
  location?: string;
  years?: number;
  specialties?: string[];
  available?: boolean;
  website?: string;
  phone?: string;
  /** Cover image URL or local data URL for the public designer profile. */
  bannerUrl?: string;
  bannerData?: string;
  /** External image URL, entered by the designer. */
  avatarUrl?: string;
  /** Local data URL from a picked file. Stored on this device, never uploaded. */
  avatarData?: string;
};

/** The picture a profile should show, or null to fall back to a monogram. */
export function profileImage(profile?: UserProfile): string | null {
  return safeImageSrc(profile?.avatarData || profile?.avatarUrl);
}

export type UserRecord = {
  id: string;
  name: string;
  email: string;
  role: Role;
  source: 'password';
  /** Local digest while the API is being built. The API will own real hashing. */
  secret: string;
  createdAt: string;
  profile?: UserProfile;
  /** Soft delete: the account is hidden from the studio but the email stays reserved. */
  deletedAt?: string;
  /** Server verification status when known. */
  isVerified?: boolean;
};

/** A tombstone blocks the same email from registering again after account deletion. */
export type DeletedAccount = {
  email: string;
  deletedAt: string;
  reason?: string;
};

export type Product = {
  id: string;
  name: string;
  category: string;
  w: number;
  d: number;
  h: number;
  material: string;
  /** Budget guide in NPR — the studio does not sell the piece. */
  price: number;
  state: ProductState;
  updatedAt: string;
};

export type Category = { id: string; name: string };

export type ProjectRecord = {
  id: string;
  name: string;
  owner: string;
  ownerId: string;
  status: ProjectState;
  rooms: number;
  area: number;
  updatedAt: string;
  /** User ids that marked the plan with a heart. Public attention, no payments. */
  likes?: string[];
  /** Marketplace listing, moderated by an admin before it goes public. */
  listing?: {
    price: number;
    status: 'pending' | 'published' | 'rejected';
    note?: string;
    /** Admin pricing guidance shown to the plan owner. */
    pricingNote?: string;
    suggestedPrice?: number;
  };
  /** True when only the public preview drawing is loaded (needs purchase). */
  preview?: boolean;
  /** Private-by-default publishing state. Older records fall back to `status`. */
  lifecycle?: LifecycleState;
  /** The sealed version that went to review. */
  seal?: ProjectSeal;
  /** Append-only review history, newest first. */
  reviews?: ProjectReview[];
  /** A copy of another published plan keeps a credit to the original author. */
  copiedFrom?: { projectId: string; owner: string };
  publishedAt?: string;
  /** Server-issued, expiring, revocable read-only link. */
  share?: ProjectShare;
  /** Set when a newer version replaces this published plan. */
  supersededBy?: string;
  /** First-time authors and similarity flags need the owner's sign-off. */
  escalated?: boolean;
  /** Active invitation on someone else's plan (never inferred from client ids). */
  invited?: boolean;
  invitedExpiresAt?: string;
  /** Market/admin record mirrored from the shared server; never pushed back. */
  remoteOnly?: boolean;
};

export function lifecycleOf(project: Pick<ProjectRecord, 'status' | 'lifecycle'>): LifecycleState {
  if (project.lifecycle) return project.lifecycle;
  return project.status === 'ready' ? 'published' : project.status === 'in-review' ? 'in-review' : 'draft';
}

export function lifecycleLabel(state: LifecycleState): string {
  const labels: Record<LifecycleState, string> = {
    draft: 'Draft',
    submitted: 'Submitted',
    'in-review': 'In review',
    approved: 'Approved',
    published: 'Published',
    'changes-requested': 'Changes requested',
    rejected: 'Rejected',
    unpublished: 'Unpublished',
    superseded: 'Superseded',
  };
  return labels[state];
}

/** The simplified status used by older cards and filters. */
export function statusForLifecycle(state: LifecycleState): ProjectState {
  if (state === 'published') return 'ready';
  if (state === 'submitted' || state === 'in-review' || state === 'approved') return 'in-review';
  return 'draft';
}

export type Activity = { id: string; actor: string; actorId?: string; action: string; at: string };

export type Db = {
  users: UserRecord[];
  products: Product[];
  categories: Category[];
  projects: ProjectRecord[];
  activity: Activity[];
  deletedAccounts?: DeletedAccount[];
};

const KEY = 'kotha:studio-db:v2';
const listeners = new Set<() => void>();
let cache: Db | null = null;

export function uid(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${random}`;
}

/**
 * Local-only digest used for accounts created before PBKDF2 was added.
 * Legacy local digests are upgraded on login; server passwords use bcrypt.
 */
export function localHash(value: string): string {
  let hash = 0x811c9dc5;
  const salted = `kotha::${value}`;
  for (let i = 0; i < salted.length; i++) {
    hash ^= salted.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) =>
  new Uint8Array(atob(value).split('').map((char) => char.charCodeAt(0)));

/** Salted, 150k-iteration PBKDF2 for the device-level account store. */
export async function hashPassword(value: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$150000$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(value: string, stored: string): Promise<boolean> {
  if (!stored.startsWith('pbkdf2$')) return stored === localHash(value);
  const [, iterations, saltText, hashText] = stored.split('$');
  try {
    const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: fromBase64(saltText), iterations: Number(iterations), hash: 'SHA-256' },
        key,
        256,
      ),
    );
    const expected = fromBase64(hashText);
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

/** Returns an error message, or null when the password is acceptable. */
export function passwordIssue(value: string): string | null {
  if (value.length < 12) return 'Use at least 12 characters.';
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value)) return 'Mix upper and lower case letters.';
  if (!/\d/.test(value)) return 'Include at least one number.';
  if (!/[^A-Za-z0-9]/.test(value)) return 'Include one symbol, such as ! or #.';
  if (/\s/.test(value)) return 'Avoid spaces in the password.';
  return null;
}

/**
 * Nothing in the client can provision an admin. Administrator accounts are
 * created server-side only; the old public invite constant has been removed.
 */

/**
 * Catalogue pieces added after the first release. Kept separate so an existing
 * local database can receive them without losing any edits to the old entries.
 */
const CATEGORY_ADDITIONS: Category[] = [
  { id: 'cat_structural', name: 'Structural' },
  { id: 'cat_bedroom', name: 'Bedroom' },
  { id: 'cat_bath', name: 'Bath' },
  { id: 'cat_kitchen', name: 'Kitchen' },
  { id: 'cat_decor', name: 'Decor' },
];

const CATALOG_ADDITIONS: Product[] = [
  ['prd_armchair', 'Reading armchair', 'Seating', 820, 840, 760, 'Linen, oak', 46000],
  ['prd_bench', 'Dining bench', 'Seating', 1500, 380, 450, 'Sal wood', 18000],
  ['prd_ottoman', 'Round ottoman', 'Seating', 620, 620, 420, 'Wool, foam', 14500],
  ['prd_coffee', 'Coffee table', 'Tables', 1100, 600, 400, 'Walnut, glass', 26000],
  ['prd_desk', 'Writing desk', 'Tables', 1300, 650, 740, 'Teak, steel', 38000],
  ['prd_side', 'Side table', 'Tables', 450, 450, 520, 'Ash', 9500],
  ['prd_wardrobe', 'Wardrobe, two door', 'Storage', 1200, 600, 2100, 'Plywood, laminate', 47000],
  ['prd_bookshelf', 'Low bookshelf', 'Storage', 1800, 350, 900, 'Pine', 24000],
  ['prd_console', 'Console table', 'Storage', 1200, 350, 800, 'Mango wood', 21000],
  ['prd_pendant', 'Pendant light', 'Lighting', 420, 420, 320, 'Brass, opal glass', 12500],
  ['prd_tablelamp', 'Table lamp', 'Lighting', 280, 280, 540, 'Ceramic, linen', 7800],
  ['prd_planter', 'Planter, tall', 'Plant', 420, 420, 900, 'Terracotta', 3200],
  ['prd_palm', 'Areca palm', 'Plant', 600, 600, 1700, 'Dypsis lutescens', 4800],
  ['prd_runner', 'Hall runner', 'Textile', 2400, 800, 10, 'Wool, cotton warp', 16000],
  ['prd_curtain', 'Linen curtain', 'Textile', 1400, 120, 2400, 'Washed linen', 11000],
  ['prd_bed_king', 'King bed', 'Bedroom', 1930, 2030, 950, 'Teak, cotton', 112000],
  ['prd_nightstand', 'Nightstand', 'Bedroom', 480, 400, 550, 'Teak', 12500],
  ['prd_dresser', 'Six-drawer dresser', 'Bedroom', 1600, 450, 800, 'Walnut veneer', 52000],
  ['prd_bathtub', 'Freestanding tub', 'Bath', 1700, 800, 580, 'Acrylic', 68000],
  ['prd_vanity', 'Vanity, single basin', 'Bath', 900, 500, 850, 'Ceramic, oak', 34000],
  ['prd_shower', 'Shower tray', 'Bath', 900, 900, 60, 'Stone resin', 22000],
  ['prd_kitchen_run', 'Kitchen run, 3 unit', 'Kitchen', 1800, 600, 900, 'Plywood, quartz', 96000],
  ['prd_island', 'Kitchen island', 'Kitchen', 1600, 900, 900, 'Oak, quartz', 74000],
  ['prd_fridge', 'Refrigerator', 'Kitchen', 700, 700, 1850, 'Steel', 88000],
  ['prd_mirror', 'Wall mirror', 'Decor', 800, 60, 1600, 'Oak, glass', 15500],
  ['prd_art', 'Framed print', 'Decor', 600, 40, 800, 'Paper, oak', 6500],
  ['prd_column_300', 'Structural column, 300', 'Structural', 300, 300, 2800, 'RCC', 0],
  ['prd_column_450', 'Structural column, 450', 'Structural', 450, 450, 2800, 'RCC', 0],
  ['prd_shelf_decor', 'Object shelf', 'Decor', 900, 220, 40, 'Brass', 7200],
].map(([id, name, category, w, d, h, material, price]) => ({
  id: id as string,
  name: name as string,
  category: category as string,
  w: w as number,
  d: d as number,
  h: h as number,
  material: material as string,
  price: price as number,
  state: 'published' as ProductState,
  updatedAt: '2026-11-24T10:00:00+05:45',
}));

function seed(): Db {
  return {
    // No seeded accounts. Every account is created through signup, so the
    // product never depends on a demo login.
    users: [],
    categories: [
      { id: 'cat_seating', name: 'Seating' },
      { id: 'cat_tables', name: 'Tables' },
      { id: 'cat_storage', name: 'Storage' },
      { id: 'cat_lighting', name: 'Lighting' },
      { id: 'cat_plant', name: 'Plant' },
      { id: 'cat_textile', name: 'Textile' },
      ...CATEGORY_ADDITIONS,
    ],
    products: [
      ...CATALOG_ADDITIONS,
      {
        id: 'prd_sofa',
        name: 'Two-seat sofa',
        category: 'Seating',
        w: 1840,
        d: 860,
        h: 780,
        material: 'Wool, beech frame',
        price: 89500,
        state: 'published',
        updatedAt: '2026-11-21T11:20:00+05:45',
      },
      {
        id: 'prd_chair',
        name: 'Lounge chair',
        category: 'Seating',
        w: 760,
        d: 800,
        h: 720,
        material: 'Oak, canvas',
        price: 42000,
        state: 'published',
        updatedAt: '2026-11-20T15:02:00+05:45',
      },
      {
        id: 'prd_table',
        name: 'Dining table',
        category: 'Tables',
        w: 1600,
        d: 900,
        h: 750,
        material: 'Sal wood',
        price: 54000,
        state: 'published',
        updatedAt: '2026-11-19T09:48:00+05:45',
      },
      {
        id: 'prd_shelf',
        name: 'Open shelving',
        category: 'Storage',
        w: 900,
        d: 320,
        h: 1800,
        material: 'Pine, steel pins',
        price: 32000,
        state: 'published',
        updatedAt: '2026-11-18T13:10:00+05:45',
      },
      {
        id: 'prd_lamp',
        name: 'Floor lamp',
        category: 'Lighting',
        w: 380,
        d: 380,
        h: 1620,
        material: 'Brass, linen shade',
        price: 18500,
        state: 'published',
        updatedAt: '2026-11-17T17:35:00+05:45',
      },
      {
        id: 'prd_fig',
        name: 'Fiddle-leaf fig',
        category: 'Plant',
        w: 520,
        d: 520,
        h: 1500,
        material: 'Ficus lyrata, terracotta',
        price: 4200,
        state: 'published',
        updatedAt: '2026-11-16T10:05:00+05:45',
      },
      {
        id: 'prd_chaise',
        name: 'Chaise, three-seat',
        category: 'Seating',
        w: 2900,
        d: 980,
        h: 760,
        material: 'Bouclé, walnut',
        price: 124000,
        state: 'published',
        updatedAt: '2026-11-22T12:12:00+05:45',
      },
      {
        id: 'prd_bed',
        name: 'Platform bed',
        category: 'Storage',
        w: 1600,
        d: 2000,
        h: 900,
        material: 'Teak, cotton',
        price: 98000,
        state: 'draft',
        updatedAt: '2026-11-23T08:30:00+05:45',
      },
      {
        id: 'prd_sideboard',
        name: 'Sideboard',
        category: 'Storage',
        w: 1500,
        d: 420,
        h: 750,
        material: 'Walnut veneer',
        price: 61000,
        state: 'published',
        updatedAt: '2026-11-15T14:22:00+05:45',
      },
      {
        id: 'prd_rug',
        name: 'Wool rug',
        category: 'Textile',
        w: 2400,
        d: 1700,
        h: 12,
        material: 'Hand-knotted wool',
        price: 34000,
        state: 'published',
        updatedAt: '2026-11-14T11:55:00+05:45',
      },
      {
        id: 'prd_stool',
        name: 'Workshop stool',
        category: 'Seating',
        w: 380,
        d: 380,
        h: 450,
        material: 'Ash, jute seat',
        price: 8600,
        state: 'archived',
        updatedAt: '2026-11-10T10:00:00+05:45',
      },
    ],
    projects: [],
    activity: [],
    deletedAccounts: [],
  };
}

const PROMOTE_KEY = 'kotha:admin-promote-done:v2';
const BOOTSTRAP_ADMINS = OWNER_EMAILS;

function read(): Db {
  if (typeof window === 'undefined') return seed();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return seed();
    const parsed = JSON.parse(raw) as Partial<Db>;
    if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.users)) return seed();
    const db: Db = {
      users: parsed.users,
      products: parsed.products,
      categories: parsed.categories ?? [],
      projects: parsed.projects ?? [],
      activity: parsed.activity ?? [],
      deletedAccounts: parsed.deletedAccounts ?? [],
    };

    // Catalogue growth: add the pieces and groups introduced after this local
    // database was first saved. Existing entries are left untouched.
    const missingProducts = CATALOG_ADDITIONS.filter(
      (entry) => !db.products.some((product) => product.id === entry.id),
    );
    const missingCategories = CATEGORY_ADDITIONS.filter(
      (entry) => !db.categories.some((category) => category.id === entry.id),
    );
    if (missingProducts.length || missingCategories.length) {
      db.products = [...db.products, ...missingProducts];
      db.categories = [...db.categories, ...missingCategories];
      window.localStorage.setItem(KEY, JSON.stringify(db));
    }

    // The owner address was once entered with an extra "k". Move that local
    // account onto the correct address so its plans and profile are kept.
    const TYPO_KEY = 'kotha:owner-email-fix:v1';
    if (!window.localStorage.getItem(TYPO_KEY)) {
      const typo = 'reikuozak96@gmail.com';
      const correct = OWNER_EMAIL;
      const hasCorrect = db.users.some((entry) => entry.email.trim().toLowerCase() === correct);
      if (!hasCorrect) {
        db.users = db.users.map((entry) =>
          entry.email.trim().toLowerCase() === typo ? { ...entry, email: correct } : entry,
        );
      }
      window.localStorage.setItem(TYPO_KEY, '1');
      window.localStorage.setItem(KEY, JSON.stringify(db));
    }

    // One-time local bootstrap so the project owner can reach /admin.
    if (!window.localStorage.getItem(PROMOTE_KEY)) {
      db.users = db.users.map((entry) =>
        BOOTSTRAP_ADMINS.includes(entry.email.trim().toLowerCase())
          ? { ...entry, role: 'admin' }
          : entry,
      );
      window.localStorage.setItem(PROMOTE_KEY, '1');
      window.localStorage.setItem(KEY, JSON.stringify(db));
    }

    return db;
  } catch {
    return seed();
  }
}

export function getDb(): Db {
  if (!cache) cache = read();
  return cache;
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeDb(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDb(): Db {
  return useSyncExternalStore(subscribeDb, getDb, getDb);
}

let storageFullWarned = false;

export function mutate(fn: (db: Db) => Db): void {
  cache = fn(getDb());
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Quota exceeded must not fail silently: the in-memory session keeps
    // working, but a reload would lose this work. Say so once per session.
    if (!storageFullWarned) {
      storageFullWarned = true;
      console.warn('[kotha] browser storage is full; changes will not survive a reload.');
      pushNotice('Browser storage is full on this device — changes may not survive a reload. Free space or remove old plans/photos.', 'error');
    }
  }
  emit();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('kotha:db-changed'));
}

export function withActivity(db: Db, actor: string, action: string): Db {
  const actorId = db.users.find((entry) => entry.name === actor)?.id;
  const entry: Activity = {
    id: uid('act'),
    actor,
    actorId,
    action,
    at: new Date().toISOString(),
  };
  return { ...db, activity: [entry, ...db.activity].slice(0, 500) };
}

/** A heart is an attention signal, not a purchase or an order. */
export function toggleLike(projectId: string, userId: string): void {
  mutate((current) => ({
    ...current,
    projects: current.projects.map((project) => {
      if (project.id !== projectId) return project;
      const likes = project.likes ?? [];
      const liked = likes.includes(userId);
      return {
        ...project,
        likes: liked ? likes.filter((id) => id !== userId) : [...likes, userId],
      };
    }),
  }));
}

export function setListing(projectId: string, listing: NonNullable<ProjectRecord['listing']>): void {
  mutate((current) => ({
    ...current,
    projects: current.projects.map((project) =>
      project.id === projectId ? { ...project, listing, updatedAt: new Date().toISOString() } : project,
    ),
  }));
}

export function resetDb(): void {
  cache = seed();
  try {
    window.localStorage.removeItem(KEY);
  } catch {}
  emit();
}

export function newProduct(
  input: Pick<Product, 'name' | 'category' | 'w' | 'd' | 'h' | 'material' | 'price' | 'state'>,
): Product {
  return {
    id: uid('prd'),
    ...input,
    updatedAt: new Date().toISOString(),
  };
}

export const roleLabel = (role: Role): string =>
  role === 'admin' ? 'Admin' : role === 'designer' ? 'Designer' : 'Client';

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatNpr(value: number): string {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(value);
}

export type UiSettings = {
  notifications: boolean;
  notifActivity: boolean;
  notifListings: boolean;
  notifHandover: boolean;
};

const SETTINGS_KEY = 'kotha:settings';
const SETTINGS_DEFAULT: UiSettings = {
  notifications: true,
  notifActivity: true,
  notifListings: true,
  notifHandover: true,
};

export function getUiSettings(): UiSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...SETTINGS_DEFAULT };
    return { ...SETTINGS_DEFAULT, ...JSON.parse(raw) };
  } catch {
    return { ...SETTINGS_DEFAULT };
  }
}

export function setUiSetting<K extends keyof UiSettings>(key: K, value: UiSettings[K]): void {
  const next = { ...getUiSettings(), [key]: value };
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent('kotha:settings'));
}

export function pushNotice(message: string, tone: 'ok' | 'error' | 'info' = 'info'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('kotha:notice', {
      detail: { id: Date.now() + Math.random(), message, tone },
    }),
  );
}

/** Clear local sessions and throttling counters on this device. */
export function signOutAll(): void {
  try {
    window.localStorage.removeItem('kotha:session');
    window.sessionStorage.removeItem('kotha:session');
    window.localStorage.removeItem('kotha:auth-attempts');
  } catch {}
}
