import { calculateProjectFieldSummary } from './receiptCalculator';
import type { FieldAdvance, FieldExpense, FieldProject } from './types';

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
