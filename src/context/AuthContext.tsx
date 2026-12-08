'use client';

// Phase 8.3: the REAL signed-in identity, from GET /api/me (verified Supabase session + server-side RBAC).
// There is no user switching, no localStorage and no default Founder: if the session is missing or unavailable,
// currentUser is null and every flag is false. These values only shape the UI; the APIs authorize every request.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { fetchSessionIdentity, type SessionIdentity, type SessionIdentityState } from '@/lib/session-identity-client';

export type CurrentEmployee = SessionIdentity['employee'];

interface AuthContextType {
  /** The verified employee, or null (signed out, not linked, loading or unavailable). */
  currentUser: CurrentEmployee | null;
  identity: SessionIdentity | null;
  status: SessionIdentityState['kind'] | 'loading';
  loading: boolean;
  refresh: () => Promise<void>;
  clearIdentity: () => void;
  /** RBAC: an active FOUNDER role (never the legacy Employee.role field). */
  isFounder: boolean;
  isDirector: boolean;
  isManager: boolean;
  isEmployee: boolean;
  isSalesRole: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionIdentityState | null>(null);
  const refreshVersion = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    const next = await fetchSessionIdentity();
    if (version === refreshVersion.current) setState(next);
  }, []);

  const clearIdentity = useCallback(() => {
    refreshVersion.current += 1;
    setState({ kind: 'signed-out' });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const identity = state?.kind === 'signed-in' ? state.identity : null;
  const roles = new Set(identity?.eligible ? identity.roles : []);
  const isFounder = identity?.isFounder === true;
  const isDirector = isFounder || roles.has('DIRECTOR') || roles.has('SALES_DIRECTOR');
  const isManager = isDirector || roles.has('MANAGER');

  return (
    <AuthContext.Provider
      value={{
        currentUser: identity?.employee ?? null,
        identity,
        status: state?.kind ?? 'loading',
        loading: state === null,
        refresh,
        clearIdentity,
        isFounder,
        isDirector,
        isManager,
        isEmployee: !!identity,
        isSalesRole: isFounder || roles.has('SALES_DIRECTOR') || roles.has('SALES_EMPLOYEE'),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
