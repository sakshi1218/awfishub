'use client';

import { createContext, useContext } from 'react';

const DashboardEntranceContext = createContext(false);

export const DashboardEntranceProvider = DashboardEntranceContext.Provider;

export function useDashboardEntrance() {
  return useContext(DashboardEntranceContext);
}
