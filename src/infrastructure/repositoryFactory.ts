import { getAppConfig } from './config';
import type { GastosRepository } from './GastosRepository';
import { SupabaseGastosRepository } from './supabase/SupabaseGastosRepository';

let repoInstance: GastosRepository | null = null;
let pendingLoad: Promise<GastosRepository> | null = null;

export function getCachedGastosRepository(): GastosRepository | null {
  if (repoInstance) return repoInstance;
  const { mode, environment } = getAppConfig();
  if (mode === 'supabase') {
    repoInstance = new SupabaseGastosRepository(environment);
    return repoInstance;
  }
  return null;
}

export async function loadGastosRepository(): Promise<GastosRepository> {
  const existing = getCachedGastosRepository();
  if (existing) return existing;

  if (!pendingLoad) {
    pendingLoad = import('./local/LocalGastosRepository')
      .then(({ LocalGastosRepository }) => {
        repoInstance = new LocalGastosRepository();
        return repoInstance;
      })
      .finally(() => {
        pendingLoad = null;
      });
  }

  return pendingLoad;
}
