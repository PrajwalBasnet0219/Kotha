import { getDb, mutate, withActivity, uid, statusForLifecycle, lifecycleOf, isOwnerEmail, type LifecycleState, type ProjectRecord } from './store';
import { createServerShare, revokeServerShare } from './studioSync';
import { polygonArea, wallLength } from '../blueprint/geometry';
import type { BlueprintDoc } from '../blueprint/types';

const keyFor = (projectId: string) => `kotha:blueprint:${projectId}`;

export function readDoc(projectId: string): BlueprintDoc | null {
  try {
    const raw = window.localStorage.getItem(keyFor(projectId));
    if (!raw) return null;
    return JSON.parse(raw) as BlueprintDoc;
  } catch {
    return null;
  }
}

function round(value: number): number {
  return Math.round(value);
}

/**
 * True totals from the drawing itself: indoor-room count and floor area
 * (m², balconies/stairs excluded — same basis as the editor estimates).
 * The stored project fields start at rooms=1/area=0 and were never updated,
 * which is why market cards showed a misleading "uncalibrated".
 */
function totalsFromDoc(doc: BlueprintDoc): { rooms: number; area: number } {
  let rooms = 0;
  let areaMm2 = 0;
  for (const floor of doc.floors) {
    for (const room of floor.rooms) {
      if (room.kind !== 'room') continue;
      rooms += 1;
      areaMm2 += Math.abs(polygonArea(room.points));
    }
  }
  return { rooms, area: areaMm2 / 1_000_000 };
}

/**
 * A stable fingerprint of the geometry only — ids, timestamps and colours are
 * stripped so the same plan submitted twice produces the same hash.
 */
function normalised(doc: BlueprintDoc): string {
  return JSON.stringify(
    doc.floors.map((floor) => ({
      walls: floor.walls
        .map((wall) => ({
          a: [round(wall.a.x), round(wall.a.y)],
          b: [round(wall.b.x), round(wall.b.y)],
          curve: wall.curve ? [round(wall.curve.x), round(wall.curve.y)] : null,
          t: round(wall.thickness),
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      rooms: floor.rooms
        .map((room) => ({
          points: room.points.map((point) => [round(point.x), round(point.y)]),
          kind: room.kind,
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      openings: floor.openings
        .map((opening) => ({
          kind: opening.kind,
          offset: round(opening.offset),
          width: round(opening.width),
          height: round(opening.height),
          sill: round(opening.sill),
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      furniture: floor.furniture
        .map((item) => ({
          product: item.productId,
          x: round(item.x),
          y: round(item.y),
          w: round(item.w),
          d: round(item.d),
          r: round(item.rotation),
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    })),
  );
}

export async function fingerprintDoc(doc: BlueprintDoc): Promise<string> {
  const bytes = new TextEncoder().encode(normalised(doc));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export type CheckResult = {
  ok: boolean;
  issues: string[];
  warnings: string[];
  hash: string;
  rooms: number;
  area: number;
};

/** Reports a real step only after the studio has completed it. */
export type PublishProgress = (step: string) => void;

/** The automated gate from the publishing flow: no review, no publish. */
export async function runChecks(
  project: ProjectRecord,
  dbProjects: ProjectRecord[],
  progress?: PublishProgress,
): Promise<CheckResult> {
  const price = Number(project.listing?.price ?? 0);
  if (!Number.isFinite(price) || price <= 0) {
    return {
      ok: false,
      issues: ['Set a guide price before submitting for review.'],
      warnings: [],
      hash: '',
      rooms: 0,
      area: 0,
    };
  }
  progress?.('Guide price checked');
  const doc = readDoc(project.id);
  const issues: string[] = [];
  const warnings: string[] = [];

  if (!doc || !doc.floors.length) {
    return { ok: false, issues: ['There is no saved blueprint for this plan yet.'], warnings, hash: '', rooms: 0, area: 0 };
  }
  progress?.('Saved blueprint read');

  let rooms = 0;
  let area = 0;
  doc.floors.forEach((floor) => {
    rooms += floor.rooms.length;
    floor.rooms.forEach((room) => {
      const points = room.points;
      if (points.length < 3) {
        issues.push(`${floor.name}: “${room.name}” has fewer than three corners.`);
        return;
      }
      let sum = 0;
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        sum += a.x * b.y - b.x * a.y;
      }
      const m2 = Math.abs(sum / 2) / 1_000_000;
      area += m2;
      if (m2 < 0.5) issues.push(`${floor.name}: “${room.name}” is smaller than half a square metre.`);
    });
    floor.walls.forEach((wall) => {
      const length = wallLength(wall);
      if (length < 300) issues.push(`${floor.name}: a wall is shorter than 300 mm.`);
      if (!Number.isFinite(length)) issues.push(`${floor.name}: a wall has invalid coordinates.`);
    });
    floor.openings.forEach((opening) => {
      const wall = floor.walls.find((entry) => entry.id === opening.wallId);
      if (!wall) {
        issues.push(`${floor.name}: an opening is not attached to a wall.`);
        return;
      }
      const length = wallLength(wall);
      if (opening.width < 300 || opening.width > length) {
        issues.push(`${floor.name}: an opening does not fit its wall.`);
      }
    });
  });
  progress?.(`Measured ${rooms} room${rooms === 1 ? '' : 's'} · ${area.toFixed(2)} m²`);

  if (!rooms && !doc.floors.some((floor) => floor.walls.length)) {
    issues.push('The sheet is empty. Draw at least one room or wall before submitting.');
  }

  const hash = await fingerprintDoc(doc);
  progress?.('Geometry fingerprinted');

  const duplicate = dbProjects.find(
    (entry) =>
      entry.id !== project.id &&
      entry.seal?.hash === hash &&
      ['published', 'approved', 'in-review'].includes(entry.lifecycle ?? ''),
  );
  if (duplicate) {
    warnings.push(
      `Similarity flag: this geometry matches “${duplicate.name}” by ${duplicate.owner}. Copies must carry credit.`,
    );
  }
  progress?.('Compared with the published library');

  return { ok: issues.length === 0, issues, warnings, hash, rooms, area };
}


function sessionAdmin(): ReturnType<typeof getDb>['users'][number] | undefined {
  let sessionId: string | null = null;
  try {
    const raw = window.localStorage.getItem('kotha:session') ?? window.sessionStorage.getItem('kotha:session');
    if (raw) {
      const session = JSON.parse(raw) as { userId?: string; exp?: number };
      if (session.exp && session.exp < Date.now()) return undefined;
      sessionId = session.userId ?? null;
    }
  } catch {
    return undefined;
  }
  if (!sessionId) return undefined;
  const user = getDb().users.find((entry) => entry.id === sessionId);
  if (!user || user.deletedAt) return undefined;
  return user.role === 'admin' || isOwnerEmail(user.email) ? user : undefined;
}

function stamp(project: ProjectRecord, actor: string, action: string, note?: string): ProjectRecord {
  // Omit the key entirely when there is no note: a null/undefined note in
  // the sync payload is rejected by the server and blocks every plan.
  const entry = { id: uid('rev'), actor, action, ...(note ? { note } : {}), at: new Date().toISOString() };
  return { ...project, reviews: [entry, ...(project.reviews ?? [])].slice(0, 60) };
}

/**
 * Monotonic updatedAt: ISO timestamps have millisecond resolution, so two
 * edits in the same millisecond (fast CI runners, quick double actions)
 * would produce equal stamps — which sync treats as "not newer" and can
 * drop. Guarantee strictly-increasing stamps per project.
 */
function nextUpdatedAt(previous?: string): string {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : NaN;
  const ts = Number.isFinite(prev) && prev >= now ? prev + 1 : now;
  return new Date(ts).toISOString();
}

function setState(project: ProjectRecord, state: LifecycleState): ProjectRecord {
  return {
    ...project,
    lifecycle: state,
    status: statusForLifecycle(state),
    updatedAt: nextUpdatedAt(project.updatedAt),
  };
}

export type SubmitResult = CheckResult & { ok: boolean };

export async function submitForReview(
  project: ProjectRecord,
  actor: string,
  allProjects: ProjectRecord[],
  progress?: PublishProgress,
): Promise<SubmitResult> {
  const checks = await runChecks(project, allProjects, progress);
  if (!checks.ok) return checks;

  // Refresh the stored totals from the drawing at submission time, so the
  // sealed record (and every market/admin card built from it) carries the
  // real room count and area instead of the creation-time placeholders.
  const doc = readDoc(project.id);
  const totals = doc ? totalsFromDoc(doc) : null;

  const firstTime = !allProjects.some(
    (entry) =>
      entry.id !== project.id &&
      entry.ownerId === project.ownerId &&
      (entry.lifecycle === 'published' || entry.lifecycle === 'approved'),
  );
  const escalated = firstTime || checks.warnings.length > 0;
  const version = (project.seal?.version ?? 0) + 1;
  progress?.(`Checked owner history · ${escalated ? 'owner sign-off flagged' : 'standard review'}`);

  mutate((current) =>
    withActivity(
      {
        ...current,
        projects: current.projects.map((entry) => {
          if (entry.id !== project.id) return entry;
          const sealed: ProjectRecord = {
            ...setState(entry, 'in-review'),
            ...(totals ? { rooms: totals.rooms, area: totals.area } : {}),
            seal: {
              hash: checks.hash,
              at: new Date().toISOString(),
              by: actor,
              version,
            },
            escalated,
            reviews: [
              {
                id: uid('rev'),
                actor,
                action: 'Submitted and sealed',
                note: `${checks.rooms} rooms · ${checks.area.toFixed(2)} m²${escalated ? ' · escalated for owner sign-off' : ''}${checks.warnings.length ? ` · ${checks.warnings[0]}` : ''}`,
                at: new Date().toISOString(),
              },
              ...(entry.reviews ?? []),
            ].slice(0, 60),
          };
          return sealed;
        }),
      },
      actor,
      `submitted “${project.name}” for review`,
    ),
  );

  progress?.(`Sealed v${version} and queued for admin review`);
  return checks;
}

export type Decision = 'approve' | 'changes' | 'reject' | 'publish' | 'unpublish' | 'supersede';

export function reviewProject(
  project: ProjectRecord,
  actor: string,
  decision: Decision,
  note?: string,
  progress?: PublishProgress,
): { ok: boolean; error?: string } {
  const state = lifecycleOf(project);
  if (decision === 'approve') {
    if (!['submitted', 'in-review'].includes(state)) {
      return { ok: false, error: 'This plan must be submitted for review first.' };
    }
    if (project.escalated) {
      return { ok: false, error: 'This plan was escalated. The owner must sign it off.' };
    }
  }
  if (decision === 'publish' && state !== 'approved') {
    return { ok: false, error: 'Approve this version before publishing it.' };
  }
  if (decision === 'publish' && !(Number(project.listing?.price ?? 0) > 0)) {
    return { ok: false, error: 'Set a guide price before publishing this plan.' };
  }
  const admin = sessionAdmin();
  if (!admin) return { ok: false, error: 'Admin review is required.' };
  if (admin.id === project.ownerId) return { ok: false, error: 'The plan author cannot sign off their own plan.' };
  progress?.('Reviewer access and plan state confirmed');

  mutate((current) =>
    withActivity(
      {
        ...current,
        projects: current.projects.map((entry) => {
          if (entry.id !== project.id) return entry;
          if (decision === 'approve') {
            return stamp(setState(entry, 'approved'), actor, 'Approved', note);
          }
          if (decision === 'changes') {
            return stamp(setState(entry, 'changes-requested'), actor, 'Changes requested', note);
          }
          if (decision === 'reject') {
            return stamp(setState(entry, 'rejected'), actor, 'Rejected', note);
          }
          if (decision === 'publish') {
            const published = stamp(setState(entry, 'published'), actor, 'Published to the library', note);
            return {
              ...published,
              publishedAt: new Date().toISOString(),
              listing: {
                ...(entry.listing ?? { price: 0, status: 'pending' as const }),
                price: entry.listing?.price ?? 0,
                status: 'published' as const,
                note: entry.listing?.note ?? '',
              },
            };
          }
          if (decision === 'unpublish') {
            const unpublished = stamp(setState(entry, 'unpublished'), actor, 'Unpublished', note);
            return {
              ...unpublished,
              listing: entry.listing ? { ...entry.listing, status: 'pending' as const } : entry.listing,
            };
          }
          return stamp(setState(entry, 'superseded'), actor, 'Superseded by a newer version', note);
        }),
      },
      actor,
      `${decision === 'approve' ? 'approved' : decision === 'changes' ? 'requested changes on' : decision === 'reject' ? 'rejected' : decision === 'publish' ? 'published' : decision === 'unpublish' ? 'unpublished' : 'superseded'} “${project.name}”`,
    ),
  );

  const action =
    decision === 'approve'
      ? 'Approved the sealed version'
      : decision === 'changes'
        ? 'Requested changes and returned the plan'
        : decision === 'reject'
          ? 'Rejected the plan'
          : decision === 'publish'
            ? 'Published the listing to the market'
            : decision === 'unpublish'
              ? 'Removed the listing from the market'
              : 'Marked the version superseded';
  progress?.(action);
  progress?.('Wrote the decision to the review log');
  return { ok: true };
}

/** Admin `ready`: publish only through review, escalated sign-off, and approval. */
export function adminPublishProject(
  project: ProjectRecord,
  actor: string,
  progress?: PublishProgress,
): { ok: boolean; error?: string } {
  const current = getDb().projects.find((entry) => entry.id === project.id) ?? project;
  const state = lifecycleOf(current);
  if (state === 'published') return { ok: true };
  if (!(Number(current.listing?.price ?? 0) > 0)) {
    return { ok: false, error: 'Set a guide price before publishing this plan.' };
  }
  progress?.('Guide price confirmed');
  const admin = sessionAdmin();
  if (!admin) return { ok: false, error: 'Admin review is required.' };
  if (admin.id === current.ownerId) return { ok: false, error: 'The plan author cannot sign off their own plan.' };
  if (state === 'approved') return reviewProject(current, actor, 'publish', undefined, progress);

  if (!['submitted', 'in-review'].includes(state)) {
    return { ok: false, error: 'Submit this plan for review before marking it ready.' };
  }

  let approvedProject: ProjectRecord | undefined;
  if (current.escalated) {
    const signedOff = ownerSignOff(current, actor, 'Escalated submission signed off for publishing.', progress);
    if (!signedOff.ok) return signedOff;
    approvedProject = getDb().projects.find((entry) => entry.id === current.id);
  } else {
    const approved = reviewProject(current, actor, 'approve', undefined, progress);
    if (!approved.ok) return approved;
    approvedProject = getDb().projects.find((entry) => entry.id === current.id);
  }

  return approvedProject
    ? reviewProject(approvedProject, actor, 'publish', undefined, progress)
    : { ok: false, error: 'Plan not found.' };
}

export function ownerSignOff(
  project: ProjectRecord,
  actor: string,
  note?: string,
  progress?: PublishProgress,
): { ok: boolean; error?: string } {
  const currentProject = getDb().projects.find((entry) => entry.id === project.id) ?? project;
  const admin = sessionAdmin();
  if (!admin) return { ok: false, error: 'Admin sign-off is required.' };
  if (admin.id === currentProject.ownerId) return { ok: false, error: 'The plan author cannot sign off their own plan.' };
  if (!['submitted', 'in-review'].includes(lifecycleOf(currentProject))) {
    return { ok: false, error: 'This plan must be submitted for review first.' };
  }
  if (!currentProject.escalated) return { ok: false, error: 'This plan is not awaiting owner sign-off.' };
  progress?.('Escalated submission confirmed');

  mutate((current) =>
    withActivity(
      {
        ...current,
        projects: current.projects.map((entry) =>
          entry.id === currentProject.id
            ? stamp(setState(entry, 'approved'), actor, 'Owner sign-off', note ?? 'Escalated submission signed off.')
            : entry,
        ),
      },
      actor,
      `signed off “${currentProject.name}”`,
    ),
  );
  progress?.('Recorded owner sign-off on the sealed version');
  progress?.('Wrote the sign-off to the review log');
  return { ok: true };
}

/**
 * Create a read-only link. The server issues the token so a client can never
 * mint a never-expiring public link; offline it falls back to a local token
 * that the next server sync will replace.
 */
export async function makeShare(project: ProjectRecord, days = 7): Promise<string> {
  const remote = await createServerShare(project.id, days);
  const now = Date.now();
  const share = remote ?? {
    token: [...crypto.getRandomValues(new Uint8Array(18))]
      .map((value) => value.toString(16).padStart(2, '0'))
      .join(''),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + days * 86_400_000).toISOString(),
    revoked: false,
  };
  mutate((current) => ({
    ...current,
    projects: current.projects.map((entry) =>
      entry.id === project.id ? { ...entry, share } : entry,
    ),
  }));
  return share.token;
}

export async function revokeShare(project: ProjectRecord): Promise<void> {
  await revokeServerShare(project.id);
  mutate((current) => ({
    ...current,
    projects: current.projects.map((entry) =>
      entry.id === project.id && entry.share ? { ...entry, share: { ...entry.share, revoked: true } } : entry,
    ),
  }));
}

/** Copy a published plan into a fresh private draft, carrying the credit. */
export function copyPublished(project: ProjectRecord, actor: string, ownerId: string): string {
  const source = readDoc(project.id);
  const id = uid('prj');
  const name = `${project.name} (copy)`;
  const copy: ProjectRecord = {
    id,
    name,
    owner: actor,
    ownerId,
    status: 'draft',
    lifecycle: 'draft',
    rooms: project.rooms,
    area: project.area,
    updatedAt: new Date().toISOString(),
    copiedFrom: { projectId: project.id, owner: project.owner },
    reviews: [
      {
        id: uid('rev'),
        actor,
        action: 'Copied from the library',
        note: `Original by ${project.owner}. Credit stays on the copy.`,
        at: new Date().toISOString(),
      },
    ],
  };
  if (source) {
    try {
      window.localStorage.setItem(
        keyFor(id),
        JSON.stringify({ ...source, projectId: id, name, updatedAt: new Date().toISOString() }),
      );
    } catch {
      /* the copy still opens with a blank sheet */
    }
  }
  mutate((current) => withActivity({ ...current, projects: [copy, ...current.projects] }, actor, `used “${project.name}” as a copy`));
  return id;
}

export function logExport(project: ProjectRecord, actor: string, format: string) {
  mutate((current) => ({
    ...current,
    projects: current.projects.map((entry) =>
      entry.id === project.id ? stamp(entry, actor, 'Exported', `${format} · watermarked`) : entry,
    ),
  }));
}

export function shareIsLive(project: ProjectRecord): boolean {
  const share = project.share;
  if (!share || share.revoked) return false;
  return new Date(share.expiresAt).getTime() > Date.now();
}
