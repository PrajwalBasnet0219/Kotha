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
  return (
    <div key={location.pathname} className="route-view">
      <span className="route-view__line" aria-hidden="true" />
      <div className="route-loader" aria-hidden="true">
        <svg viewBox="0 0 180 70" className="route-loader__art">
          <rect className="route-loader__sheet" x="14" y="10" width="152" height="50" rx="2" />
          <path className="route-loader__dim" d="M14 70h152M14 66v8M166 66v8" />
          <path className="route-loader__wall" d="M38 44h42V26h48" />
          <path className="route-loader__cross" d="M90 4v62M4 35h172" />
        </svg>
        <span className="mono route-loader__label">Drafting sheet · scale 1:1</span>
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
