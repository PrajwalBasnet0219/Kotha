import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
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
        <RouteView>
          {(location) => (
            <Routes location={location}>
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
          )}
        </RouteView>
      </BrowserRouter>
    </AuthProvider>
  );
}
