import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(),
}));

import {
  executePwaUpdateFlow,
  isNewBuildAvailable,
  resolveAppScopeUrl,
  shouldDeleteCacheKey,
  shouldUnregisterRegistration,
} from '../updateManager';

describe('Aislamiento de actualizaciones PWA en WorkDesk-Gastos (M-08)', () => {
  it('detecta cuando hay un buildId remoto distinto al actual', () => {
    expect(isNewBuildAvailable('2026-12-01T00:00:00Z', { buildId: '2026-12-02T00:00:00Z' })).toBe(
      true,
    );
    expect(isNewBuildAvailable('2026-12-01T00:00:00Z', { buildId: '2026-12-01T00:00:00Z' })).toBe(
      false,
    );
    expect(isNewBuildAvailable('2026-12-01T00:00:00Z', { buildId: '' })).toBe(false);
    expect(isNewBuildAvailable('2026-12-01T00:00:00Z', null)).toBe(false);
  });

  it('aísla limpieza de caché y desregistro de SW al scope de Gastos Prod vs Demo y WorkDesk', () => {
    const prodScope = resolveAppScopeUrl('https://handresh.github.io', '/WorkDesk-Gastos/');
    const demoScope = resolveAppScopeUrl('https://handresh.github.io', '/WorkDesk-Gastos/demo/');
    expect(prodScope).toBe('https://handresh.github.io/WorkDesk-Gastos/');
    expect(demoScope).toBe('https://handresh.github.io/WorkDesk-Gastos/demo/');

    expect(
      shouldDeleteCacheKey(
        'workdesk-gastos-prod-precache-v2-https://handresh.github.io/WorkDesk-Gastos/',
        prodScope,
        'workdesk-gastos-prod',
      ),
    ).toBe(true);
    expect(
      shouldDeleteCacheKey(
        'workbox-precache-v2-https://handresh.github.io/WorkDesk-Gastos/',
        prodScope,
        'workdesk-gastos-prod',
      ),
    ).toBe(true);
    expect(
      shouldDeleteCacheKey(
        'workdesk-gastos-demo-precache-v2-https://handresh.github.io/WorkDesk-Gastos/demo/',
        prodScope,
        'workdesk-gastos-prod',
      ),
    ).toBe(false);
    expect(
      shouldDeleteCacheKey(
        'workdesk-prod-precache-v2-https://handresh.github.io/Admin-trabajos/',
        prodScope,
        'workdesk-gastos-prod',
      ),
    ).toBe(false);
    expect(
      shouldDeleteCacheKey(
        'workdesk-demo-precache-v2-https://handresh.github.io/Admin-trabajos/demo/',
        demoScope,
        'workdesk-gastos-demo',
      ),
    ).toBe(false);

    expect(
      shouldUnregisterRegistration('https://handresh.github.io/WorkDesk-Gastos/', prodScope),
    ).toBe(true);
    expect(
      shouldUnregisterRegistration('https://handresh.github.io/WorkDesk-Gastos/demo/', prodScope),
    ).toBe(false);
    expect(
      shouldUnregisterRegistration('https://handresh.github.io/Admin-trabajos/', prodScope),
    ).toBe(false);
    expect(
      shouldUnregisterRegistration('https://handresh.github.io/WorkDesk-Gastos/demo/', demoScope),
    ).toBe(true);
  });
});

function createMockSwContainer() {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    addEventListener(type: string, listener: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) {
        listener(new Event(type));
      }
    },
  };
}

describe('Flujo executePwaUpdateFlow en WorkDesk-Gastos', () => {
  const prodScope = 'https://handresh.github.io/WorkDesk-Gastos/';

  it('envía SKIP_WAITING al SW en waiting y recarga una sola vez al recibir controllerchange', async () => {
    const swContainer = createMockSwContainer();
    const postMessage = vi.fn(() => {
      queueMicrotask(() => swContainer.emit('controllerchange'));
    });
    const reload = vi.fn();
    const deleteCache = vi.fn(async () => true);
    const getRegistrations = vi.fn(async () => []);

    await executePwaUpdateFlow({
      appScopeUrl: prodScope,
      cacheId: 'workdesk-gastos-prod',
      registration: {
        update: vi.fn(async () => undefined as unknown as ServiceWorkerRegistration),
        waiting: { postMessage } as unknown as ServiceWorker,
        installing: null,
      },
      serviceWorker: {
        addEventListener: swContainer.addEventListener,
        removeEventListener: swContainer.removeEventListener,
        getRegistration: vi.fn(async () => undefined),
        getRegistrations,
      },
      cachesStorage: {
        keys: vi.fn(async () => [`workdesk-gastos-prod-precache-v2-${prodScope}`]),
        delete: deleteCache,
      },
      reload,
      timeouts: { updateMs: 50, installingMs: 50, controllerChangeMs: 100, cleanupMs: 50, hardReloadMs: 500 },
    });

    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(deleteCache).not.toHaveBeenCalled();
    expect(getRegistrations).not.toHaveBeenCalled();
  });

  it('hace fallback limpiando solo el scope actual y recarga cuando no llega controllerchange', async () => {
    const swContainer = createMockSwContainer();
    const postMessage = vi.fn();
    const reload = vi.fn();
    const deletedKeys: string[] = [];
    const prodUnregister = vi.fn(async () => true);
    const demoUnregister = vi.fn(async () => true);

    await executePwaUpdateFlow({
      appScopeUrl: prodScope,
      cacheId: 'workdesk-gastos-prod',
      registration: {
        update: vi.fn(async () => undefined as unknown as ServiceWorkerRegistration),
        waiting: { postMessage } as unknown as ServiceWorker,
        installing: null,
      },
      serviceWorker: {
        addEventListener: swContainer.addEventListener,
        removeEventListener: swContainer.removeEventListener,
        getRegistration: vi.fn(async () => undefined),
        getRegistrations: vi.fn(async () => [
          { scope: prodScope, unregister: prodUnregister } as unknown as ServiceWorkerRegistration,
          { scope: 'https://handresh.github.io/WorkDesk-Gastos/demo/', unregister: demoUnregister } as unknown as ServiceWorkerRegistration,
        ]),
      },
      cachesStorage: {
        keys: vi.fn(async () => [
          `workdesk-gastos-prod-precache-v2-${prodScope}`,
          'workdesk-gastos-demo-precache-v2-https://handresh.github.io/WorkDesk-Gastos/demo/',
        ]),
        delete: vi.fn(async (key: string) => {
          deletedKeys.push(key);
          return true;
        }),
      },
      reload,
      timeouts: { updateMs: 50, installingMs: 50, controllerChangeMs: 30, cleanupMs: 50, hardReloadMs: 500 },
    });

    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(deletedKeys).toEqual([`workdesk-gastos-prod-precache-v2-${prodScope}`]);
    expect(prodUnregister).toHaveBeenCalledTimes(1);
    expect(demoUnregister).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('corta registration.update() colgado por timeout, ejecuta fallback y recarga', async () => {
    const swContainer = createMockSwContainer();
    const reload = vi.fn();
    const deleteCache = vi.fn(async () => true);

    await executePwaUpdateFlow({
      appScopeUrl: prodScope,
      cacheId: 'workdesk-gastos-prod',
      registration: {
        update: vi.fn(() => new Promise<ServiceWorkerRegistration>(() => {})),
        waiting: null,
        installing: null,
      },
      serviceWorker: {
        addEventListener: swContainer.addEventListener,
        removeEventListener: swContainer.removeEventListener,
        getRegistration: vi.fn(async () => undefined),
        getRegistrations: vi.fn(async () => []),
      },
      cachesStorage: {
        keys: vi.fn(async () => [`workdesk-gastos-prod-precache-v2-${prodScope}`]),
        delete: deleteCache,
      },
      reload,
      timeouts: { updateMs: 30, installingMs: 30, controllerChangeMs: 30, cleanupMs: 50, hardReloadMs: 500 },
    });

    expect(deleteCache).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('espera al SW en installing hasta que pasa a installed y envía SKIP_WAITING', async () => {
    const swContainer = createMockSwContainer();
    const workerListeners = new Set<EventListener>();
    const postMessage = vi.fn(() => {
      queueMicrotask(() => swContainer.emit('controllerchange'));
    });
    const installingWorker = {
      state: 'installing' as ServiceWorkerState,
      addEventListener: (_: string, cb: EventListener) => workerListeners.add(cb),
      removeEventListener: (_: string, cb: EventListener) => workerListeners.delete(cb),
    };
    const reg: {
      update: () => Promise<ServiceWorkerRegistration>;
      waiting: ServiceWorker | null;
      installing: ServiceWorker | null;
    } = {
      update: vi.fn(async () => {
        setTimeout(() => {
          installingWorker.state = 'installed';
          reg.waiting = { postMessage } as unknown as ServiceWorker;
          reg.installing = null;
          for (const cb of workerListeners) cb(new Event('statechange'));
        }, 10);
        return undefined as unknown as ServiceWorkerRegistration;
      }),
      waiting: null,
      installing: installingWorker as unknown as ServiceWorker,
    };
    const reload = vi.fn();

    await executePwaUpdateFlow({
      appScopeUrl: prodScope,
      cacheId: 'workdesk-gastos-prod',
      registration: reg,
      serviceWorker: {
        addEventListener: swContainer.addEventListener,
        removeEventListener: swContainer.removeEventListener,
        getRegistration: vi.fn(async () => undefined),
        getRegistrations: vi.fn(async () => []),
      },
      cachesStorage: {
        keys: vi.fn(async () => []),
        delete: vi.fn(async () => true),
      },
      reload,
      timeouts: { updateMs: 50, installingMs: 100, controllerChangeMs: 100, cleanupMs: 50, hardReloadMs: 500 },
    });

    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
