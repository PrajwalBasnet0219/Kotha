import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { Landing } from './pages/Landing';
import { NotFound } from './pages/NotFound';
import { SignIn } from './pages/SignIn';
import { SignUp } from './pages/SignUp';
import { Studio } from './pages/Studio';
import { Blueprint } from './pages/Blueprint';
import { Admin } from './pages/Admin';
import { Profile } from './pages/Profile';
import { Designers } from './pages/Designers';
import { DesignerProfile } from './pages/DesignerProfile';
import { getLenis } from './lib/smooth';
import { ScrollTrigger } from './lib/motion';

function ScrollToTop() {
  const location = useLocation();
  useEffect(() => {
    const lenis = getLenis();
    if (lenis) {
      lenis.resize();
      lenis.scrollTo(0, { immediate: true });
    } else window.scrollTo(0, 0);
    const timer = window.setTimeout(() => ScrollTrigger.refresh(), 120);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);
  return null;
}

function RouteView({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [progress, setProgress] = useState(0);
  const [renderedPath, setRenderedPath] = useState(location.pathname);

  // A different, randomly drafted sheet every time a page opens.
  const draft = useMemo(() => {
    const rnd = (min: number, max: number) => Math.round(min + Math.random() * (max - min));
    const rooms = Array.from({ length: rnd(3, 5) }, () => ({
      x: rnd(120, 720),
      y: rnd(90, 430),
      w: rnd(150, 330),
      h: rnd(110, 240),
    }));
    const marks = Array.from({ length: 5 }, () => ({
      x: rnd(90, 1110),
      y: rnd(70, 720),
      s: rnd(8, 20),
    }));
    return { rooms, marks, id: rnd(100, 999) };
  }, [location.pathname]);

  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    let doneTimer = 0;
    setProgress(0);

    const begin = performance.now();
    const tick = (now: number) => {
      if (cancelled) return;
      const elapsed = now - begin;
      // The sheet draws itself while the new page settles, then completes.
      const value = Math.min(100, Math.round((elapsed / 1250) * 100));
      setProgress(value);
      if (value < 100) raf = requestAnimationFrame(tick);
      else doneTimer = window.setTimeout(() => setRenderedPath(location.pathname), 180);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(doneTimer);
    };
  }, [location.pathname]);

  const visible = renderedPath !== location.pathname || progress < 100;
  if (!visible) return <div className="route-view">{children}</div>;

  const step = (at: number, span: number) =>
    Math.max(0, Math.min(1, (progress - at) / span));

  return (
    <div key={location.pathname} className="route-view">
      <div className="route-loader" aria-hidden="true">
        <svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" className="route-loader__sheet">
          <g className="route-loader__grid">
            {Array.from({ length: 24 }, (_, i) => (
              <path key={`v${i}`} d={`M ${i * 50} 0 V 800`} />
            ))}
            {Array.from({ length: 16 }, (_, i) => (
              <path key={`h${i}`} d={`M 0 ${i * 50} H 1200`} />
            ))}
          </g>
          <rect
            className="route-loader__frame"
            x="36"
            y="36"
            width="1128"
            height="728"
            strokeDashoffset={1 - step(0, 16)}
          />
          {draft.rooms.map((room, index) => {
            const local = step(8 + index * 14, 24);
            return (
              <g key={index} className="route-loader__room">
                <rect
                  className="route-loader__room-fill"
                  x={room.x}
                  y={room.y}
                  width={room.w}
                  height={room.h}
                  opacity={local * 0.1}
                />
                <rect
                  className="route-loader__room-line"
                  x={room.x}
                  y={room.y}
                  width={room.w}
                  height={room.h}
                  strokeDashoffset={1 - local}
                />
                {/* door leaf + swing, cut into the room wall */}
                <path
                  className="route-loader__door"
                  d={`M ${room.x + room.w - 60} ${room.y + room.h} v -60 M ${room.x + room.w - 60} ${room.y + room.h} a 60 60 0 0 0 60 -60`}
                  strokeDashoffset={1 - step(16 + index * 14, 18)}
                />
              </g>
            );
          })}
          <g className="route-loader__dims" strokeDashoffset={1 - step(72, 18)}>
            <path d={`M 90 750 H ${180 + (draft.rooms[0]?.w ?? 320)} M 90 744 v 12 M ${180 + (draft.rooms[0]?.w ?? 320)} 744 v 12`} />
            <path d="M 60 90 V 720 M 54 90 h 12 M 54 720 h 12" />
          </g>
          {draft.marks.map((mark, index) => (
            <path
              key={index}
              className="route-loader__marks"
              d={`M ${mark.x - mark.s} ${mark.y} h ${mark.s * 2} M ${mark.x} ${mark.y - mark.s} v ${mark.s * 2}`}
              strokeDashoffset={1 - step(80, 12)}
            />
          ))}
        </svg>
        <div className="route-loader__foot">
          <span className="mono">DRAFTING SHEET A-{draft.id} · SCALE 1:1</span>
          <span className="mono route-loader__percent">{progress}%</span>
        </div>
      </div>
      {children}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollToTop />
        <RouteView>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/signin" element={<SignIn />} />
            <Route path="/signup" element={<SignUp />} />
            <Route
              path="/studio"
              element={
                <RequireAuth>
                  <Studio />
                </RequireAuth>
              }
            />
            <Route
              path="/blueprint/:projectId"
              element={
                <RequireAuth>
                  <Blueprint />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAuth roles={['admin']}>
                  <Admin />
                </RequireAuth>
              }
            />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <Profile />
                </RequireAuth>
              }
            />
            <Route path="/designers" element={<Designers />} />
            <Route path="/designers/:designerId" element={<DesignerProfile />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteView>
      </BrowserRouter>
    </AuthProvider>
  );
}
