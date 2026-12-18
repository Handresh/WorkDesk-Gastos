import { getAppConfig } from './config';
import type { GastosRepository } from './GastosRepository';
import { LocalGastosRepository } from './local/LocalGastosRepository';
import { SupabaseGastosRepository } from './supabase/SupabaseGastosRepository';

let repoInstance: GastosRepository | null = null;

export function getGastosRepository(): GastosRepository {
  if (repoInstance) return repoInstance;
  const { mode, environment } = getAppConfig();
  repoInstance =
    mode === 'supabase' ? new SupabaseGastosRepository(environment) : new LocalGastosRepository();
  return repoInstance;
}
