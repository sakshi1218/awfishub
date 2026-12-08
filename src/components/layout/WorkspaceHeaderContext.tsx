'use client';

import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';

interface WorkspaceHeaderContextValue {
  hideAppearanceControls: boolean;
  isImmersiveFounderLanding: boolean;
  setHideAppearanceControls: Dispatch<SetStateAction<boolean>>;
}

const WorkspaceHeaderContext = createContext<WorkspaceHeaderContextValue | null>(null);

export const WorkspaceHeaderProvider = WorkspaceHeaderContext.Provider;

export function useWorkspaceHeader() {
  const context = useContext(WorkspaceHeaderContext);
  if (!context) {
    throw new Error('useWorkspaceHeader must be used within WorkspaceHeaderProvider');
  }
  return context;
}
