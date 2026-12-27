import type { RealtimeChannel } from '@supabase/supabase-js';
import { getTodayISO } from '@/domain/currency';
import {
  doesGastosTableChangeRequireAuthCheck,
  tablesToGastosScopes,
  type GastosSyncScope,
} from '@/domain/realtimeScopes';
import {
  formatActiveSessionConflictMessage,
  getCurrentDeviceLabel,
  isSessionInactiveExpired,
  SESSION_EXPIRED_MESSAGE,
  SESSION_REVOKED_MESSAGE,
  SESSION_TOUCH_INTERVAL_MS,
} from '@/domain/sessionHelpers';
import type {
  AppEnvironment,
  CatalogMaterial,
  FieldAdvance,
  FieldExpense,
  FieldExpenseCategory,
  FieldExpenseInput,
  FieldProject,
  FieldSnapshot,
  FieldStockItem,
  LogisticsPurchase,
  LogisticsPurchaseInput,
  Profile,
  StockCategory,
} from '@/domain/types';
import type { GastosRepository, RealtimeEvent } from '@/infrastructure/GastosRepository';
import { clearLegacyLocalGeminiApiKey } from '@/infrastructure/ai/geminiScanner';
import { getAppConfig } from '@/infrastructure/config';
import { getSupabaseClient } from './client';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);/.exec(header ?? '');
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export class SupabaseGastosRepository implements GastosRepository {
  readonly environment: AppEnvironment;
  readonly mode = 'supabase' as const;
  private readonly appName = 'workdesk_gastos' as const;
  private readonly deviceIdKey: string;
  private readonly sessionTokenKey: string;
  private readonly lastActivityKey: string;
  private readonly authNoticeKey: string;
  private pendingAuthNotice: string | null = null;
  private lastLocalWriteAtMs = 0;
  private lastServerTouchAtMs = 0;
  private lastServerCheckAtMs = 0;
  private cachedProfile: Profile | null = null;
  private cachedSnapshot: FieldSnapshot | null = null;

  constructor(environment: AppEnvironment = 'production') {
    this.environment = environment;
    this.deviceIdKey = `workdesk_gastos_${environment}_device_id_v1`;
    this.sessionTokenKey = `workdesk_gastos_${environment}_session_token_v1`;
    this.lastActivityKey = `workdesk_gastos_${environment}_last_activity_v1`;
    this.authNoticeKey = `workdesk_gastos_${environment}_auth_notice_v1`;
  }

  private get client() {
    return getSupabaseClient();
  }

  private getOrCreateDeviceId(): string {
    if (typeof localStorage === 'undefined') {
      return createId();
    }
    let existing = localStorage.getItem(this.deviceIdKey);
    if (!existing) {
      existing = createId();
      localStorage.setItem(this.deviceIdKey, existing);
    }
    return existing;
  }

  private getStoredSessionToken(): string | null {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(this.sessionTokenKey);
  }

  private setStoredSessionToken(token: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(this.sessionTokenKey, token);
  }

  private clearStoredSessionToken(): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(this.sessionTokenKey);
  }

  private getStoredLastActivityAt(): number | null {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(this.lastActivityKey);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  private setStoredLastActivityAt(ts: number): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(this.lastActivityKey, String(ts));
  }

  private clearStoredLastActivityAt(): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(this.lastActivityKey);
  }

  private resolveInvalidSessionMessage(result: {
    reason?: string;
    device_label?: string;
  }): string {
    return result.reason === 'expired'
      ? SESSION_EXPIRED_MESSAGE
      : result.reason === 'replaced'
        ? formatActiveSessionConflictMessage(result.device_label)
        : SESSION_REVOKED_MESSAGE;
  }

  private async invalidateLocalSession(notice: string): Promise<void> {
    this.clearStoredSessionToken();
    this.clearStoredLastActivityAt();
    this.cachedProfile = null;
    this.cachedSnapshot = null;
    await this.client.auth.signOut({ scope: 'local' });
    this.setAuthNotice(notice);
  }

  recordUserActivity(onSessionInvalid?: () => void): void {
    const token = this.getStoredSessionToken();
    if (!token) return;
    const now = Date.now();
    if (now - this.lastLocalWriteAtMs >= 30_000) {
      this.setStoredLastActivityAt(now);
      this.lastLocalWriteAtMs = now;
    }
    if (now - this.lastServerTouchAtMs >= SESSION_TOUCH_INTERVAL_MS) {
      this.lastServerTouchAtMs = now;
      void (async () => {
        try {
          const { data, error } = await this.client.rpc('verify_active_session', {
            p_app_name: this.appName,
            p_device_id: this.getOrCreateDeviceId(),
            p_session_token: token,
            p_touch: true,
          });
          if (error) return;
          if (this.getStoredSessionToken() !== token) return;
          const result = data as {
            valid?: boolean;
            reason?: string;
            device_label?: string;
          } | null;
          if (result && result.valid === false) {
            await this.invalidateLocalSession(this.resolveInvalidSessionMessage(result));
            onSessionInvalid?.();
            return;
          }
          if (result?.valid === true) {
            this.lastServerCheckAtMs = Date.now();
          }
        } catch {
          // Ignorar error de red temporal; el siguiente chequeo periódico reintentará
        }
      })();
    }
  }

  async checkSessionInactivity(): Promise<boolean> {
    const token = this.getStoredSessionToken();
    if (!token) return true;

    const deviceId = this.getOrCreateDeviceId();
    const lastActivity = this.getStoredLastActivityAt();
    if (isSessionInactiveExpired(lastActivity)) {
      try {
        await this.client.rpc('release_active_session', {
          p_app_name: this.appName,
          p_device_id: deviceId,
        });
      } catch {
        // Ignorar errores de red al expirar localmente
      }
      await this.invalidateLocalSession(SESSION_EXPIRED_MESSAGE);
      return false;
    }

    const now = Date.now();
    if (now - this.lastServerCheckAtMs < SESSION_TOUCH_INTERVAL_MS) {
      return true;
    }

    const verifyRes = await this.client.rpc('verify_active_session', {
      p_app_name: this.appName,
      p_device_id: deviceId,
      p_session_token: token,
      p_touch: false,
    });
    if (verifyRes.error) {
      return true;
    }
    const result = verifyRes.data as {
      valid?: boolean;
      reason?: string;
      device_label?: string;
    } | null;
    if (result && result.valid === false) {
      if (this.getStoredSessionToken() !== token) return false;
      await this.invalidateLocalSession(this.resolveInvalidSessionMessage(result));
      return false;
    }
    this.lastServerCheckAtMs = Date.now();
    return true;
  }

  private setAuthNotice(message: string | null): void {
    this.pendingAuthNotice = message;
    if (typeof sessionStorage === 'undefined') return;
    if (message) {
      sessionStorage.setItem(this.authNoticeKey, message);
    } else {
      sessionStorage.removeItem(this.authNoticeKey);
    }
  }

  consumeAuthNotice(): string | null {
    const notice =
      this.pendingAuthNotice ??
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(this.authNoticeKey) : null);
    this.setAuthNotice(null);
    return notice;
  }

  private async fetchProfileById(userId: string): Promise<Profile | null> {
    const { data, error } = await this.client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error || !data) return null;
    return {
      id: String(data.id),
      fullName: String(data.full_name ?? ''),
      email: String(data.email ?? ''),
      role: data.role === 'admin' ? 'admin' : 'employee',
      jobTitle: String(data.job_title ?? ''),
      active: Boolean(data.active ?? true),
    };
  }

  async getCurrentUser(): Promise<Profile | null> {
    const {
      data: { session },
    } = await this.client.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) {
      this.cachedProfile = null;
      this.cachedSnapshot = null;
      return null;
    }

    const deviceId = this.getOrCreateDeviceId();
    const storedToken = this.getStoredSessionToken();

    if (storedToken) {
      const storedLastActivity = this.getStoredLastActivityAt();
      if (isSessionInactiveExpired(storedLastActivity)) {
        try {
          await this.client.rpc('release_active_session', {
            p_app_name: this.appName,
            p_device_id: deviceId,
          });
        } catch {
          // Ignorar error de red al liberar sesión expirada
        }
        this.clearStoredSessionToken();
        this.clearStoredLastActivityAt();
        this.cachedProfile = null;
        this.cachedSnapshot = null;
        await this.client.auth.signOut({ scope: 'local' });
        this.setAuthNotice(SESSION_EXPIRED_MESSAGE);
        return null;
      }

      const shouldTouch =
        storedLastActivity === null ||
        Date.now() - storedLastActivity < SESSION_TOUCH_INTERVAL_MS * 2;

      const [profile, verifyRes] = await Promise.all([
        this.fetchProfileById(userId),
        this.client.rpc('verify_active_session', {
          p_app_name: this.appName,
          p_device_id: deviceId,
          p_session_token: storedToken,
          p_touch: shouldTouch,
        }),
      ]);

      if (!profile) {
        this.cachedProfile = null;
        this.cachedSnapshot = null;
        return null;
      }

      if (!profile.active) {
        try {
          await this.client.rpc('release_active_session', {
            p_app_name: this.appName,
            p_device_id: deviceId,
          });
        } catch {
          // Ignorar error de red al liberar sesión de cuenta desactivada
        }
        this.clearStoredSessionToken();
        this.clearStoredLastActivityAt();
        this.cachedProfile = null;
        this.cachedSnapshot = null;
        await this.client.auth.signOut({ scope: 'local' });
        this.setAuthNotice('Tu cuenta se encuentra desactivada.');
        return null;
      }

      if (verifyRes.error) {
        this.cachedProfile = profile;
        return profile;
      }

      const result = verifyRes.data as {
        valid?: boolean;
        reason?: string;
        device_label?: string;
      } | null;
      if (result && result.valid === false) {
        this.clearStoredSessionToken();
        this.clearStoredLastActivityAt();
        this.cachedProfile = null;
        this.cachedSnapshot = null;
        await this.client.auth.signOut({ scope: 'local' });
        this.setAuthNotice(
          result.reason === 'expired'
            ? SESSION_EXPIRED_MESSAGE
            : result.reason === 'replaced'
              ? formatActiveSessionConflictMessage(result.device_label)
              : SESSION_REVOKED_MESSAGE,
        );
        return null;
      }

      const now = Date.now();
      this.lastServerCheckAtMs = now;
      if (storedLastActivity === null) {
        this.setStoredLastActivityAt(now);
        this.lastLocalWriteAtMs = now;
      }
      if (shouldTouch) {
        this.lastServerTouchAtMs = now;
      }

      this.cachedProfile = profile;
      return profile;
    }

    const profile = await this.fetchProfileById(userId);
    if (!profile) {
      this.cachedProfile = null;
      this.cachedSnapshot = null;
      return null;
    }

    if (!profile.active) {
      try {
        await this.client.rpc('release_active_session', {
          p_app_name: this.appName,
          p_device_id: deviceId,
        });
      } catch {
        // Ignorar error de red al liberar sesión de cuenta desactivada
      }
      this.clearStoredSessionToken();
      this.cachedProfile = null;
      this.cachedSnapshot = null;
      await this.client.auth.signOut({ scope: 'local' });
      this.setAuthNotice('Tu cuenta se encuentra desactivada.');
      return null;
    }

    const newToken = createId();
    const { data, error } = await this.client.rpc('claim_active_session', {
      p_app_name: this.appName,
      p_device_id: deviceId,
      p_session_token: newToken,
      p_device_label: getCurrentDeviceLabel(),
    });
    if (error) {
      this.cachedProfile = profile;
      return profile;
    }
    const result = data as { allowed?: boolean; device_label?: string } | null;
    if (result && result.allowed === false) {
      this.cachedProfile = null;
      this.cachedSnapshot = null;
      await this.client.auth.signOut({ scope: 'local' });
      this.setAuthNotice(formatActiveSessionConflictMessage(result.device_label));
      return null;
    }
    if (result && result.allowed === true) {
      const now = Date.now();
      this.setStoredSessionToken(newToken);
      this.setStoredLastActivityAt(now);
      this.lastLocalWriteAtMs = now;
      this.lastServerTouchAtMs = now;
      this.lastServerCheckAtMs = now;
    }

    this.cachedProfile = profile;
    return profile;
  }

  async signIn(email: string, password: string): Promise<Profile> {
    this.cachedProfile = null;
    this.cachedSnapshot = null;
    const { data, error } = await this.client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      throw new Error(error.message);
    }
    const userId = data.user?.id;
    const profile = userId ? await this.fetchProfileById(userId) : null;
    if (!profile) {
      await this.client.auth.signOut({ scope: 'local' });
      throw new Error('Tu perfil aún no está habilitado en WorkDesk.');
    }
    if (!profile.active) {
      await this.client.auth.signOut({ scope: 'local' });
      throw new Error('Tu cuenta se encuentra desactivada.');
    }

    const deviceId = this.getOrCreateDeviceId();
    const sessionToken = createId();
    const { data: claimData, error: claimError } = await this.client.rpc('claim_active_session', {
      p_app_name: this.appName,
      p_device_id: deviceId,
      p_session_token: sessionToken,
      p_device_label: getCurrentDeviceLabel(),
    });

    if (claimError) {
      await this.client.auth.signOut({ scope: 'local' });
      throw new Error(claimError.message);
    }

    const claimResult = claimData as { allowed?: boolean; device_label?: string } | null;
    if (!claimResult?.allowed) {
      this.clearStoredSessionToken();
      this.clearStoredLastActivityAt();
      await this.client.auth.signOut({ scope: 'local' });
      throw new Error(formatActiveSessionConflictMessage(claimResult?.device_label));
    }

    const now = Date.now();
    this.setStoredSessionToken(sessionToken);
    this.setStoredLastActivityAt(now);
    this.lastLocalWriteAtMs = now;
    this.lastServerTouchAtMs = now;
    this.lastServerCheckAtMs = now;
    this.setAuthNotice(null);
    this.cachedProfile = profile;
    return profile;
  }

  async signOut(): Promise<void> {
    try {
      await this.client.rpc('release_active_session', {
        p_app_name: this.appName,
        p_device_id: this.getOrCreateDeviceId(),
      });
    } catch {
      // Garantizar cierre de sesión local incluso sin conexión
    }
    this.clearStoredSessionToken();
    this.clearStoredLastActivityAt();
    clearLegacyLocalGeminiApiKey();
    this.cachedProfile = null;
    this.cachedSnapshot = null;
    await this.client.auth.signOut({ scope: 'local' });
  }

  private async fetchProjectsSlice(isAdmin: boolean): Promise<Pick<FieldSnapshot, 'projects'>> {
    const projectsRes = isAdmin
      ? await this.client
          .from('projects')
          .select(
            'id, project_number, title, address, status, est_materiales, est_maquinarias_herramientas',
          )
          .order('updated_at', { ascending: false })
      : await this.client
          .from('projects')
          .select('id, project_number, title, address, status')
          .order('updated_at', { ascending: false });
    if (projectsRes.error) throw new Error(projectsRes.error.message);
    const projects: FieldProject[] = (projectsRes.data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        projectNumber: String(r.project_number ?? ''),
        title: String(r.title ?? ''),
        address: String(r.address ?? ''),
        status: String(r.status ?? 'pendiente'),
        estMateriales: isAdmin ? Number(r.est_materiales ?? 0) : null,
        estMaquinarias: isAdmin ? Number(r.est_maquinarias_herramientas ?? 0) : null,
      };
    });
    return { projects };
  }

  private async fetchMaterialsSlice(): Promise<Pick<FieldSnapshot, 'materials'>> {
    const materialsRes = await this.client
      .from('materials')
      .select('id, code, name, unit, unit_price, category')
      .order('name');
    if (materialsRes.error) throw new Error(materialsRes.error.message);
    const materials: CatalogMaterial[] = (materialsRes.data ?? []).map((row) => ({
      id: String(row.id),
      code: String(row.code ?? ''),
      name: String(row.name ?? ''),
      unit: String(row.unit ?? 'Unid'),
      unitPrice: Number(row.unit_price ?? 0),
      category: String(row.category ?? 'General'),
    }));
    return { materials };
  }

  private async fetchExpensesSlice(): Promise<Pick<FieldSnapshot, 'expenses'>> {
    const expensesRes = await this.client
      .from('project_expenses')
      .select('*')
      .in('category', ['materiales', 'maquinarias_herramientas'])
      .order('expense_date', { ascending: false });
    if (expensesRes.error) throw new Error(expensesRes.error.message);
    const expenses: FieldExpense[] = (expensesRes.data ?? []).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      category: (row.category as FieldExpenseCategory) ?? 'materiales',
      description: String(row.description ?? ''),
      amount: Number(row.amount ?? 0),
      date: String(row.expense_date ?? ''),
      documentRef: String(row.document_ref ?? ''),
      documentType: row.document_type === 'factura' ? 'factura' : 'boleta',
      vendor: String(row.vendor ?? ''),
      quantity: Number(row.quantity ?? 1),
      unit: String(row.unit ?? 'Unid'),
      unitPrice: Number(row.unit_price ?? 0),
      discountPercent: Number(row.discount_percent ?? 0),
      netAmount: Number(row.net_amount ?? 0),
      taxAmount: Number(row.tax_amount ?? 0),
      receiptPath: String(row.receipt_path ?? ''),
      sourceApp: String(row.source_app ?? 'workdesk'),
      createdBy: String(row.created_by),
      createdAt: String(row.created_at ?? ''),
    }));
    return { expenses };
  }

  private async fetchAdvancesSlice(): Promise<Pick<FieldSnapshot, 'advances'>> {
    const [advancesRes, financeAdvancesRes] = await Promise.all([
      this.client
        .from('project_advances')
        .select('*')
        .order('advance_date', { ascending: false }),
      this.client
        .from('finance_transactions')
        .select(
          'id, project_id, amount, tx_date, description, payment_method, counterparty, document_ref, receipt_path, category, created_by, created_at',
        )
        .eq('tx_type', 'ingreso')
        .not('project_id', 'is', null)
        .in('category', ['abono_proyecto', 'anticipo'])
        .order('tx_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);
    if (advancesRes.error) throw new Error(advancesRes.error.message);
    if (financeAdvancesRes.error) throw new Error(financeAdvancesRes.error.message);

    const financeAdvances: FieldAdvance[] = (financeAdvancesRes.data ?? []).map((row) => ({
      id: `fin-${String(row.id)}`,
      projectId: String(row.project_id),
      amount: Number(row.amount ?? 0),
      date: String(row.tx_date ?? ''),
      description: String(row.description ?? 'Abono desde Finanzas'),
      method:
        row.payment_method === 'efectivo'
          ? 'efectivo'
          : row.payment_method === 'tarjeta'
            ? 'tarjeta'
            : 'transferencia',
      bank: '',
      senderName: String(row.counterparty ?? ''),
      operationNumber: String(row.document_ref ?? ''),
      receiptPath: String(row.receipt_path ?? ''),
      source: 'finanzas',
      createdBy: String(row.created_by),
      createdAt: String(row.created_at ?? ''),
    }));

    const legacyAdvances: FieldAdvance[] = (advancesRes.data ?? []).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      amount: Number(row.amount ?? 0),
      date: String(row.advance_date ?? ''),
      description: String(row.description ?? 'Abono'),
      method: row.method === 'transferencia' ? 'transferencia' : 'efectivo',
      bank: String(row.bank ?? ''),
      senderName: String(row.sender_name ?? ''),
      operationNumber: String(row.operation_number ?? ''),
      receiptPath: String(row.receipt_path ?? ''),
      source: 'legacy',
      createdBy: String(row.created_by),
      createdAt: String(row.created_at ?? ''),
    }));

    const advances: FieldAdvance[] = [...financeAdvances, ...legacyAdvances].sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });
    return { advances };
  }

  private async fetchLogisticsSlice(): Promise<
    Pick<FieldSnapshot, 'stockItems' | 'logisticsPurchases'>
  > {
    const [stockItemsRes, logisticsPurchasesRes] = await Promise.all([
      this.client
        .from('stock_items')
        .select('id, code, name, category, unit, quantity, location')
        .order('name'),
      this.client
        .from('logistics_purchases')
        .select('*')
        .order('purchase_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);
    if (stockItemsRes.error) throw new Error(stockItemsRes.error.message);
    if (logisticsPurchasesRes.error) throw new Error(logisticsPurchasesRes.error.message);

    const stockItems: FieldStockItem[] = (stockItemsRes.data ?? []).map((row) => ({
      id: String(row.id),
      code: String(row.code ?? ''),
      name: String(row.name ?? ''),
      category: (row.category === 'epp' || row.category === 'herramientas'
        ? row.category
        : 'materiales') as StockCategory,
      unit: String(row.unit ?? 'Unid'),
      quantity: Number(row.quantity ?? 0),
      location: String(row.location ?? ''),
    }));

    const logisticsPurchases: LogisticsPurchase[] = (logisticsPurchasesRes.data ?? []).map((row) => ({
      id: String(row.id),
      stockItemId: row.stock_item_id ? String(row.stock_item_id) : null,
      stockMovementId: row.stock_movement_id ? String(row.stock_movement_id) : null,
      category: (row.category === 'epp' || row.category === 'herramientas'
        ? row.category
        : 'materiales') as StockCategory,
      description: String(row.description ?? ''),
      amount: Number(row.amount ?? 0),
      date: String(row.purchase_date ?? ''),
      documentRef: String(row.document_ref ?? ''),
      documentType: row.document_type === 'factura' ? 'factura' : 'boleta',
      vendor: String(row.vendor ?? ''),
      quantity: Number(row.quantity ?? 1),
      unit: String(row.unit ?? 'Unid'),
      unitPrice: Number(row.unit_price ?? 0),
      discountPercent: Number(row.discount_percent ?? 0),
      netAmount: Number(row.net_amount ?? 0),
      taxAmount: Number(row.tax_amount ?? 0),
      receiptPath: String(row.receipt_path ?? ''),
      sourceApp: String(row.source_app ?? 'workdesk_gastos'),
      createdBy: String(row.created_by),
      createdAt: String(row.created_at ?? ''),
    }));
    return { stockItems, logisticsPurchases };
  }

  private fetchScopeSlice(
    scope: GastosSyncScope,
    isAdmin: boolean,
  ): Promise<Partial<FieldSnapshot>> {
    switch (scope) {
      case 'profiles':
        return Promise.resolve({ profiles: [] });
      case 'projects':
        return this.fetchProjectsSlice(isAdmin);
      case 'materials':
        return this.fetchMaterialsSlice();
      case 'expenses':
        return this.fetchExpensesSlice();
      case 'advances':
        return this.fetchAdvancesSlice();
      case 'logistics':
        return this.fetchLogisticsSlice();
    }
  }

  async getSnapshot(knownUser?: Profile | null): Promise<FieldSnapshot> {
    const user = knownUser ?? this.cachedProfile ?? (await this.getCurrentUser());
    const isAdmin = user?.role === 'admin';

    const [
      projectsSlice,
      materialsSlice,
      expensesSlice,
      advancesSlice,
      logisticsSlice,
    ] = await Promise.all([
      this.fetchProjectsSlice(isAdmin),
      this.fetchMaterialsSlice(),
      this.fetchExpensesSlice(),
      this.fetchAdvancesSlice(),
      this.fetchLogisticsSlice(),
    ]);

    const snapshot: FieldSnapshot = {
      profiles: [],
      ...projectsSlice,
      ...materialsSlice,
      ...expensesSlice,
      ...advancesSlice,
      ...logisticsSlice,
    };
    this.cachedSnapshot = snapshot;
    return snapshot;
  }

  async getPartialSnapshot(
    scopes: GastosSyncScope[],
    knownUser?: Profile | null,
  ): Promise<FieldSnapshot> {
    if (!this.cachedSnapshot || scopes.length === 0) {
      return this.getSnapshot(knownUser);
    }
    const user = knownUser ?? this.cachedProfile ?? (await this.getCurrentUser());
    const isAdmin = user?.role === 'admin';
    const uniqueScopes = Array.from(new Set(scopes));
    const slices = await Promise.all(
      uniqueScopes.map((scope) => this.fetchScopeSlice(scope, isAdmin)),
    );
    const merged: FieldSnapshot = Object.assign({}, this.cachedSnapshot, ...slices);
    this.cachedSnapshot = merged;
    return merged;
  }

  async addExpenses(inputs: FieldExpenseInput[]): Promise<FieldExpense[]> {
    const user = this.cachedProfile ?? (await this.getCurrentUser());
    if (!user) throw new Error('Debes iniciar sesión.');

    const now = new Date().toISOString();
    const rows = inputs.map((inp) => ({
      id: createId(),
      project_id: inp.projectId,
      category: inp.category,
      description: inp.description.trim(),
      amount: Math.max(0, Math.round(inp.amount)),
      expense_date: inp.date || getTodayISO(),
      document_ref: inp.documentRef.trim(),
      document_type: inp.documentType,
      vendor: inp.vendor.trim(),
      quantity: inp.quantity > 0 ? inp.quantity : 1,
      unit: inp.unit.trim() || 'Unid',
      unit_price: Math.max(0, Math.round(inp.unitPrice)),
      discount_percent: Math.min(100, Math.max(0, inp.discountPercent)),
      net_amount: Math.max(0, Math.round(inp.netAmount)),
      tax_amount: Math.max(0, Math.round(inp.taxAmount)),
      receipt_path: inp.receiptPath,
      source_app: 'workdesk_gastos',
      created_by: user.id,
      created_at: now,
    }));

    const { error } = await this.client.from('project_expenses').insert(rows);
    if (error) throw new Error(error.message);

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      category: r.category,
      description: r.description,
      amount: r.amount,
      date: r.expense_date,
      documentRef: r.document_ref,
      documentType: r.document_type,
      vendor: r.vendor,
      quantity: r.quantity,
      unit: r.unit,
      unitPrice: r.unit_price,
      discountPercent: r.discount_percent,
      netAmount: r.net_amount,
      taxAmount: r.tax_amount,
      receiptPath: r.receipt_path,
      sourceApp: r.source_app,
      createdBy: r.created_by,
      createdAt: r.created_at,
    }));
  }

  private isSafeReceiptStoragePath(path: string): boolean {
    const clean = (path || '').trim();
    if (!clean) return false;
    return !(
      /^[a-z][a-z0-9+.-]*:/i.test(clean) ||
      clean.startsWith('/') ||
      clean.includes('//') ||
      clean.includes('\\') ||
      clean.includes('..') ||
      !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9._-]+)+$/.test(clean)
    );
  }

  private async cleanupReceiptIfOrphaned(receiptPath: string): Promise<void> {
    const clean = (receiptPath || '').trim();
    if (!this.isSafeReceiptStoragePath(clean)) return;

    try {
      const [expRes, advRes, logRes, finRes] = await Promise.all([
        this.client
          .from('project_expenses')
          .select('id', { count: 'exact', head: true })
          .eq('receipt_path', clean),
        this.client
          .from('project_advances')
          .select('id', { count: 'exact', head: true })
          .eq('receipt_path', clean),
        this.client
          .from('logistics_purchases')
          .select('id', { count: 'exact', head: true })
          .eq('receipt_path', clean),
        this.client
          .from('finance_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('receipt_path', clean),
      ]);

      if (expRes.error || advRes.error || logRes.error || finRes.error) {
        return;
      }

      const refCount =
        (expRes.count ?? 0) +
        (advRes.count ?? 0) +
        (logRes.count ?? 0) +
        (finRes.count ?? 0);
      if (refCount > 0) return;

      await this.client.storage.from('receipts').remove([clean]);
    } catch {
      // Limpieza best-effort para no bloquear la operación principal
    }
  }

  async deleteExpense(expenseId: string): Promise<void> {
    let receiptPath =
      this.cachedSnapshot?.expenses.find((e) => e.id === expenseId)?.receiptPath ?? '';
    if (!receiptPath) {
      const lookup = await this.client
        .from('project_expenses')
        .select('receipt_path')
        .eq('id', expenseId)
        .maybeSingle();
      if (!lookup.error && lookup.data?.receipt_path) {
        receiptPath = String(lookup.data.receipt_path);
      }
    }

    const { error } = await this.client.from('project_expenses').delete().eq('id', expenseId);
    if (error) throw new Error(error.message);

    if (receiptPath) {
      await this.cleanupReceiptIfOrphaned(receiptPath);
    }
  }

  async addLogisticsPurchases(inputs: LogisticsPurchaseInput[]): Promise<LogisticsPurchase[]> {
    const today = getTodayISO();
    const payload = inputs.map((inp) => ({
      stock_item_id: inp.stockItemId ?? null,
      category: inp.category,
      description: inp.description.trim(),
      amount: Math.max(0, Math.round(inp.amount)),
      purchase_date: inp.date || today,
      document_ref: inp.documentRef.trim(),
      document_type: inp.documentType,
      vendor: inp.vendor.trim(),
      quantity: inp.quantity > 0 ? inp.quantity : 1,
      unit: inp.unit.trim() || 'Unid',
      unit_price: Math.max(0, Math.round(inp.unitPrice)),
      discount_percent: Math.min(100, Math.max(0, inp.discountPercent)),
      net_amount: Math.max(0, Math.round(inp.netAmount)),
      tax_amount: Math.max(0, Math.round(inp.taxAmount)),
      receipt_path: inp.receiptPath,
    }));

    const { data, error } = await this.client.rpc('record_logistics_purchases', {
      p_items: payload,
    });
    if (error) throw new Error(error.message);

    const rows = Array.isArray(data) ? data : [];
    return rows.map((row) => ({
      id: String(row.id),
      stockItemId: row.stock_item_id ? String(row.stock_item_id) : null,
      stockMovementId: row.stock_movement_id ? String(row.stock_movement_id) : null,
      category: (row.category === 'epp' || row.category === 'herramientas'
        ? row.category
        : 'materiales') as StockCategory,
      description: String(row.description ?? ''),
      amount: Number(row.amount ?? 0),
      date: String(row.purchase_date ?? ''),
      documentRef: String(row.document_ref ?? ''),
      documentType: row.document_type === 'factura' ? 'factura' : 'boleta',
      vendor: String(row.vendor ?? ''),
      quantity: Number(row.quantity ?? 1),
      unit: String(row.unit ?? 'Unid'),
      unitPrice: Number(row.unit_price ?? 0),
      discountPercent: Number(row.discount_percent ?? 0),
      netAmount: Number(row.net_amount ?? 0),
      taxAmount: Number(row.tax_amount ?? 0),
      receiptPath: String(row.receipt_path ?? ''),
      sourceApp: String(row.source_app ?? 'workdesk_gastos'),
      createdBy: String(row.created_by),
      createdAt: String(row.created_at ?? ''),
    }));
  }

  async deleteLogisticsPurchase(purchaseId: string): Promise<void> {
    let receiptPath =
      this.cachedSnapshot?.logisticsPurchases.find((p) => p.id === purchaseId)?.receiptPath ?? '';
    if (!receiptPath) {
      const lookup = await this.client
        .from('logistics_purchases')
        .select('receipt_path')
        .eq('id', purchaseId)
        .maybeSingle();
      if (!lookup.error && lookup.data?.receipt_path) {
        receiptPath = String(lookup.data.receipt_path);
      }
    }

    const { error } = await this.client.rpc('delete_logistics_purchase', {
      p_purchase_id: purchaseId,
    });
    if (error) throw new Error(error.message);

    if (receiptPath) {
      await this.cleanupReceiptIfOrphaned(receiptPath);
    }
  }

  async uploadReceiptImage(dataUrl: string, prefix: 'exp' = 'exp'): Promise<string> {
    if (!dataUrl) return '';
    const user = this.cachedProfile ?? (await this.getCurrentUser());
    if (!user) throw new Error('Debes iniciar sesión para subir comprobantes.');

    const filePath = `${user.id}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const blob = dataUrlToBlob(dataUrl);

    const { error } = await this.client.storage.from('receipts').upload(filePath, blob, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    if (error) throw new Error(`Error subiendo foto: ${error.message}`);
    return filePath;
  }

  async deleteReceiptImage(receiptPath: string): Promise<void> {
    if (!receiptPath) return;
    await this.cleanupReceiptIfOrphaned(receiptPath);
  }

  async getReceiptImageUrl(receiptPath: string): Promise<string | null> {
    const clean = (receiptPath || '').trim();
    if (!clean) return null;
    if (!this.isSafeReceiptStoragePath(clean)) {
      throw new Error('Ruta de comprobante no válida.');
    }
    const { data, error } = await this.client.storage
      .from('receipts')
      .createSignedUrl(clean, 3600);
    if (error || !data?.signedUrl) {
      throw new Error('No se pudo cargar la imagen del comprobante.');
    }
    const { supabaseUrl } = getAppConfig();
    const expectedOrigin = supabaseUrl ? new URL(supabaseUrl).origin : '';
    const parsedSigned = new URL(data.signedUrl);
    if (
      parsedSigned.protocol !== 'https:' ||
      (expectedOrigin && parsedSigned.origin !== expectedOrigin)
    ) {
      throw new Error('Enlace de comprobante no válido.');
    }
    return data.signedUrl;
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    const tables = [
      'projects',
      'project_assignments',
      'project_expenses',
      'project_advances',
      'finance_transactions',
      'materials',
      'stock_items',
      'logistics_purchases',
      'profiles',
    ];
    let disposed = false;
    let channel: RealtimeChannel | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingTables = new Set<string>();

    const flush = () => {
      if (disposed) return;
      debounceTimer = null;
      const changed = pendingTables;
      pendingTables = new Set<string>();
      if (changed.size === 0) return;
      listener({
        summary: 'Sincronización en vivo con WorkDesk',
        scopes: tablesToGastosScopes(changed),
        requiresAuthCheck: doesGastosTableChangeRequireAuthCheck(changed),
        timestamp: new Date().toISOString(),
      });
    };

    const scheduleTableChange = (table: string) => {
      if (disposed) return;
      pendingTables.add(table);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flush, 60);
    };

    const connect = async () => {
      const {
        data: { session },
      } = await this.client.auth.getSession();
      if (disposed || !session?.access_token) return;

      await this.client.realtime.setAuth(session.access_token);
      if (disposed) return;

      channel = this.client.channel(`workdesk-gastos-realtime-${Date.now()}`);
      for (const table of tables) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
          scheduleTableChange(table);
        });
      }
      // Escuchar solo DELETE para detectar cierre remoto sin bucles con last_seen_at
      channel.on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'user_active_sessions' },
        () => {
          scheduleTableChange('user_active_sessions');
        },
      );
      channel.subscribe();
    };

    void connect();

    const {
      data: { subscription: authSubscription },
    } = this.client.auth.onAuthStateChange((_event, session) => {
      if (disposed) return;
      if (session?.access_token) {
        void this.client.realtime.setAuth(session.access_token);
      }
    });

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      authSubscription.unsubscribe();
      if (channel) {
        void this.client.removeChannel(channel);
      }
    };
  }
}
