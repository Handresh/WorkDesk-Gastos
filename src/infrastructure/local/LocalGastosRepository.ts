import type {
  FieldAdvance,
  FieldAdvanceInput,
  FieldExpense,
  FieldExpenseInput,
  FieldSnapshot,
  FieldStockItem,
  LogisticsPurchase,
  LogisticsPurchaseInput,
  Profile,
  StockCategory,
} from '@/domain/types';
import type { GastosRepository, RealtimeEvent } from '@/infrastructure/GastosRepository';
import { getLocalReceiptImage, saveLocalReceiptImage } from './receiptStore';
import { createDemoSnapshot } from './seedData';

const STORAGE_KEY = 'workdesk_gastos_demo_state_v1';
const SESSION_KEY = 'workdesk_gastos_demo_session_v1';
const CHANNEL_NAME = 'workdesk_gastos_demo_realtime_v1';

export class LocalGastosRepository implements GastosRepository {
  readonly environment = 'demo' as const;
  readonly mode = 'local' as const;
  private readonly tabId = `tab-${Math.random().toString(36).slice(2, 9)}`;
  private readonly channel: BroadcastChannel | null;
  private listeners = new Set<(event: RealtimeEvent) => void>();

  constructor() {
    this.channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
    if (this.channel) {
      this.channel.onmessage = (msg: MessageEvent<RealtimeEvent & { senderTabId?: string }>) => {
        if (msg.data?.senderTabId === this.tabId) return;
        this.notify(msg.data?.summary || 'Datos actualizados');
      };
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) {
          this.notify('Actualizado desde otra pestaña');
        }
      });
    }
  }

  private readState(): FieldSnapshot {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createDemoSnapshot();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    try {
      const parsed = JSON.parse(raw) as FieldSnapshot;
      return {
        ...parsed,
        stockItems: Array.isArray(parsed.stockItems) ? parsed.stockItems : [],
        logisticsPurchases: Array.isArray(parsed.logisticsPurchases)
          ? parsed.logisticsPurchases
          : [],
      };
    } catch {
      const seed = createDemoSnapshot();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
  }

  private writeState(snapshot: FieldSnapshot, summary: string): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    const event = { summary, timestamp: new Date().toISOString(), senderTabId: this.tabId };
    this.channel?.postMessage(event);
    this.notify(summary);
  }

  private notify(summary: string): void {
    const event: RealtimeEvent = { summary, timestamp: new Date().toISOString() };
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async getCurrentUser(): Promise<Profile | null> {
    const snap = this.readState();
    const uid = sessionStorage.getItem(SESSION_KEY);
    if (uid) {
      const found = snap.profiles.find((p) => p.id === uid);
      if (found) return found;
    }
    const def = snap.profiles[0] ?? null;
    if (def) sessionStorage.setItem(SESSION_KEY, def.id);
    return def;
  }

  async signIn(email: string): Promise<Profile> {
    const snap = this.readState();
    const found = snap.profiles.find((p) => p.email.toLowerCase() === email.trim().toLowerCase());
    if (!found) throw new Error('Usuario demo no encontrado.');
    sessionStorage.setItem(SESSION_KEY, found.id);
    return found;
  }

  async signOut(): Promise<void> {
    sessionStorage.removeItem(SESSION_KEY);
  }

  async switchDemoUser(userId: string): Promise<Profile> {
    const snap = this.readState();
    const found = snap.profiles.find((p) => p.id === userId);
    if (!found) throw new Error('Cuenta demo no encontrada.');
    sessionStorage.setItem(SESSION_KEY, found.id);
    return found;
  }

  async resetDemoData(): Promise<FieldSnapshot> {
    const seed = createDemoSnapshot();
    this.writeState(seed, 'Datos demo restablecidos');
    return seed;
  }

  async getSnapshot(): Promise<FieldSnapshot> {
    const snap = this.readState();
    const user = await this.getCurrentUser();
    const isAdmin = user?.role === 'admin';
    return {
      ...snap,
      projects: snap.projects.map((p) => ({
        ...p,
        estMateriales: isAdmin ? p.estMateriales : null,
        estMaquinarias: isAdmin ? p.estMaquinarias : null,
      })),
    };
  }

  async addExpenses(inputs: FieldExpenseInput[]): Promise<FieldExpense[]> {
    const snap = this.readState();
    const user = await this.getCurrentUser();
    const now = new Date().toISOString();

    const created: FieldExpense[] = inputs.map((inp) => ({
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...inp,
      amount: Math.max(0, Math.round(inp.amount)),
      sourceApp: 'workdesk_gastos',
      createdBy: user?.id ?? 'demo-admin',
      createdAt: now,
    }));

    this.writeState(
      { ...snap, expenses: [...created, ...snap.expenses] },
      `${created.length} gasto(s) registrado(s)`,
    );
    return created;
  }

  async deleteExpense(expenseId: string): Promise<void> {
    const snap = this.readState();
    this.writeState(
      { ...snap, expenses: snap.expenses.filter((e) => e.id !== expenseId) },
      'Gasto eliminado',
    );
  }

  async addAdvance(input: FieldAdvanceInput): Promise<FieldAdvance> {
    const snap = this.readState();
    const user = await this.getCurrentUser();
    const now = new Date().toISOString();

    const created: FieldAdvance = {
      id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...input,
      amount: Math.max(0, Math.round(input.amount)),
      createdBy: user?.id ?? 'demo-admin',
      createdAt: now,
    };

    this.writeState(
      { ...snap, advances: [created, ...snap.advances] },
      `Abono registrado: ${created.description}`,
    );
    return created;
  }

  async deleteAdvance(advanceId: string): Promise<void> {
    const snap = this.readState();
    this.writeState(
      { ...snap, advances: snap.advances.filter((a) => a.id !== advanceId) },
      'Abono eliminado',
    );
  }

  async addLogisticsPurchases(inputs: LogisticsPurchaseInput[]): Promise<LogisticsPurchase[]> {
    const snap = this.readState();
    const user = await this.getCurrentUser();
    const now = new Date().toISOString();
    const nextStockItems: FieldStockItem[] = [...(snap.stockItems ?? [])];
    const created: LogisticsPurchase[] = [];

    const prefixFor = (cat: StockCategory) =>
      cat === 'epp' ? 'STK-EPP' : cat === 'herramientas' ? 'STK-HER' : 'STK-MAT';

    for (const inp of inputs) {
      const desc = inp.description.trim();
      const qty = Math.max(0.001, Number(inp.quantity.toFixed(3)));
      let idx = inp.stockItemId
        ? nextStockItems.findIndex((s) => s.id === inp.stockItemId)
        : -1;
      if (idx < 0) {
        idx = nextStockItems.findIndex(
          (s) => s.category === inp.category && s.name.trim().toLowerCase() === desc.toLowerCase(),
        );
      }

      let stockItemId: string;
      if (idx >= 0) {
        const current = nextStockItems[idx];
        stockItemId = current.id;
        nextStockItems[idx] = {
          ...current,
          quantity: Number((current.quantity + qty).toFixed(3)),
        };
      } else {
        const prefix = prefixFor(inp.category);
        const maxSeq = nextStockItems.reduce((acc, s) => {
          const match = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(s.code);
          const seq = match ? Number.parseInt(match[1], 10) : 0;
          return Number.isFinite(seq) && seq > acc ? seq : acc;
        }, 0);
        stockItemId = `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        nextStockItems.push({
          id: stockItemId,
          code: `${prefix}-${String(maxSeq + 1).padStart(3, '0')}`,
          name: desc,
          category: inp.category,
          unit: inp.unit.trim() || 'Unid',
          quantity: qty,
          location: 'Bodega',
        });
      }

      created.push({
        id: `lp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        stockItemId,
        stockMovementId: null,
        category: inp.category,
        description: desc,
        amount: Math.max(0, Math.round(inp.amount)),
        date: inp.date || now.slice(0, 10),
        documentRef: inp.documentRef.trim(),
        documentType: inp.documentType,
        vendor: inp.vendor.trim(),
        quantity: qty,
        unit: inp.unit.trim() || 'Unid',
        unitPrice: Math.max(0, Math.round(inp.unitPrice)),
        discountPercent: Math.min(100, Math.max(0, inp.discountPercent)),
        netAmount: Math.max(0, Math.round(inp.netAmount)),
        taxAmount: Math.max(0, Math.round(inp.taxAmount)),
        receiptPath: inp.receiptPath,
        sourceApp: 'workdesk_gastos',
        createdBy: user?.id ?? 'demo-admin',
        createdAt: now,
      });
    }

    this.writeState(
      {
        ...snap,
        stockItems: nextStockItems,
        logisticsPurchases: [...created, ...(snap.logisticsPurchases ?? [])],
      },
      `${created.length} compra(s) ingresada(s) a Logística`,
    );
    return created;
  }

  async deleteLogisticsPurchase(purchaseId: string): Promise<void> {
    const snap = this.readState();
    const target = (snap.logisticsPurchases ?? []).find((p) => p.id === purchaseId);
    const nextStockItems =
      target && target.stockItemId
        ? (snap.stockItems ?? []).map((s) =>
            s.id === target.stockItemId
              ? { ...s, quantity: Math.max(0, Number((s.quantity - target.quantity).toFixed(3))) }
              : s,
          )
        : snap.stockItems ?? [];

    this.writeState(
      {
        ...snap,
        stockItems: nextStockItems,
        logisticsPurchases: (snap.logisticsPurchases ?? []).filter((p) => p.id !== purchaseId),
      },
      'Compra de Logística eliminada',
    );
  }

  async uploadReceiptImage(dataUrl: string, prefix: 'exp' | 'adv'): Promise<string> {
    if (!dataUrl) return '';
    const id = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return saveLocalReceiptImage(id, dataUrl);
  }

  async getReceiptImageUrl(receiptPath: string): Promise<string | null> {
    return getLocalReceiptImage(receiptPath);
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
