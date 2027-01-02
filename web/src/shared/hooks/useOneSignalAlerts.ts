import { useCallback, useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    OneSignalDeferred?: Array<(oneSignal: {
      init: (opts: Record<string, unknown>) => Promise<void>;
      Slidedown?: { promptPush: () => Promise<void> };
      Notifications?: { requestPermission?: () => Promise<void>; permission?: boolean };
      User?: {
        PushSubscription?: {
          optedIn?: boolean;
          optIn?: () => Promise<void>;
          optOut?: () => Promise<void>;
        };
      };
    }) => void | Promise<void>>;
  }
}

const ALERTS_STORAGE_KEY = 'apexgrid:alerts-subscribed';

function readOptimisticAlertsState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(ALERTS_STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[ApexGrid] Unable to read alerts preference from localStorage:', err);
  }
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function persistAlertsState(optedIn: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ALERTS_STORAGE_KEY, optedIn ? 'true' : 'false');
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[ApexGrid] Unable to persist alerts preference to localStorage:', err);
  }
}

export function useOneSignalAlerts() {
  const [alertsSubscribed, setAlertsSubscribed] = useState<boolean>(() => readOptimisticAlertsState());
  const [alertsBusy, setAlertsBusy] = useState<boolean>(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const alertsSdkFailedRef = useRef<boolean>(false);
  const alertsTimeoutRef = useRef<number | null>(null);
  const oneSignalBootedRef = useRef<boolean>(false);

  const scriptErrorCleanupRef = useRef<(() => void) | null>(null);

  const bootOneSignal = useCallback(() => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined' || oneSignalBootedRef.current) return;
    oneSignalBootedRef.current = true;
    let scriptEl = document.querySelector<HTMLScriptElement>('script[src*="OneSignalSDK.page.js"]');
    const onScriptError = () => {
      alertsSdkFailedRef.current = true;
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
      setAlertsBusy(false);
      setAlertsError('Push alerts unavailable (SDK failed to load).');
    };
    if (!scriptEl) {
      const s = document.createElement('script');
      s.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      s.defer = true;
      s.addEventListener('error', onScriptError);
      document.head.appendChild(s);
      scriptEl = s;
    } else {
      scriptEl.addEventListener('error', onScriptError);
    }
    scriptErrorCleanupRef.current = () => {
      scriptEl?.removeEventListener('error', onScriptError);
    };
    const base = import.meta.env.BASE_URL || '/';
    const swScope = base.endsWith('/') ? base : `${base}/`;
    const swPath = `${swScope.replace(/^\/+/, '')}OneSignalSDKWorker.js`;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId,
          serviceWorkerPath: swPath,
          serviceWorkerParam: { scope: swScope },
        });
        alertsSdkFailedRef.current = false;
        setAlertsError(null);
        const optedIn = Boolean(
          OneSignal.User?.PushSubscription?.optedIn ?? OneSignal.Notifications?.permission,
        );
        setAlertsSubscribed(optedIn);
        persistAlertsState(optedIn);
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[ApexGrid] OneSignal.init failed:', err);
        alertsSdkFailedRef.current = true;
        setAlertsError('Push alerts could not initialize in this browser.');
      }
    });
  }, []);

  useEffect(() => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timerId: number | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => bootOneSignal(), { timeout: 2500 });
    } else {
      timerId = window.setTimeout(() => bootOneSignal(), 2500);
    }
    return () => {
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
      scriptErrorCleanupRef.current?.();
      scriptErrorCleanupRef.current = null;
    };
  }, [bootOneSignal]);

  const handleToggleAlerts = useCallback(() => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined') return;
    bootOneSignal();
    if (alertsSdkFailedRef.current) {
      setAlertsBusy(false);
      setAlertsError('Push alerts unavailable (SDK blocked or failed to load).');
      return;
    }
    setAlertsBusy(true);
    setAlertsError(null);
    if (alertsTimeoutRef.current !== null) {
      window.clearTimeout(alertsTimeoutRef.current);
    }
    alertsTimeoutRef.current = window.setTimeout(() => {
      alertsTimeoutRef.current = null;
      setAlertsBusy(false);
      setAlertsError('Push alerts timed out (SDK blocked or unreachable).');
    }, 8000);
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
      try {
        const sub = OneSignal.User?.PushSubscription;
        const currentlyOn = Boolean(sub?.optedIn ?? (alertsSubscribed && OneSignal.Notifications?.permission));
        if (currentlyOn) {
          if (sub?.optOut) {
            await sub.optOut();
            setAlertsSubscribed(false);
            persistAlertsState(false);
            setAlertsError(null);
          } else {
            setAlertsError('To unsubscribe, disable notifications in browser site settings.');
          }
          return;
        }
        if (OneSignal.Notifications?.permission && sub?.optIn) {
          await sub.optIn();
        } else if (OneSignal.Slidedown?.promptPush) {
          await OneSignal.Slidedown.promptPush();
        } else if (OneSignal.Notifications?.requestPermission) {
          await OneSignal.Notifications.requestPermission();
        }
        const nextOptedIn = Boolean(sub?.optedIn ?? OneSignal.Notifications?.permission);
        setAlertsSubscribed(nextOptedIn);
        persistAlertsState(nextOptedIn);
        setAlertsError(null);
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[ApexGrid] OneSignal subscription update failed:', err);
        setAlertsError('Unable to update push alert preference.');
      } finally {
        setAlertsBusy(false);
      }
    });
  }, [alertsSubscribed, bootOneSignal]);

  return {
    alertsEnabled: Boolean(import.meta.env.VITE_ONESIGNAL_APP_ID),
    alertsSubscribed,
    alertsBusy,
    alertsError,
    bootOneSignal,
    handleToggleAlerts,
  };
}
