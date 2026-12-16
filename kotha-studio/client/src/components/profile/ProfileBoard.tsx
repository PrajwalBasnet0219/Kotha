import { Link } from 'react-router-dom';
import { formatDate, roleLabel, useDb, type UserRecord } from '../../lib/store';
import { Availability, Monogram } from './ProfileCard';
import { MiniPlan } from '../landing/MiniPlan';

type Props = {
  user: UserRecord;
  /** Show account actions and shortcuts (own profile only). */
  own?: boolean;
  onEdit?: () => void;
  onSecurity?: () => void;
};

const progress: Record<string, number> = { draft: 28, 'in-review': 68, ready: 100 };

export function ProfileBoard({ user, own = false, onEdit, onSecurity }: Props) {
  const db = useDb();
  const profile = user.profile ?? {};
  const projects = db.projects.filter((project) => project.ownerId === user.id);
  const ready = projects.filter((project) => project.status === 'ready');
  const active = projects.filter((project) => project.status !== 'ready');
  const listed = projects.filter((project) => project.listing);
  const onMarket = projects.filter((project) => project.listing?.status === 'published');
  const marketTotal = db.projects.filter((project) => project.listing?.status === 'published').length;
  const likes = projects.reduce((sum, project) => sum + (project.likes?.length ?? 0), 0);
  const myActivity = db.activity.filter((entry) => entry.actor === user.name);
  const activity = myActivity.slice(0, 5);
  const isDesigner = user.role === 'designer';
  const avatar = profile.avatarData || profile.avatarUrl || null;
  // Board listing rules stuff.
  const shown = isDesigner ? ready : projects;

  const stats = isDesigner
    ? [
        { label: 'Active plans', value: active.length, note: 'on the board' },
        { label: 'On the market', value: onMarket.length, note: 'approved listings' },
        { label: 'Likes received', value: likes, note: 'across all plans' },
        { label: 'In practice', value: profile.years ?? '—', note: 'years' },
      ]
    : [
        { label: 'My plans', value: projects.length, note: 'saved on this device' },
        { label: 'Ready handovers', value: ready.length, note: 'drawn to scale' },
        { label: 'Likes received', value: likes, note: 'across your plans' },
        { label: 'Market plans', value: marketTotal, note: 'approved to browse' },
      ];

  return (
    <div className="board"
      onMouseMove={(e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-glow]');
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
        card.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
      }}>
      <aside className="board__side">
        <section data-glow className="board-card board-card--identity">
          <div className="board-monogram">
            <Monogram user={user} avatar={avatar} size="lg" />
          </div>
          <h2 className="board-name">{user.name}</h2>
          <span className="board-pill mono">{roleLabel(user.role)}</span>
          {isDesigner ? (
            <>
              <p className="board-identity__headline">
                {profile.headline || 'Interior designer'}
              </p>
              <p className="mono board-identity__rating">
                {likes} like{likes === 1 ? '' : 's'}
              </p>
              <Availability available={profile.available} />
            </>
          ) : (
            <p className="board-identity__headline">Planning a room, one sheet at a time.</p>
          )}
          <p className="mono board-identity__meta">{user.email}</p>
          <p className="mono board-identity__meta">
            {[profile.studio, profile.location].filter(Boolean).join(' · ')}
            {profile.phone ? ` · ${profile.phone}` : ''}
          </p>
          <p className="mono board-identity__since">Member since {formatDate(user.createdAt)}</p>
          <div className="board-identity__actions">
            {own && onEdit ? (
              <button type="button" className="btn btn--solid btn--sm" onClick={onEdit}>
                Edit profile
              </button>
            ) : null}
            {isDesigner ? (
              own ? (
                <Link className="btn btn--sm" to={`/designers/${user.id}`}>
                  Public page
                </Link>
              ) : (
                <Link className="btn btn--solid btn--sm" to="/studio">
                  Invite to a plan
                </Link>
              )
            ) : null}
            {own && onSecurity ? (
              <button type="button" className="btn btn--sm" onClick={onSecurity}>
                Change password
              </button>
            ) : null}
            {!own && isDesigner ? (
              <a className="btn btn--sm" href={`mailto:${user.email}`}>
                Email {user.name.split(' ')[0]}
              </a>
            ) : null}
          </div>
        </section>

        {isDesigner ? (
          <section data-glow className="board-card">
            <p className="mono board-card__title">About</p>
            <p className="board-about">
              {profile.bio ||
                'This designer has not written a bio yet. Their plans on the board speak for themselves.'}
            </p>
            {profile.specialties?.length ? (
              <ul className="tag-row board-tags">
                {profile.specialties.map((entry) => (
                  <li key={entry} className="tag mono">
                    {entry}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : (
          <section data-glow className="board-card">
            <p className="mono board-card__title">Details</p>
            <dl className="board-details">
              <div><dt>City</dt><dd>{profile.location || '—'}</dd></div>
              <div><dt>Phone</dt><dd>{profile.phone || '—'}</dd></div>
              <div><dt>Plans</dt><dd>{projects.length}</dd></div>
              <div><dt>Member since</dt><dd>{formatDate(user.createdAt)}</dd></div>
            </dl>
          </section>
        )}

        {own ? (
          <section data-glow className="board-card">
            <p className="mono board-card__title">Shortcuts</p>
            <ul className="board-shortcuts">
              <li>
                <Link to="/studio">
                  <span>Workspace</span>
                  <span className="mono">Plans →</span>
                </Link>
              </li>
              <li>
                <Link to="/market">
                  <span>Market</span>
                  <span className="mono">{marketTotal} approved →</span>
                </Link>
              </li>
              <li>
                <Link to="/settings">
                  <span>Settings</span>
                  <span className="mono">Theme, notifications →</span>
                </Link>
              </li>
              {isDesigner ? (
                <li>
                  <Link to={`/designers/${user.id}`}>
                    <span>Public page</span>
                    <span className="mono">As clients see it →</span>
                  </Link>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
      </aside>

      <div className="board__main">
        <div className="board-stats">
          {stats.map((stat) => (
            <section key={stat.label} data-glow className="board-card board-stat">
              <p className="mono board-stat__label">{stat.label}</p>
              <p className="board-stat__value">{stat.value}</p>
              <p className="mono board-stat__note">{stat.note}</p>
            </section>
          ))}
        </div>

        <section data-glow className="board-card">
          <div data-glow className="board-card__head">
            <p className="mono board-card__title">
              {isDesigner ? 'Ready plans' : 'My plans'}
            </p>
            {own ? (
              <Link className="btn btn--solid btn--sm" to="/studio">
                + New plan
              </Link>
            ) : null}
          </div>
          {shown.length ? (
            <div className="board-plan-grid">
              {shown.slice(0, 3).map((project) => (
                <article key={project.id} className="board-plan">
                  <div className="board-plan__thumb">
                    <MiniPlan />
                    <span className="board-plan__status mono">
                      {project.listing?.status === 'published' ? 'on market' : project.status}
                    </span>
                  </div>
                  <div className="board-plan__body">
                    <h3>{project.name}</h3>
                    <p className="mono">
                      {project.rooms} room{project.rooms === 1 ? '' : 's'} · {project.area.toFixed(1)} m²
                      {project.likes?.length
                        ? ` · ${project.likes.length} like${project.likes.length === 1 ? '' : 's'}`
                        : ''}
                    </p>
                    <div className="board-plan__bar" aria-hidden="true">
                      <span style={{ width: `${progress[project.status] ?? 28}%` }} />
                    </div>
                    <Link className="mono board-plan__open" to={`/blueprint/${project.id}`}>
                      Open sheet
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="mono board-empty">
              {isDesigner
                ? 'No plans handed over yet. Publish one from the workspace.'
                : 'No plans yet. Open the workspace and start a sheet.'}
            </p>
          )}
        </section>

        {isDesigner && listed.length ? (
          <section data-glow className="board-card">
            <div data-glow className="board-card__head">
              <p className="mono board-card__title">Market listings</p>
              <Link className="mono board-plan__open" to="/market">
                Open market →
              </Link>
            </div>
            <table className="board-table">
              <thead>
                <tr><th>Plan</th><th>Guide price</th><th>Status</th></tr>
              </thead>
              <tbody>
                {listed.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <Link className="link-btn" to={`/blueprint/${project.id}`}>
                        {project.name}
                      </Link>
                    </td>
                    <td className="mono">NPR {project.listing?.price.toLocaleString()}</td>
                    <td className="mono">
                      {project.listing?.status === 'published'
                        ? 'On the market'
                        : project.listing?.status === 'pending'
                          ? 'Awaiting approval'
                          : 'Rejected · resubmit'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        <section data-glow className="board-card">
          <div data-glow className="board-card__head">
            <p className="mono board-card__title">
              {isDesigner ? 'In progress' : 'Recent activity'}
            </p>
            <span className="mono board-card__count">
              {String(isDesigner ? active.length : myActivity.length).padStart(2, '0')}
            </span>
          </div>
          {isDesigner ? (
            active.length ? (
              <table className="board-table">
                <thead>
                  <tr><th>Plan</th><th>Updated</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {active.slice(0, 5).map((project) => (
                    <tr key={project.id}>
                      <td>{project.name}</td>
                      <td className="mono">{formatDate(project.updatedAt)}</td>
                      <td className="mono">{project.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mono board-empty">Every plan is handed over. Nothing in progress.</p>
            )
          ) : activity.length ? (
            <table className="board-table">
              <thead>
                <tr><th>Activity</th><th>Date</th></tr>
              </thead>
              <tbody>
                {activity.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.action}</td>
                    <td className="mono">{formatDate(entry.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mono board-empty">Nothing on the board yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
