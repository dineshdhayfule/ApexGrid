import { createContext, useContext, useMemo, type ReactNode } from 'react';

export interface TabVisibilityState {
  isTabActive: boolean;
  isPageVisible: boolean;
}

const TabVisibilityContext = createContext<TabVisibilityState>({
  isTabActive: true,
  isPageVisible: true,
});

export function TabVisibilityProvider({
  isTabActive,
  isPageVisible,
  children,
}: TabVisibilityState & { children: ReactNode }) {
  const value = useMemo(
    () => ({ isTabActive, isPageVisible }),
    [isTabActive, isPageVisible],
  );
  return (
    <TabVisibilityContext.Provider value={value}>
      {children}
    </TabVisibilityContext.Provider>
  );
}

export function useTabVisibility(): TabVisibilityState {
  return useContext(TabVisibilityContext);
}

export function useMotionEnabled(inView = true): boolean {
  const { isTabActive, isPageVisible } = useTabVisibility();
  return isTabActive && isPageVisible && inView;
}
