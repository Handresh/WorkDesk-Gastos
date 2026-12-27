import type { GastosSyncScope } from '@/domain/realtimeScopes';
import type {
  AppEnvironment,
  DataMode,
  FieldExpense,
  FieldExpenseInput,
  FieldSnapshot,
  LogisticsPurchase,
  LogisticsPurchaseInput,
  Profile,
} from '@/domain/types';

export interface RealtimeEvent {
  summary: string;
  scopes?: GastosSyncScope[];
  requiresAuthCheck?: boolean;
  timestamp: string;
}

export interface GastosRepository {
  readonly environment: AppEnvironment;
  readonly mode: DataMode;
  getCurrentUser(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<Profile>;
  signOut(): Promise<void>;
  consumeAuthNotice?(): string | null;
  recordUserActivity?(onSessionInvalid?: () => void): void;
  checkSessionInactivity?(): Promise<boolean>;
  switchDemoUser?(userId: string): Promise<Profile>;
  resetDemoData?(): Promise<FieldSnapshot>;

  getSnapshot(knownUser?: Profile | null): Promise<FieldSnapshot>;
  getPartialSnapshot?(
    scopes: GastosSyncScope[],
    knownUser?: Profile | null,
  ): Promise<FieldSnapshot>;
  addExpenses(inputs: FieldExpenseInput[]): Promise<FieldExpense[]>;
  deleteExpense(expenseId: string): Promise<void>;
  addLogisticsPurchases(inputs: LogisticsPurchaseInput[]): Promise<LogisticsPurchase[]>;
  deleteLogisticsPurchase(purchaseId: string): Promise<void>;

  uploadReceiptImage(dataUrl: string, prefix?: 'exp'): Promise<string>;
  deleteReceiptImage?(receiptPath: string): Promise<void>;
  getReceiptImageUrl(receiptPath: string): Promise<string | null>;

  subscribe(listener: (event: RealtimeEvent) => void): () => void;
}
