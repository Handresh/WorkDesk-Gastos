export type UserRole = 'admin' | 'employee';

export type AppEnvironment = 'production' | 'demo';

export type DataMode = 'local' | 'supabase';

export type RealtimeStatus = 'live' | 'syncing' | 'offline';

export type FieldExpenseCategory = 'materiales' | 'maquinarias_herramientas';

export const LOGISTICS_TARGET_ID = '__logistics__' as const;

export type StockCategory = 'materiales' | 'epp' | 'herramientas';

export type DocumentType = 'boleta' | 'factura';

export type AdvanceMethod = 'efectivo' | 'transferencia';

export interface Profile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  jobTitle: string;
  active: boolean;
}

export interface FieldProject {
  id: string;
  projectNumber: string;
  title: string;
  address: string;
  status: string;
  estMateriales: number | null;
  estMaquinarias: number | null;
}

export interface CatalogMaterial {
  id: string;
  code: string;
  name: string;
  unit: string;
  unitPrice: number;
  category: string;
}

export interface FieldStockItem {
  id: string;
  code: string;
  name: string;
  category: StockCategory;
  unit: string;
  quantity: number;
  location: string;
}

export interface LogisticsPurchase {
  id: string;
  stockItemId: string | null;
  stockMovementId: string | null;
  category: StockCategory;
  description: string;
  amount: number;
  date: string;
  documentRef: string;
  documentType: DocumentType;
  vendor: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent: number;
  netAmount: number;
  taxAmount: number;
  receiptPath: string;
  sourceApp: string;
  createdBy: string;
  createdAt: string;
}

export interface LogisticsPurchaseInput {
  stockItemId?: string | null;
  category: StockCategory;
  description: string;
  amount: number;
  date: string;
  documentRef: string;
  documentType: DocumentType;
  vendor: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent: number;
  netAmount: number;
  taxAmount: number;
  receiptPath: string;
}

export interface FieldExpense {
  id: string;
  projectId: string;
  category: FieldExpenseCategory;
  description: string;
  amount: number;
  date: string;
  documentRef: string;
  documentType: DocumentType;
  vendor: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent: number;
  netAmount: number;
  taxAmount: number;
  receiptPath: string;
  sourceApp: string;
  createdBy: string;
  createdAt: string;
}

export interface FieldExpenseInput {
  projectId: string;
  category: FieldExpenseCategory;
  description: string;
  amount: number;
  date: string;
  documentRef: string;
  documentType: DocumentType;
  vendor: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent: number;
  netAmount: number;
  taxAmount: number;
  receiptPath: string;
}

export interface FieldAdvance {
  id: string;
  projectId: string;
  amount: number;
  date: string;
  description: string;
  method: AdvanceMethod;
  bank: string;
  senderName: string;
  operationNumber: string;
  receiptPath: string;
  createdBy: string;
  createdAt: string;
}

export interface FieldAdvanceInput {
  projectId: string;
  amount: number;
  date: string;
  description: string;
  method: AdvanceMethod;
  bank: string;
  senderName: string;
  operationNumber: string;
  receiptPath: string;
}

export interface ScannedReceiptItem {
  categoria: FieldExpenseCategory;
  nombre: string;
  cantidad: number;
  unidad: string;
  valorUnitario: number;
  descuento: number;
  subtotal: number;
}

export interface ScannedReceipt {
  tipoDocumento: DocumentType;
  fecha: string | null;
  comercio: string;
  numeroBoleta: string;
  descuentoGlobal: number;
  items: ScannedReceiptItem[];
}

export interface ScannedTransfer {
  monto: number;
  fecha: string | null;
  banco: string;
  remitente: string;
  numeroOperacion: string;
}

export interface FieldSnapshot {
  profiles: Profile[];
  projects: FieldProject[];
  materials: CatalogMaterial[];
  expenses: FieldExpense[];
  advances: FieldAdvance[];
  stockItems: FieldStockItem[];
  logisticsPurchases: LogisticsPurchase[];
}
