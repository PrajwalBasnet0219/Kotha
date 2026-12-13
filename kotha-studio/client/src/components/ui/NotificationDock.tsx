import { useEffect, useRef, useState } from 'react';
import { getUiSettings } from '../../lib/store';

type Notice = { id: number | string; message: string; tone: 'ok' | 'error' | 'info' };

/**
 * Pop-up only — appears for explicit notices (pushNotice), then disappears
 * on its own. Activity-log entries deliberately do NOT toast: the audit log
 * is for review in Admin/History, not for pop-up noise on every change.
 */
export function NotificationDock() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [enabled, setEnabled] = useState(getUiSettings().notifications);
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
