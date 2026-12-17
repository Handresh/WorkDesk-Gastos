import { describe, expect, it } from 'vitest';
import { formatCLP, parseLocalizedNumber } from '../currency';
import { buildProjectCsv } from '../csvExporter';
import { calculateProjectFieldSummary, computeDocumentTotals } from '../receiptCalculator';
import type { FieldAdvance, FieldExpense, FieldProject } from '../types';

describe('WorkDesk Gastos — Dominio y Cálculos CLP', () => {
  it('interpreta montos chilenos con punto de miles y coma decimal', () => {
    expect(parseLocalizedNumber('$15.990', { isMoney: true })).toBe(15990);
    expect(parseLocalizedNumber('1.200.000', { isMoney: true })).toBe(1200000);
    expect(parseLocalizedNumber('1,5', { isMoney: false })).toBe(1.5);
    expect(formatCLP(234500)).toBe('$234.500');
  });

  it('calcula facturas con descuento global e IVA 19% cuadrando al peso', () => {
    const res = computeDocumentTotals(
      [
        {
          categoria: 'materiales',
          nombre: 'Cable EVA 2.5mm',
          cantidad: 2,
          unidad: 'ml',
          valorUnitario: 10000,
          descuento: 0,
        },
        {
          categoria: 'maquinarias_herramientas',
          nombre: 'Arriendo rotomartillo',
          cantidad: 1,
          unidad: 'día',
          valorUnitario: 30000,
          descuento: 0,
        },
      ],
      { tipoDocumento: 'factura', descuentoGlobal: 10 },
    );

    expect(res.subtotalItems).toBe(50000);
    expect(res.descuentoGlobalMonto).toBe(5000);
    expect(res.neto).toBe(45000);
    expect(res.iva).toBe(8550);
    expect(res.total).toBe(53550);
    const sumItems = res.items.reduce((acc, i) => acc + i.total, 0);
    expect(sumItems).toBe(res.total);
  });

  it('calcula resumen de rendición, categorías y exporta CSV', () => {
    const project: FieldProject = {
      id: 'p1',
      projectNumber: 'PROY-2026-001',
      title: 'Tablero',
      address: 'Santiago',
      status: 'en_curso',
      estMateriales: 500000,
      estMaquinarias: 100000,
    };

    const expenses: FieldExpense[] = [
      {
        id: 'e1',
        projectId: 'p1',
        category: 'materiales',
        description: 'Tablero',
        amount: 200000,
        date: '2026-02-01',
        documentRef: 'FAC-1',
        documentType: 'factura',
        vendor: 'Dartel',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 168067,
        discountPercent: 0,
        netAmount: 168067,
        taxAmount: 31933,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '',
      },
      {
        id: 'e2',
        projectId: 'p1',
        category: 'maquinarias_herramientas',
        description: 'Arriendo',
        amount: 50000,
        date: '2026-02-02',
        documentRef: 'BOL-2',
        documentType: 'boleta',
        vendor: 'Sur',
        quantity: 1,
        unit: 'día',
        unitPrice: 50000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '',
      },
    ];

    const advances: FieldAdvance[] = [
      {
        id: 'a1',
        projectId: 'p1',
        amount: 300000,
        date: '2026-02-01',
        description: 'Anticipo',
        method: 'transferencia',
        bank: 'BancoEstado',
        senderName: 'Admin',
        operationNumber: 'OP-1',
        receiptPath: '',
        createdBy: 'u1',
        createdAt: '',
      },
    ];

    const summary = calculateProjectFieldSummary(project, expenses, advances);
    expect(summary.totalAdvances).toBe(300000);
    expect(summary.materialsSpent).toBe(200000);
    expect(summary.machinerySpent).toBe(50000);
    expect(summary.totalSpent).toBe(250000);
    expect(summary.balance).toBe(50000);
    expect(summary.materialsUsagePercent).toBe(40);
    expect(summary.machineryUsagePercent).toBe(50);

    const csv = buildProjectCsv(project, expenses, advances);
    expect(csv).toContain('PROY-2026-001');
    expect(csv).toContain('Maquinarias y herramientas');
  });
});
