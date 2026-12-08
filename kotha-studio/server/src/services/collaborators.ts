/** Email-plan invitations last 29 days; expired ids must be invited again. */
export const COLLABORATOR_INVITE_TTL_MS = 29 * 24 * 60 * 60 * 1000;

export type CollaboratorProject = {
  collaborators?: string[] | null;
  /** userId -> ISO expiry. Missing entries are not active invitations. */
  collaboratorExpiresAt?: Record<string, string | Date> | null;
};

function expiresAtFor(project: CollaboratorProject, userId: string): string | Date | undefined {
  const expirations = project.collaboratorExpiresAt ?? {};
  return expirations[userId];
}

export function activeCollaboratorIds(project: CollaboratorProject, now = Date.now()): string[] {
  return (project.collaborators ?? [])
    .map(String)
    .filter((id) => {
      const expiresAt = expiresAtFor(project, id);
      if (!expiresAt) return false;
      const time = new Date(expiresAt).getTime();
      return Number.isFinite(time) && time > now;
    });
}

export function isActiveCollaborator(project: CollaboratorProject, userId: string, now = Date.now()): boolean {
  return Boolean(userId && activeCollaboratorIds(project, now).includes(userId));
}

export function collaboratorExpiresAt(project: CollaboratorProject, userId: string): string | undefined {
  const expiresAt = expiresAtFor(project, userId);
  if (!expiresAt) return undefined;
  const time = new Date(expiresAt).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}
