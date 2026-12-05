import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { Landing } from './pages/Landing';
import { NotFound } from './pages/NotFound';
import { SignIn } from './pages/SignIn';
import { SignUp } from './pages/SignUp';
import { AdminLogin } from './pages/AdminLogin';
import { NotificationDock } from './components/ui/NotificationDock';
import { BackgroundMusic } from './components/layout/BackgroundMusic';
import { LoadingScreen } from './components/layout/LoadingScreen';
import { getLenis } from './lib/smooth';
import { ScrollTrigger } from './lib/motion';

// The landing page and auth stay in the first chunk; the editor, dashboards
// and 3D views are pulled in only when a route actually needs them. That keeps
// three.js and the CAD toolkit off the landing page's critical path.
const Studio = lazy(() => import('./pages/Studio').then((m) => ({ default: m.Studio })));
const Blueprint = lazy(() => import('./pages/Blueprint').then((m) => ({ default: m.Blueprint })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const Designers = lazy(() => import('./pages/Designers').then((m) => ({ default: m.Designers })));
const Market = lazy(() => import('./pages/Market').then((m) => ({ default: m.Market })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const DesignerProfile = lazy(() =>
  import('./pages/DesignerProfile').then((m) => ({ default: m.DesignerProfile })),
);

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

function RouteLoader() {
  const location = useLocation();
  const first = useRef(true);
  const previous = useRef(location.pathname);
  const [active, setActive] = useState(false);

  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      previous.current = location.pathname;
      return;
    }
    if (previous.current === location.pathname) return;
    previous.current = location.pathname;
    // Auth screens and reduced-motion sessions keep the instant handover.
    if (/^\/(signin|signup|admin\/login)/.test(location.pathname)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setActive(true);
  }, [location.pathname]);

  if (!active) return null;
  return (
    <LoadingScreen
      duration={0.62}
      label="Plotting the next sheet"
      detail={`ink on paper · 1:50 · ${location.pathname.replace(/^\//, '') || 'cover'}`}
      onDone={() => setActive(false)}
    />
  );
}

function RouteView({ children }: { children: (location: ReturnType<typeof useLocation>) => React.ReactNode }) {
  const location = useLocation();
  // A short sheet-turn between routes. The old page leaves, the new one settles.
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        className="route-view"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      >
        <span className="route-view__line" aria-hidden="true" />
        {children(location)}
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollToTop />
        <NotificationDock />
        <BackgroundMusic />
        <RouteLoader />
        <RouteView>
          {(location) => (
            <Suspense
              fallback={
                <LoadingScreen
                  mode="loop"
                  duration={0.9}
                  label="Opening the sheet"
                  detail="ink on paper · 1:50"
                />
              }
            >
              <Routes location={location}>
              <Route path="/" element={<Landing />} />
              <Route path="/signin" element={<SignIn />} />
              <Route path="/signup" element={<SignUp />} />
              <Route path="/admin/login" element={<AdminLogin />} />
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
            </Suspense>
          )}
        </RouteView>
      </BrowserRouter>
    </AuthProvider>
  );
}
