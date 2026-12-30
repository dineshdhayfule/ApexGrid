import { createContext, useContext, type ReactNode } from 'react';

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
  return (
    <TabVisibilityContext.Provider value={{ isTabActive, isPageVisible }}>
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
