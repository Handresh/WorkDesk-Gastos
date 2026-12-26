import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(),
}));

import {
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
