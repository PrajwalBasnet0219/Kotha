import { useEffect, useRef, useState } from 'react';
import { useDb, getUiSettings, type Activity } from '../../lib/store';

type Notice = { id: number | string; message: string; tone: 'ok' | 'error' | 'info' };

/** Pop-up only — appears when something changes, then disappears on its own. */
export function NotificationDock() {
  const db = useDb();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [enabled, setEnabled] = useState(getUiSettings().notifications);
  const lastActivity = useRef<string | null>(db.activity[0]?.id ?? null);
  const timers = useRef<number[]>([]);

  const show = (notice: Notice) => {
    if (!enabled) return;
    setNotices((current) => [notice, ...current].slice(0, 3));
    const timer = window.setTimeout(() => {
      setNotices((current) => current.filter((entry) => entry.id !== notice.id));
    }, 5200);
    timers.current.push(timer);
  };

  useEffect(() => {
    const onSettings = () => setEnabled(getUiSettings().notifications);
    const onNotice = (event: Event) => {
      const detail = (event as CustomEvent<Notice>).detail;
      if (detail) show(detail);
    };
    window.addEventListener('kotha:settings', onSettings);
    window.addEventListener('kotha:notice', onNotice);
    return () => {
      window.removeEventListener('kotha:settings', onSettings);
      window.removeEventListener('kotha:notice', onNotice);
      timers.current.forEach(window.clearTimeout);
    };
  }, [enabled]);

  useEffect(() => {
    const latest = db.activity[0];
    if (latest && latest.id !== lastActivity.current) {
      lastActivity.current = latest.id;
      show({
        id: latest.id,
        message: activityLine(latest),
        tone: 'info',
      });
    }
  }, [db.activity, enabled]);

  if (!notices.length || !enabled) return null;

  return (
    <div className="notif-popups" role="status" aria-live="polite">
      {notices.map((notice) => (
        <div key={notice.id} className={`notif-popup notif-popup--${notice.tone}`}>
          <span className="notif-popup__tag mono">
            {notice.tone === 'error' ? 'Check' : notice.tone === 'ok' ? 'Filed' : 'Note'}
          </span>
          <span className="notif-popup__pip" aria-hidden="true" />
          <p className="notif-popup__text">{notice.message}</p>
        </div>
      ))}
    </div>
  );
}

function activityLine(entry: Activity): string {
  return `${entry.actor} ${entry.action}`;
}
