import { calculateLogisticsSummary, calculateProjectFieldSummary, STOCK_CATEGORY_LABELS } from './receiptCalculator';
import type { FieldAdvance, FieldExpense, FieldProject, LogisticsPurchase } from './types';

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[;"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildProjectCsv(
  project: FieldProject,
  expenses: FieldExpense[],
  advances: FieldAdvance[],
): string {
  const summary = calculateProjectFieldSummary(project, expenses, advances);
  const rows: unknown[][] = [
    ['Proyecto', `${project.projectNumber} - ${project.title}`],
    ['Dirección', project.address || '—'],
    ['Total Abonos CLP', summary.totalAdvances],
    ['Total Gastado CLP', summary.totalSpent],
    ['Gastado Materiales CLP', summary.materialsSpent],
    ['Gastado Maquinarias y Herramientas CLP', summary.machinerySpent],
    ['Saldo por Rendir CLP', summary.balance],
    [],
    ['DETALLE DE GASTOS'],
    [
      'Fecha',
      'Categoría',
      'Documento',
      'N° Doc',
      'Descripción',
      'Cantidad',
      'Unidad',
      'Valor Unit.',
      'Descuento %',
      'Neto',
      'IVA',
      'Total CLP',
      'Comercio / Proveedor',
    ],
  ];

  const sortedExpenses = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  for (const g of sortedExpenses) {
    const isFactura = g.documentType === 'factura';
    rows.push([
      g.date,
      g.category === 'maquinarias_herramientas'
        ? 'Maquinarias y herramientas'
        : 'Materiales',
      isFactura ? 'Factura' : 'Boleta',
      g.documentRef || '',
      g.description,
      g.quantity,
      g.unit,
      g.unitPrice,
      g.discountPercent > 0 ? `${g.discountPercent}%` : '0%',
      isFactura ? g.netAmount : '',
      isFactura ? g.taxAmount : '',
      g.amount,
      g.vendor || '',
    ]);
  }

  rows.push([]);
  rows.push(['DETALLE DE ABONOS']);
  rows.push(['Fecha', 'Descripción', 'Método', 'Banco', 'N° Operación', 'Monto CLP']);
  const sortedAdvances = [...advances].sort((a, b) => b.date.localeCompare(a.date));
  for (const a of sortedAdvances) {
    rows.push([
      a.date,
      a.description,
      a.method === 'transferencia' ? 'Transferencia' : 'Efectivo',
      a.bank || '',
      a.operationNumber || '',
      a.amount,
    ]);
  }

  const csvBody = rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  return '\uFEFF' + csvBody;
}

export function buildLogisticsCsv(purchases: LogisticsPurchase[]): string {
  const summary = calculateLogisticsSummary(purchases);
  const rows: unknown[][] = [
    ['Destino', 'Logística (Stock de bodega)'],
    ['Total Compras CLP', summary.totalSpent],
    ['Materiales CLP', summary.materialsSpent],
    ['EPP CLP', summary.eppSpent],
    ['Herramientas CLP', summary.toolsSpent],
    ['Cantidad de Compras', summary.purchaseCount],
    ['Total Unidades Ingresadas', summary.totalUnits],
    [],
    ['DETALLE DE COMPRAS PARA STOCK'],
    [
      'Fecha',
      'Categoría',
      'Documento',
      'N° Doc',
      'Descripción',
      'Cantidad',
      'Unidad',
      'Valor Unit.',
      'Descuento %',
      'Neto',
      'IVA',
      'Total CLP',
      'Comercio / Proveedor',
    ],
  ];

  const sorted = [...purchases].sort((a, b) => b.date.localeCompare(a.date));
  for (const p of sorted) {
    const isFactura = p.documentType === 'factura';
    rows.push([
      p.date,
      STOCK_CATEGORY_LABELS[p.category],
      isFactura ? 'Factura' : 'Boleta',
      p.documentRef || '',
      p.description,
      p.quantity,
      p.unit,
      p.unitPrice,
      p.discountPercent > 0 ? `${p.discountPercent}%` : '0%',
      isFactura ? p.netAmount : '',
      isFactura ? p.taxAmount : '',
      p.amount,
      p.vendor || '',
    ]);
  }

  const csvBody = rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  return '\uFEFF' + csvBody;
}
