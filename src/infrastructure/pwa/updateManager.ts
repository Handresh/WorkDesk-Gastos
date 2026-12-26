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

function normalizeTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

export function resolveAppScopeUrl(origin: string, baseUrl: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const rawBase = (baseUrl || '/').trim();
  const normalizedPath = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
  return normalizeTrailingSlash(`${cleanOrigin}${normalizedPath}`);
}

export function shouldDeleteCacheKey(
  cacheKey: string,
  appScopeUrl: string,
  cacheId?: string,
): boolean {
  const normalizedScope = normalizeTrailingSlash(appScopeUrl);
  if (cacheKey.endsWith(`-${normalizedScope}`)) {
    return true;
  }
  const cleanCacheId = (cacheId || '').trim();
  if (cleanCacheId && cacheKey.startsWith(`${cleanCacheId}-`)) {
    return true;
  }
  return false;
}

export function shouldUnregisterRegistration(
  registrationScope: string,
  appScopeUrl: string,
): boolean {
  return normalizeTrailingSlash(registrationScope) === normalizeTrailingSlash(appScopeUrl);
}

export function useAppUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);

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

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setUpdateAvailable(true);
        },
        onRegisteredSW(_url, reg) {
          registrationRef.current = reg;
          if (reg?.waiting) {
            setUpdateAvailable(true);
          }
        },
      });
      updateSwRef.current = updateSW;
    } catch {
      // Ignorar
    }

    const timer = window.setInterval(() => {
      void checkRemoteVersion();
      void registrationRef.current?.update();
    }, 45_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteVersion();
        void registrationRef.current?.update();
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
      if (registrationRef.current) {
        try {
          await registrationRef.current.update();
        } catch {
          // Continuar con limpieza aislada si falla update()
        }
      }

      if (registrationRef.current?.waiting && updateSwRef.current) {
        await updateSwRef.current(true);
        return;
      }

      const appScopeUrl = resolveAppScopeUrl(
        window.location.origin,
        import.meta.env.BASE_URL || '/',
      );
      const cacheId = typeof __APP_CACHE_ID__ !== 'undefined' ? __APP_CACHE_ID__ : '';

      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => shouldDeleteCacheKey(k, appScopeUrl, cacheId))
            .map((k) => caches.delete(k)),
        );
      }

      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations
            .filter((reg) => shouldUnregisterRegistration(reg.scope, appScopeUrl))
            .map((reg) => reg.unregister()),
        );
      }

      window.location.reload();
    } catch {
      window.location.reload();
    }
  }, []);

  return { updateAvailable, isUpdating, applyUpdate };
}
