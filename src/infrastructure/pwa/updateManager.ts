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

export interface PwaUpdateTimeouts {
  updateMs?: number;
  installingMs?: number;
  controllerChangeMs?: number;
  cleanupMs?: number;
  hardReloadMs?: number;
}

export interface PwaUpdateFlowDeps {
  appScopeUrl: string;
  cacheId?: string;
  registration?: Pick<ServiceWorkerRegistration, 'update' | 'waiting' | 'installing'>;
  serviceWorker?: Pick<
    ServiceWorkerContainer,
    'addEventListener' | 'removeEventListener' | 'getRegistration' | 'getRegistrations'
  >;
  cachesStorage?: Pick<CacheStorage, 'keys' | 'delete'>;
  reload: () => void;
  timeouts?: PwaUpdateTimeouts;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.catch(() => undefined),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function waitForInstallingWorker(
  worker: Pick<ServiceWorker, 'state' | 'addEventListener' | 'removeEventListener'>,
  timeoutMs: number,
): Promise<boolean> {
  if (worker.state === 'installed') return Promise.resolve(true);
  if (worker.state !== 'installing') return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('statechange', handleStateChange);
      resolve(ok);
    };
    const handleStateChange = () => {
      if (worker.state === 'installed') {
        finish(true);
      } else if (worker.state === 'redundant' || worker.state === 'activated') {
        finish(false);
      }
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    worker.addEventListener('statechange', handleStateChange);
    handleStateChange();
  });
}

export function waitForControllerChange(
  swContainer: Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'>,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (changed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      swContainer.removeEventListener('controllerchange', handleControllerChange);
      resolve(changed);
    };
    const handleControllerChange = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    swContainer.addEventListener('controllerchange', handleControllerChange);
  });
}

export async function executePwaUpdateFlow(deps: PwaUpdateFlowDeps): Promise<void> {
  const {
    appScopeUrl,
    cacheId,
    serviceWorker,
    cachesStorage,
    reload,
    timeouts = {},
  } = deps;
  const {
    updateMs = 3000,
    installingMs = 2500,
    controllerChangeMs = 2500,
    cleanupMs = 2500,
    hardReloadMs = 6000,
  } = timeouts;

  let reloaded = false;
  let hardTimer: ReturnType<typeof setTimeout> | undefined;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    if (hardTimer !== undefined) {
      clearTimeout(hardTimer);
      hardTimer = undefined;
    }
    reload();
  };

  hardTimer = setTimeout(() => reloadOnce(), hardReloadMs);

  try {
    let reg = deps.registration;
    if (!reg && serviceWorker?.getRegistration) {
      reg = await withTimeout(serviceWorker.getRegistration(appScopeUrl), updateMs);
    }

    if (reg) {
      await withTimeout(reg.update(), updateMs);
      if (!reg.waiting && reg.installing) {
        await waitForInstallingWorker(reg.installing, installingMs);
      }
    }

    if (reg?.waiting) {
      const controllerChangedPromise = serviceWorker
        ? waitForControllerChange(serviceWorker, controllerChangeMs)
        : Promise.resolve(false);
      try {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // Continuar al fallback si falla postMessage
      }
      const changed = await controllerChangedPromise;
      if (changed) {
        reloadOnce();
        return;
      }
    }

    if (cachesStorage) {
      await withTimeout(
        cachesStorage
          .keys()
          .then((cacheKeys) =>
            Promise.all(
              cacheKeys
                .filter((key) => shouldDeleteCacheKey(key, appScopeUrl, cacheId))
                .map((key) => cachesStorage.delete(key)),
            ),
          ),
        cleanupMs,
      );
    }

    if (serviceWorker?.getRegistrations) {
      await withTimeout(
        serviceWorker
          .getRegistrations()
          .then((registrations) =>
            Promise.all(
              registrations
                .filter((r) => shouldUnregisterRegistration(r.scope, appScopeUrl))
                .map((r) => r.unregister()),
            ),
          ),
        cleanupMs,
      );
    }
  } finally {
    reloadOnce();
  }
}

export function useAppUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const updatingPromiseRef = useRef<Promise<void> | null>(null);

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
      registerSW({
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

  const applyUpdate = useCallback(() => {
    if (updatingPromiseRef.current) return updatingPromiseRef.current;

    setIsUpdating(true);
    const appScopeUrl = resolveAppScopeUrl(
      window.location.origin,
      import.meta.env.BASE_URL || '/',
    );
    const cacheId = typeof __APP_CACHE_ID__ !== 'undefined' ? __APP_CACHE_ID__ : '';

    updatingPromiseRef.current = executePwaUpdateFlow({
      appScopeUrl,
      cacheId,
      registration: registrationRef.current,
      serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
      cachesStorage: 'caches' in window ? window.caches : undefined,
      reload: () => window.location.reload(),
    }).finally(() => {
      updatingPromiseRef.current = null;
    });

    return updatingPromiseRef.current;
  }, []);

  return { updateAvailable, isUpdating, applyUpdate };
}
