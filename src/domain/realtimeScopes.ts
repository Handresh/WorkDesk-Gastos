export type GastosSyncScope =
  | 'profiles'
  | 'projects'
  | 'materials'
  | 'expenses'
  | 'advances'
  | 'logistics';

export const TABLE_TO_GASTOS_SCOPE: Record<string, GastosSyncScope> = {
  profiles: 'profiles',
  user_active_sessions: 'profiles',
  projects: 'projects',
  project_assignments: 'projects',
  materials: 'materials',
  project_expenses: 'expenses',
  project_advances: 'advances',
  finance_transactions: 'advances',
  stock_items: 'logistics',
  logistics_purchases: 'logistics',
};

export function tablesToGastosScopes(tables: Iterable<string>): GastosSyncScope[] {
  const scopes = new Set<GastosSyncScope>();
  for (const table of tables) {
    if (table === 'project_assignments') {
      scopes.add('projects');
      scopes.add('expenses');
      scopes.add('advances');
      continue;
    }
    const scope = TABLE_TO_GASTOS_SCOPE[table];
    if (scope) {
      scopes.add(scope);
    }
  }
  return Array.from(scopes);
}

export function doesGastosTableChangeRequireAuthCheck(tables: Iterable<string>): boolean {
  for (const table of tables) {
    if (table === 'user_active_sessions' || table === 'profiles') {
      return true;
    }
  }
  return false;
}
