import { useEffect, useState } from 'react';
import { useDb, getUiSettings, formatDate } from '../../lib/store';

type Notice = { id: number; message: string; tone: 'ok' | 'error' | 'info' };

export function NotificationDock() {
  const db = useDb();
  const [settings, setSettings] = useState(getUiSettings());
  const [open, setOpen] = useState(true);
  const [live, setLive] = useState<Notice[]>([]);

  useEffect(() => {
    const onSettings = () => setSettings(getUiSettings());
    const onNotice = (event: Event) => {
      const detail = (event as CustomEvent<Notice>).detail;
      if (!detail) return;
      setLive((current) => [detail, ...current].slice(0, 4));
      window.setTimeout(
        () => setLive((current) => current.filter((entry) => entry.id !== detail.id)),
        6000,
      );
    };
    window.addEventListener('kotha:settings', onSettings);
    window.addEventListener('kotha:notice', onNotice);
    return () => {
      window.removeEventListener('kotha:settings', onSettings);
      window.removeEventListener('kotha:notice', onNotice);
    };
  }, []);

  if (!settings.notifications) return null;

  const feed = db.activity.slice(0, 4);
  const owners = db.projects.slice(0, 2);

  return (
    <aside className={`notif-dock ${open ? '' : 'is-collapsed'}`} aria-label="Studio notifications">
      <button type="button" className="notif-dock__head" onClick={() => setOpen((v) => !v)}>
        <span className="notif-dock__pip" aria-hidden="true" />
        <span className="mono">Studio feed</span>
        <span className="mono notif-dock__count">{live.length + feed.length}</span>
      </button>
      {open ? (
        <div className="notif-dock__body">
          {live.map((notice) => (
            <p key={notice.id} className={`notif-dock__item notif-dock__item--${notice.tone}`}>
              {notice.message}
            </p>
          ))}
          {owners.map((project) => (
            <p key={`p-${project.id}`} className="notif-dock__item">
              <strong>{project.owner}</strong> brought in “{project.name}” ·{' '}
              {formatDate(project.updatedAt)}
            </p>
          ))}
          {feed.map((entry) => (
            <p key={entry.id} className="notif-dock__item">
              <strong>{entry.actor}</strong> {entry.action}
            </p>
          ))}
          {!live.length && !owners.length && !feed.length ? (
            <p className="mono notif-dock__empty">Nothing new on the board.</p>
          ) : null}
          <button
            type="button"
            className="mono notif-dock__off"
            onClick={() => {
              setSettings({ ...settings, notifications: false });
              const next = { ...settings, notifications: false };
              window.localStorage.setItem('kotha:settings', JSON.stringify(next));
              window.dispatchEvent(new Event('kotha:settings'));
            }}
          >
            Turn off notifications
          </button>
        </div>
      ) : null}
    </aside>
  );
}
