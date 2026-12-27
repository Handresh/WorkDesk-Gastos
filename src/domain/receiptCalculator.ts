import { formatCLP, formatNumberEsCL, roundCLP } from './currency';
import type {
  DocumentType,
  FieldAdvance,
  FieldExpense,
  FieldExpenseCategory,
  FieldProject,
  LogisticsPurchase,
  StockCategory,
} from './types';

export const STOCK_CATEGORY_LABELS: Record<StockCategory, string> = {
  materiales: 'Materiales',
  epp: 'EPP',
  herramientas: 'Herramientas',
};

const EPP_NAME_PATTERN =
  /casco|guante|lente|antiparra|zapato|bot[ií]n|arn[eé]s|chaleco|protector|mascarilla|respirador|orejera|tap[oó]n|\bepp\b/i;

export function inferStockCategoryFromScannedItem(
  categoria: FieldExpenseCategory,
  nombre: string,
): StockCategory {
  if (EPP_NAME_PATTERN.test(nombre)) {
    return 'epp';
  }
  if (categoria === 'maquinarias_herramientas') {
    return 'herramientas';
  }
  return 'materiales';
}

export interface LogisticsSummary {
  totalSpent: number;
  materialsSpent: number;
  eppSpent: number;
  toolsSpent: number;
  purchaseCount: number;
  totalUnits: number;
}

export function calculateLogisticsSummary(purchases: LogisticsPurchase[]): LogisticsSummary {
  let materialsSpent = 0;
  let eppSpent = 0;
  let toolsSpent = 0;
  let totalUnits = 0;

  for (const purchase of purchases) {
    const amt = roundCLP(Math.max(0, purchase.amount));
    const qty = Number.isFinite(purchase.quantity) ? Math.max(0, purchase.quantity) : 0;
    totalUnits += qty;

    if (purchase.category === 'epp') {
      eppSpent += amt;
    } else if (purchase.category === 'herramientas') {
      toolsSpent += amt;
    } else {
      materialsSpent += amt;
    }
  }

  return {
    totalSpent: materialsSpent + eppSpent + toolsSpent,
    materialsSpent,
    eppSpent,
    toolsSpent,
    purchaseCount: purchases.length,
    totalUnits: Number(totalUnits.toFixed(3)),
  };
}

export function buildLogisticsRecentMovements(
  purchases: LogisticsPurchase[],
  limit = 10,
): RecentMovement[] {
  return purchases
    .map((p) => {
      const hasDetailedQty = p.quantity > 0 && p.unitPrice > 0 && (p.quantity !== 1 || p.unit !== 'Unid');
      const detailText = hasDetailedQty
        ? `${formatNumberEsCL(p.quantity)} ${p.unit} × ${formatCLP(p.unitPrice)}`
        : p.vendor ||
          (p.documentRef ? `${p.documentType === 'factura' ? 'Fact.' : 'Bol.'} ${p.documentRef}` : '');

      return {
        id: `log-${p.id}`,
        kind: 'expense' as const,
        title: p.description || 'Compra para stock',
        amount: Math.abs(roundCLP(p.amount)),
        date: p.date || '',
        createdAt: p.createdAt || '',
        badgeLabel: STOCK_CATEGORY_LABELS[p.category],
        detailText,
        receiptPath: p.receiptPath || '',
      };
    })
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, Math.max(0, limit));
}

export interface DocumentLineInput {
  categoria: FieldExpenseCategory;
  nombre: string;
  cantidad: number;
  unidad: string;
  valorUnitario: number;
  descuento: number;
  subtotal?: number;
}

export interface ComputedDocumentLine extends DocumentLineInput {
  tipoDocumento: DocumentType;
  neto: number;
  iva: number;
  total: number;
}

export interface DocumentTotalsResult {
  tipoDocumento: DocumentType;
  subtotalItems: number;
  descuentoGlobalPct: number;
  descuentoGlobalMonto: number;
  neto: number;
  iva: number;
  total: number;
  items: ComputedDocumentLine[];
}

export function recalculateUnitPriceFromSubtotal(
  subtotal: number,
  cantidad: number,
  descuento = 0,
): number {
  const safeSub = Number.isFinite(subtotal) ? Math.max(0, subtotal) : 0;
  const safeQty = Number.isFinite(cantidad) && cantidad > 0 ? cantidad : 0;
  const safeDesc = Math.min(100, Math.max(0, Number.isFinite(descuento) ? descuento : 0));
  const factor = 1 - safeDesc / 100;
  const denom = safeQty * factor;
  if (denom <= 0) return 0;
  return Math.max(0, Number((safeSub / denom).toFixed(2)));
}

export function computeDocumentTotals(
  items: DocumentLineInput[],
  {
    tipoDocumento = 'boleta',
    descuentoGlobal = 0,
  }: { tipoDocumento?: DocumentType; descuentoGlobal?: number } = {},
): DocumentTotalsResult {
  const isFactura = tipoDocumento === 'factura';

  const prepared = items.map((it) => {
    const cantidad = Number.isFinite(it.cantidad) && it.cantidad > 0 ? it.cantidad : 0;
    const rawUnitPrice = Number.isFinite(it.valorUnitario) ? Math.max(0, it.valorUnitario) : 0;
    const valorUnitario = roundCLP(rawUnitPrice);
    const descPct = Math.min(100, Math.max(0, Number((it.descuento || 0).toFixed(2))));
    const hasSubtotal = it.subtotal !== undefined && Number.isFinite(it.subtotal);
    const subtotal =
      cantidad <= 0
        ? 0
        : hasSubtotal
          ? Math.max(0, roundCLP(it.subtotal!))
          : Math.max(0, roundCLP(cantidad * rawUnitPrice * (1 - descPct / 100)));

    return {
      ...it,
      cantidad,
      valorUnitario,
      descuento: descPct,
      subtotal,
    };
  });

  const subtotalItems = roundCLP(prepared.reduce((acc, it) => acc + it.subtotal, 0));
  const descuentoGlobalPct = Math.min(
    100,
    Math.max(0, Number((descuentoGlobal || 0).toFixed(2))),
  );
  const descuentoGlobalMonto =
    subtotalItems > 0
      ? Math.min(subtotalItems, Math.max(0, roundCLP(subtotalItems * (descuentoGlobalPct / 100))))
      : 0;

  let remainingDesc = descuentoGlobalMonto;
  let maxIdx = 0;
  let maxSub = -1;

  const afterGlobal = prepared.map((it, idx) => {
    if (it.subtotal > maxSub) {
      maxSub = it.subtotal;
      maxIdx = idx;
    }
    const share =
      subtotalItems > 0 ? roundCLP((it.subtotal / subtotalItems) * descuentoGlobalMonto) : 0;
    const clampedShare = Math.min(it.subtotal, share);
    remainingDesc = roundCLP(remainingDesc - clampedShare);
    return {
      ...it,
      _globalShare: clampedShare,
    };
  });

  if (afterGlobal.length > 0 && Math.abs(remainingDesc) >= 1) {
    const target = afterGlobal[maxIdx];
    target._globalShare = Math.min(
      target.subtotal,
      Math.max(0, roundCLP(target._globalShare + remainingDesc)),
    );
  }

  const baseTotal = Math.max(0, roundCLP(subtotalItems - descuentoGlobalMonto));
  const combinePct = (linePct: number) =>
    descuentoGlobalPct > 0
      ? Number(((1 - (1 - linePct / 100) * (1 - descuentoGlobalPct / 100)) * 100).toFixed(2))
      : linePct;

  if (!isFactura) {
    const itemsFinal: ComputedDocumentLine[] = afterGlobal.map((it) => {
      const totalLinea = Math.max(0, roundCLP(it.subtotal - it._globalShare));
      const { _globalShare: _, ...rest } = it;
      return {
        ...rest,
        tipoDocumento: 'boleta',
        descuento: combinePct(it.descuento),
        neto: 0,
        iva: 0,
        total: totalLinea,
      };
    });

    return {
      tipoDocumento: 'boleta',
      subtotalItems,
      descuentoGlobalPct,
      descuentoGlobalMonto,
      neto: 0,
      iva: 0,
      total: baseTotal,
      items: itemsFinal,
    };
  }

  const netoTotal = baseTotal;
  const ivaTotal = roundCLP(netoTotal * 0.19);
  const grandTotal = netoTotal + ivaTotal;

  let sumNetoItems = 0;
  let sumIvaItems = 0;
  const itemsFactura: ComputedDocumentLine[] = afterGlobal.map((it) => {
    const netoLinea = Math.max(0, roundCLP(it.subtotal - it._globalShare));
    const ivaLinea = roundCLP(netoLinea * 0.19);
    sumNetoItems += netoLinea;
    sumIvaItems += ivaLinea;
    const { _globalShare: _, ...rest } = it;
    return {
      ...rest,
      tipoDocumento: 'factura',
      descuento: combinePct(it.descuento),
      neto: netoLinea,
      iva: ivaLinea,
      total: netoLinea + ivaLinea,
    };
  });

  if (itemsFactura.length > 0) {
    const diffNeto = netoTotal - sumNetoItems;
    if (diffNeto !== 0) {
      itemsFactura[maxIdx].neto = Math.max(0, itemsFactura[maxIdx].neto + diffNeto);
    }
    const diffIva = ivaTotal - sumIvaItems;
    if (diffIva !== 0) {
      itemsFactura[maxIdx].iva = Math.max(0, itemsFactura[maxIdx].iva + diffIva);
    }
    itemsFactura[maxIdx].total = itemsFactura[maxIdx].neto + itemsFactura[maxIdx].iva;
  }

  return {
    tipoDocumento: 'factura',
    subtotalItems,
    descuentoGlobalPct,
    descuentoGlobalMonto,
    neto: netoTotal,
    iva: ivaTotal,
    total: grandTotal,
    items: itemsFactura,
  };
}

export interface ProjectFieldSummary {
  totalAdvances: number;
  totalSpent: number;
  materialsSpent: number;
  machinerySpent: number;
  balance: number;
  usagePercent: number;
  materialsEstimated: number | null;
  machineryEstimated: number | null;
  materialsUsagePercent: number | null;
  machineryUsagePercent: number | null;
}

export function calculateProjectFieldSummary(
  project: FieldProject | null | undefined,
  expenses: FieldExpense[],
  advances: FieldAdvance[],
): ProjectFieldSummary {
  const totalAdvances = advances.reduce(
    (acc, a) => acc + roundCLP(Math.max(0, a.amount)),
    0,
  );
  let materialsSpent = 0;
  let machinerySpent = 0;

  for (const exp of expenses) {
    const amt = roundCLP(Math.max(0, exp.amount));
    if (exp.category === 'maquinarias_herramientas') {
      machinerySpent += amt;
    } else {
      materialsSpent += amt;
    }
  }

  const totalSpent = materialsSpent + machinerySpent;
  const balance = totalAdvances - totalSpent;
  const usagePercent =
    totalAdvances > 0
      ? Math.round((totalSpent / totalAdvances) * 100)
      : totalSpent > 0
        ? 100
        : 0;

  const rawMaterialsEstimated = project?.estMateriales ?? null;
  const rawMachineryEstimated = project?.estMaquinarias ?? null;

  const materialsEstimated =
    rawMaterialsEstimated !== null && rawMaterialsEstimated > 0
      ? rawMaterialsEstimated
      : null;
  const machineryEstimated =
    rawMachineryEstimated !== null && rawMachineryEstimated > 0
      ? rawMachineryEstimated
      : null;

  const materialsUsagePercent =
    materialsEstimated !== null
      ? Math.round((materialsSpent / materialsEstimated) * 100)
      : null;

  const machineryUsagePercent =
    machineryEstimated !== null
      ? Math.round((machinerySpent / machineryEstimated) * 100)
      : null;

  return {
    totalAdvances,
    totalSpent,
    materialsSpent,
    machinerySpent,
    balance,
    usagePercent,
    materialsEstimated,
    machineryEstimated,
    materialsUsagePercent,
    machineryUsagePercent,
  };
}

export interface RecentMovement {
  id: string;
  kind: 'advance' | 'expense';
  title: string;
  amount: number;
  date: string;
  createdAt: string;
  badgeLabel: string;
  detailText: string;
  receiptPath: string;
}

export function formatAdvanceMethod(method: FieldAdvance['method']): string {
  if (method === 'transferencia') return 'Transferencia';
  if (method === 'tarjeta') return 'Tarjeta';
  return 'Efectivo';
}

export function buildRecentMovements(
  expenses: FieldExpense[],
  advances: FieldAdvance[],
  limit = 10,
): RecentMovement[] {
  const advanceItems: RecentMovement[] = advances.map((adv) => {
    const methodLabel = formatAdvanceMethod(adv.method);
    return {
      id: `adv-${adv.id}`,
      kind: 'advance',
      title: adv.description?.trim() || (adv.method === 'transferencia' ? 'Transferencia' : 'Abono'),
      amount: Math.abs(roundCLP(adv.amount)),
      date: adv.date || '',
      createdAt: adv.createdAt || '',
      badgeLabel: adv.source === 'finanzas' ? `Finanzas · ${methodLabel}` : methodLabel,
      detailText: [adv.bank, adv.senderName, adv.operationNumber].filter(Boolean).join(' · '),
      receiptPath: adv.receiptPath || '',
    };
  });

  const expenseItems: RecentMovement[] = expenses.map((exp) => {
    const hasDetailedQty =
      exp.quantity > 0 && exp.unitPrice > 0 && (exp.quantity !== 1 || exp.unit !== 'Unid');
    const detailText = hasDetailedQty
      ? `${formatNumberEsCL(exp.quantity)} ${exp.unit} × ${formatCLP(exp.unitPrice)}`
      : exp.vendor ||
        (exp.documentRef
          ? `${exp.documentType === 'factura' ? 'Fact.' : 'Bol.'} ${exp.documentRef}`
          : '');

    return {
      id: `exp-${exp.id}`,
      kind: 'expense',
      title: exp.description || 'Gasto registrado',
      amount: Math.abs(roundCLP(exp.amount)),
      date: exp.date || '',
      createdAt: exp.createdAt || '',
      badgeLabel: exp.category === 'maquinarias_herramientas' ? 'Maq. y herram.' : 'Materiales',
      detailText,
      receiptPath: exp.receiptPath || '',
    };
  });

  return [...advanceItems, ...expenseItems]
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, Math.max(0, limit));
}
