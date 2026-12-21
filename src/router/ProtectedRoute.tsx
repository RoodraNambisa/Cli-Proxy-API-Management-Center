import { Fragment, type ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores';

export function ProtectedRoute({ children }: { children: ReactElement }) {
  const location = useLocation();
  const generation = useAuthStore((state) => state.connectionGeneration);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  // LoginPage owns restoration, including startup retries and instance
  // validation. Sending a second check here can double a failed sign-in.
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Two logins can commit within the same render, even at the same address.
  // An identity warning leaves this key untouched so drafts remain visible.
  return <Fragment key={generation}>{children}</Fragment>;
}
