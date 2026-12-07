import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useDb } from '../lib/store';
import { shareIsLive } from '../lib/publishing';

type Problem = {
  kicker: string;
  title: string;
  body: string;
};

/**
 * Landing point for the "7-day link" a plan owner copies from Publish.
 * `/plan/:id?share=<token>` checks the token, then opens the plan view-only.
 */
export function SharedPlan() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams] = useSearchParams();
  const db = useDb();

  const token = searchParams.get('share') ?? '';
  const project = db.projects.find((entry) => entry.id === projectId);

  let problem: Problem | null = null;
  if (!project) {
    problem = {
      kicker: 'Plan not found',
      title: 'This plan is not on this device.',
      body: 'Plans are stored in the browser where they were drawn. Open the link in the same browser the owner used, or ask them to share it another way.',
    };
  } else if (!project.share || !token || project.share.token !== token) {
    problem = {
      kicker: 'Link not valid',
      title: 'This link does not match the plan.',
      body: 'The link may have been copied incompletely, or a newer one replaced it. Ask the owner for a fresh link.',
    };
  } else if (project.share.revoked) {
    problem = {
      kicker: 'Link revoked',
      title: 'The owner turned this link off.',
      body: 'Ask them to create a new 7-day link.',
    };
  } else if (!shareIsLive(project)) {
    problem = {
      kicker: 'Link expired',
      title: 'This link has expired.',
      body: 'Share links last 7 days. Ask the owner to create a new one.',
    };
  }

  if (!problem && project) {
    return <Navigate to={`/blueprint/${project.id}?view=1`} replace />;
  }

  return (
    <section className="notfound">
      <p className="mono">{problem?.kicker}</p>
      <h1>{problem?.title}</h1>
      <p>{problem?.body}</p>
      <Link className="btn btn--solid" to="/studio">
        Back to the studio
      </Link>
    </section>
  );
}
