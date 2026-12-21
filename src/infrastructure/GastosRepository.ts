import type {
  AppEnvironment,
  DataMode,
  FieldAdvance,
  FieldAdvanceInput,
  FieldExpense,
  FieldExpenseInput,
  FieldSnapshot,
  LogisticsPurchase,
  LogisticsPurchaseInput,
  Profile,
} from '@/domain/types';

export interface RealtimeEvent {
  summary: string;
  timestamp: string;
}

export interface GastosRepository {
  readonly environment: AppEnvironment;
  readonly mode: DataMode;
  getCurrentUser(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<Profile>;
  signOut(): Promise<void>;
  switchDemoUser?(userId: string): Promise<Profile>;
  resetDemoData?(): Promise<FieldSnapshot>;

  getSnapshot(): Promise<FieldSnapshot>;
  addExpenses(inputs: FieldExpenseInput[]): Promise<FieldExpense[]>;
  deleteExpense(expenseId: string): Promise<void>;
  addAdvance(input: FieldAdvanceInput): Promise<FieldAdvance>;
  deleteAdvance(advanceId: string): Promise<void>;
  addLogisticsPurchases(inputs: LogisticsPurchaseInput[]): Promise<LogisticsPurchase[]>;
  deleteLogisticsPurchase(purchaseId: string): Promise<void>;

  uploadReceiptImage(dataUrl: string, prefix: 'exp' | 'adv'): Promise<string>;
  getReceiptImageUrl(receiptPath: string): Promise<string | null>;

  subscribe(listener: (event: RealtimeEvent) => void): () => void;
}
