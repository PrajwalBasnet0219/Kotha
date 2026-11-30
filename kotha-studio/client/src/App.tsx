import { useEffect, type ReactNode } from 'react';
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
import { Settings } from './pages/Settings';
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

function RouteView({ children }: { children: ReactNode }) {
  const location = useLocation();
  // No blocking loader: each route gets a short, non-blocking fade instead.
  return (
    <div className="route-view" key={location.pathname}>
      {children}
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
          <Route path="/settings" element={<Settings />} />
            <Route path="/designers/:designerId" element={<DesignerProfile />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteView>
      </BrowserRouter>
    </AuthProvider>
  );
}
