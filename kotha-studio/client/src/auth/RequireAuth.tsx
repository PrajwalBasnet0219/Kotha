import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import type { Role } from '../lib/store';

type RequireAuthProps = {
  roles?: Role[];
  children: ReactNode;
};

export function RequireAuth({ roles, children }: RequireAuthProps) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    const adminOnly = roles?.length === 1 && roles[0] === 'admin';
    return <Navigate to={adminOnly ? '/admin/login' : '/signin'} replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/studio'} replace />;
  }

  return <>{children}</>;
}
