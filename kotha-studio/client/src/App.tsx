import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { Market } from './pages/Market';
import { NotificationDock } from './components/ui/NotificationDock';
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

const FrozenView = memo(function FrozenView({ children }: { children: ReactNode }) {
  return <>{children}</>;
});

function RouteView({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [renderedPath, setRenderedPath] = useState('');

  // A different sheet reference each time; the drawing itself loops.
  const sheet = useMemo(
    () => `A-${Math.round(100 + Math.random() * 899)}`,
    [location.pathname],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setRenderedPath(location.pathname), 1150);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  const loading = renderedPath !== location.pathname;

  return (
    <div className="route-view">
      {loading ? (
        <div className="route-loader" aria-hidden="true">
          <div className="route-loader__stage">
            <div className="rl-room-wrap">
              <div className="rl-room">
              <div className="rl-floor">
                <span className="rl-grid" />
                <span className="rl-room-a" />
                <span className="rl-room-b" />
                <span className="rl-door" />
              </div>
              <div className="rl-wall rl-wall--back" />
              <div className="rl-wall rl-wall--left" />
              <div className="rl-wall rl-wall--right" />
              <div className="rl-wall rl-wall--front" />
              <div className="rl-divider" />
            </div>
            </div>
          </div>
          <span className="mono route-loader__caption">Drafting sheet {sheet} · scale 1:1</span>
        </div>
      ) : null}
      <FrozenView>{children}</FrozenView>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollToTop />
        <NotificationDock />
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
          <Route path="/market" element={<Market />} />
            <Route path="/designers/:designerId" element={<DesignerProfile />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteView>
      </BrowserRouter>
    </AuthProvider>
  );
}
