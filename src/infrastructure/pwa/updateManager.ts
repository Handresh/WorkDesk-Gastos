import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface AppVersionInfo {
  buildId: string;
}

export function isNewBuildAvailable(
  currentBuildId: string,
  remoteVersion: AppVersionInfo | null | undefined,
): boolean {
  if (!remoteVersion || typeof remoteVersion.buildId !== 'string') return false;
  const remoteId = remoteVersion.buildId.trim();
  return remoteId.length > 0 && remoteId !== currentBuildId;
}

export function useAppUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  const checkRemoteVersion = useCallback(async () => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    try {
      const url = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as AppVersionInfo;
      if (isNewBuildAvailable(__APP_BUILD_ID__, data)) {
        setUpdateAvailable(true);
      }
    } catch {
      // Sin red
    }
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    let registrationRef: ServiceWorkerRegistration | undefined;

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setUpdateAvailable(true);
        },
        onRegisteredSW(_url, reg) {
          registrationRef = reg;
        },
      });
      updateSwRef.current = updateSW;
    } catch {
      // Ignorar
    }

    const timer = window.setInterval(() => {
      void checkRemoteVersion();
      void registrationRef?.update();
    }, 45_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteVersion();
        void registrationRef?.update();
      }
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkRemoteVersion]);

  const applyUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      if (updateSwRef.current) {
        await updateSwRef.current(true);
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } finally {
      window.location.reload();
    }
  }, []);

  return { updateAvailable, isUpdating, applyUpdate };
}
