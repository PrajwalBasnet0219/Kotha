import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  formatDate,
  getUiSettings,
  roleLabel,
  setUiSetting,
  useDb,
  type UserRecord,
} from '../../lib/store';
import { NEW_ROOF, readDesignDefaults, writeDesignDefaults } from '../../blueprint/designDefaults';
import type { RoofType } from '../../blueprint/types';
import { Availability, Monogram } from './ProfileCard';
import { MiniPlan } from '../landing/MiniPlan';

type Props = {
  user: UserRecord;
  /** Show account actions and notification controls (own profile only). */
  own?: boolean;
  onEdit?: () => void;
  onSecurity?: () => void;
};

type NoticeKey = 'notifActivity' | 'notifListings' | 'notifHandover';

const progress: Record<string, number> = { draft: 28, 'in-review': 68, ready: 100 };

export function ProfileBoard({ user, own = false, onEdit, onSecurity }: Props) {
  const db = useDb();
  const [ui, setUi] = useState(getUiSettings());
  const profile = user.profile ?? {};
  const projects = db.projects.filter((project) => project.ownerId === user.id);
  const ready = projects.filter((project) => project.status === 'ready');
  const active = projects.filter((project) => project.status !== 'ready');
  const likes = projects.reduce((sum, project) => sum + (project.likes?.length ?? 0), 0);
  const activity = db.activity.filter((entry) => entry.actor === user.name).slice(0, 5);
  const isDesigner = user.role === 'designer';
  const avatar = profile.avatarData || profile.avatarUrl || null;
  const [defaults, setDefaults] = useState(readDesignDefaults);

  const saveDefaults = (next: ReturnType<typeof readDesignDefaults>) => {
    setDefaults(next);
    writeDesignDefaults(next);
  };

  const setDefaultRoofType = (value: string) => {
    saveDefaults({
      ...defaults,
      roof:
        value === 'none'
          ? null
          : { ...NEW_ROOF, ...defaults.roof, type: value as RoofType },
    });
  };

  const toggle = (key: NoticeKey) => {
    setUiSetting(key, !ui[key]);
    setUi({ ...ui, [key]: !ui[key] });
  };

  const stats = isDesigner
    ? [
        { label: 'Active plans', value: active.length, note: 'on the board' },
        { label: 'Ready plans', value: ready.length, note: 'handed over' },
        { label: 'Likes received', value: likes, note: 'across all plans' },
        { label: 'In practice', value: profile.years ?? '—', note: 'years' },
      ]
    : [
        { label: 'My plans', value: projects.length, note: 'saved on this device' },
        { label: 'Ready handovers', value: ready.length, note: 'drawn to scale' },
        { label: 'Plans liked', value: likes, note: 'public attention' },
        { label: 'Activity', value: db.activity.length, note: 'studio entries' },
      ];

  return (
    <div className="board">
      <aside className="board__side">
        <section className="board-card board-card--identity">
          <div className="board-monogram">
            <Monogram user={user} avatar={avatar} size="lg" />
          </div>
          <h2 className="board-name">{user.name}</h2>
          <span className="board-pill mono">{roleLabel(user.role)}</span>
          {isDesigner ? (
            <>
              <p className="board-identity__headline">
                {profile.headline || 'Interior designer · Kathmandu'}
              </p>
              <p className="mono board-identity__rating">
                ★ {(4.5 + Math.min(0.5, likes * 0.1)).toFixed(1)} · {likes || '—'} likes
              </p>
              <Availability available={profile.available} />
            </>
          ) : (
            <p className="board-identity__headline">Planning a room, one sheet at a time.</p>
          )}
          <p className="mono board-identity__meta">{user.email}</p>
          <p className="mono board-identity__meta">
            {[profile.studio, profile.location].filter(Boolean).join(' · ') || 'Kathmandu'}
            {profile.phone ? ` · ${profile.phone}` : ''}
          </p>
          <p className="mono board-identity__since">Member since {formatDate(user.createdAt)}</p>
          <div className="board-identity__actions">
            {own && onEdit ? (
              <button type="button" className="btn btn--solid btn--sm" onClick={onEdit}>
                Edit profile
              </button>
            ) : !own && isDesigner ? (
              <Link className="btn btn--solid btn--sm" to="/studio">
                Invite to a plan
              </Link>
            ) : null}
            {own && onSecurity ? (
              <button type="button" className="btn btn--sm" onClick={onSecurity}>
                Change password
              </button>
            ) : !own && isDesigner ? (
              <a className="btn btn--sm" href={`mailto:${user.email}`}>
                Email {user.name.split(' ')[0]}
              </a>
            ) : null}
          </div>
        </section>

        {isDesigner ? (
          <section className="board-card">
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
          <section className="board-card">
            <p className="mono board-card__title">Details</p>
            <dl className="board-details">
              <div><dt>Phone</dt><dd>{profile.phone || '—'}</dd></div>
              <div><dt>Units</dt><dd>Millimetres</dd></div>
              <div><dt>Language</dt><dd>English</dd></div>
              <div><dt>Time zone</dt><dd>Asia/Kathmandu</dd></div>
            </dl>
          </section>
        )}

        {own ? (
          <section className="board-card">
            <p className="mono board-card__title">Notifications</p>
            <label className="board-switch">
              <span>Plan activity</span>
              <input type="checkbox" checked={ui.notifActivity} onChange={() => toggle('notifActivity')} />
            </label>
            <label className="board-switch">
              <span>Listing approvals</span>
              <input type="checkbox" checked={ui.notifListings} onChange={() => toggle('notifListings')} />
            </label>
            <label className="board-switch">
              <span>Plan handovers</span>
              <input type="checkbox" checked={ui.notifHandover} onChange={() => toggle('notifHandover')} />
            </label>
            <p className="board-note mono">Pop-ups appear bottom-right only when something changes.</p>
          </section>
        ) : null}
      </aside>

      <div className="board__main">
        <div className="board-stats">
          {stats.map((stat) => (
            <section key={stat.label} className="board-card board-stat">
              <p className="mono board-stat__label">{stat.label}</p>
              <p className="board-stat__value">{stat.value}</p>
              <p className="mono board-stat__note">{stat.note}</p>
            </section>
          ))}
        </div>

        {own ? (
          <section className="board-card">
            <p className="mono board-card__title">Design defaults</p>
            <div className="board-defaults">
              <label className="field">
                <span className="mono">Scale figure · {defaults.humanHeight} mm</span>
                <input
                  type="range"
                  min={800}
                  max={2400}
                  step={10}
                  value={defaults.humanHeight}
                  onChange={(event) =>
                    saveDefaults({ ...defaults, humanHeight: Number(event.target.value) })
                  }
                />
              </label>
              <label className="field">
                <span className="mono">New-floor roof</span>
                <select
                  value={defaults.roof?.type ?? 'none'}
                  onChange={(event) => setDefaultRoofType(event.target.value)}
                >
                  <option value="none">No roof</option>
                  <option value="flat">Flat</option>
                  <option value="shed">Shed</option>
                  <option value="gable">Gable</option>
                  <option value="hip">Hip</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              {defaults.roof && defaults.roof.type !== 'flat' ? (
                <label className="field">
                  <span className="mono">Pitch · {defaults.roof.pitch}°</span>
                  <input
                    type="range"
                    min={5}
                    max={55}
                    step={1}
                    value={defaults.roof.pitch}
                    onChange={(event) =>
                      saveDefaults({
                        ...defaults,
                        roof: defaults.roof
                          ? { ...defaults.roof, pitch: Number(event.target.value) }
                          : defaults.roof,
                      })
                    }
                  />
                </label>
              ) : null}
              {defaults.roof ? (
                <label className="field">
                  <span className="mono">Overhang · {defaults.roof.overhang} mm</span>
                  <input
                    type="range"
                    min={0}
                    max={1200}
                    step={50}
                    value={defaults.roof.overhang}
                    onChange={(event) =>
                      saveDefaults({
                        ...defaults,
                        roof: defaults.roof
                          ? { ...defaults.roof, overhang: Number(event.target.value) }
                          : defaults.roof,
                      })
                    }
                  />
                </label>
              ) : null}
            </div>
            <p className="mono board-note">
              Used when a new floor or a Studio scale figure is added.
            </p>
          </section>
        ) : null}

        <section className="board-card">
          <div className="board-card__head">
            <p className="mono board-card__title">
              {isDesigner ? 'Ready plans' : 'My plans'}
            </p>
            {own ? (
              <Link className="btn btn--solid btn--sm" to="/studio">
                + New plan
              </Link>
            ) : null}
          </div>
          {projects.length ? (
            <div className="board-plan-grid">
              {projects.slice(0, 3).map((project) => (
                <article key={project.id} className="board-plan">
                  <div className="board-plan__thumb">
                    <MiniPlan />
                    <span className="board-plan__status mono">{project.status}</span>
                  </div>
                  <div className="board-plan__body">
                    <h3>{project.name}</h3>
                    <p className="mono">
                      {project.rooms} room{project.rooms === 1 ? '' : 's'} · {project.area.toFixed(1)} m²
                      {project.likes?.length ? ` · ${project.likes.length} likes` : ''}
                    </p>
                    <div className="board-plan__bar" aria-hidden="true">
                      <span style={{ width: `${progress[project.status] ?? 28}%` }} />
                    </div>
                    <Link className="mono board-plan__open" to={`/blueprint/${project.id}`}>
                      Open sheet →
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="mono board-empty">
              No plans yet. Open the workspace and start a sheet.
            </p>
          )}
        </section>

        <section className="board-card">
          <div className="board-card__head">
            <p className="mono board-card__title">
              {isDesigner ? 'In progress' : 'Recent activity'}
            </p>
            <span className="mono board-card__count">{String(activity.length).padStart(2, '0')}</span>
          </div>
          {isDesigner ? (
            activity.length ? (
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

        {isDesigner && activity.length ? (
          <section className="board-card">
            <p className="mono board-card__title">Notes from the board</p>
            <div className="board-quotes">
              {activity.slice(0, 2).map((entry) => (
                <blockquote key={entry.id}>
                  “{entry.action}.”<cite className="mono">{entry.actor}</cite>
                </blockquote>
              ))}
            </div>
          </section>
        ) : null}

      </div>
    </div>
  );
}
