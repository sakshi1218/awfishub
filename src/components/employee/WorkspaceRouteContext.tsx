'use client';

import { createContext, useContext, type ReactNode } from 'react';

const WorkspaceRouteContext = createContext('/employee/workspace');

export function WorkspaceRouteProvider({ children, root }: { children: ReactNode; root: string }) {
  return <WorkspaceRouteContext.Provider value={root}>{children}</WorkspaceRouteContext.Provider>;
}

export function useWorkspaceRoot() {
  return useContext(WorkspaceRouteContext);
}
