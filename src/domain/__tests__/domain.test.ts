import { describe, expect, it } from 'vitest';
import {
  clearLegacyLocalGeminiApiKey,
  DEFAULT_AI_MODEL,
  DIRECT_MODELS,
} from '../../infrastructure/ai/geminiScanner';
import {
  doesGastosTableChangeRequireAuthCheck,
  tablesToGastosScopes,
} from '../realtimeScopes';
import {
  formatCLP,
  formatDateNumericCL,
  formatLocalDateISO,
  getTodayISO,
  parseLocalizedNumber,
} from '../currency';
import {
  formatActiveSessionConflictMessage,
  isRemoteSessionExpired,
  isSessionConflictMessage,
  isSessionInactiveExpired,
  parseDeviceLabel,
  SESSION_EXPIRED_MESSAGE,
  SESSION_INACTIVITY_TIMEOUT_MS,
  SESSION_REVOKED_MESSAGE,
} from '../sessionHelpers';
import { buildLogisticsCsv, buildProjectCsv } from '../csvExporter';
import {
  buildLogisticsRecentMovements,
  buildRecentMovements,
  calculateLogisticsSummary,
  calculateProjectFieldSummary,
  computeDocumentTotals,
  inferStockCategoryFromScannedItem,
  recalculateUnitPriceFromSubtotal,
} from '../receiptCalculator';
import type { FieldAdvance, FieldExpense, FieldProject, LogisticsPurchase } from '../types';

describe('WorkDesk Gastos — Dominio y Cálculos CLP', () => {
  it('interpreta montos chilenos con punto de miles y coma decimal', () => {
    expect(parseLocalizedNumber('$15.990', { isMoney: true })).toBe(15990);
    expect(parseLocalizedNumber('1.200.000', { isMoney: true })).toBe(1200000);
    expect(parseLocalizedNumber('1,5', { isMoney: false })).toBe(1.5);
    expect(formatCLP(234500)).toBe('$234.500');
  });

  it('preserva decimales en cantidades y sanea guiones intermedios (F-04)', () => {
    expect(parseLocalizedNumber('1.500', { isMoney: false })).toBe(1.5);
    expect(parseLocalizedNumber('0.250', { isMoney: false })).toBe(0.25);
    expect(parseLocalizedNumber('12.345', { isMoney: false })).toBe(12.345);
    expect(parseLocalizedNumber('1,500', { isMoney: false })).toBe(1.5);
    expect(parseLocalizedNumber('1.250,50', { isMoney: false })).toBe(1250.5);
    expect(parseLocalizedNumber('1.200.000', { isMoney: false })).toBe(1200000);
    expect(parseLocalizedNumber('.5', { isMoney: false })).toBe(0.5);

    expect(parseLocalizedNumber('$15.990', { isMoney: true })).toBe(15990);
    expect(parseLocalizedNumber('2.727', { isMoney: true })).toBe(2727);
    expect(parseLocalizedNumber('1.200.000', { isMoney: true })).toBe(1200000);
    expect(parseLocalizedNumber('1250.50', { isMoney: true })).toBe(1250.5);

    expect(parseLocalizedNumber('Unid - 15.000', { isMoney: true })).toBe(15000);
    expect(parseLocalizedNumber('15.000 - CLP', { isMoney: true })).toBe(15000);
    expect(parseLocalizedNumber('-$15.990', { isMoney: true })).toBe(-15990);
    expect(parseLocalizedNumber('- $15.990', { isMoney: true })).toBe(-15990);
    expect(parseLocalizedNumber('-1.500', { isMoney: false })).toBe(-1.5);
    expect(Number.isNaN(parseLocalizedNumber('sin numero', { isMoney: true }))).toBe(true);
  });

  it('distingue miles chilenos de decimales con 3 dígitos en montos (R-05)', () => {
    expect(parseLocalizedNumber('15.000', { isMoney: true })).toBe(15000);
    expect(parseLocalizedNumber('15.000,50', { isMoney: true })).toBe(15000.5);
    expect(parseLocalizedNumber('15,5', { isMoney: true })).toBe(15.5);
    expect(parseLocalizedNumber('0.500', { isMoney: true })).toBe(0.5);
    expect(parseLocalizedNumber('0,500', { isMoney: true })).toBe(0.5);
    expect(parseLocalizedNumber('1250.500', { isMoney: true })).toBe(1250.5);
    expect(parseLocalizedNumber('1250.50', { isMoney: true })).toBe(1250.5);
    expect(parseLocalizedNumber('2.727', { isMoney: true })).toBe(2727);
    expect(parseLocalizedNumber('1.200.000', { isMoney: true })).toBe(1200000);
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

  it('no infla cantidad 0, preserva decimales en neto unitario y sincroniza subtotal (F-08)', () => {
    const zeroQty = computeDocumentTotals([
      {
        categoria: 'materiales',
        nombre: 'Tornillo gratis',
        cantidad: 0,
        unidad: 'Unid',
        valorUnitario: 500,
        descuento: 0,
      },
    ]);
    expect(zeroQty.items[0].cantidad).toBe(0);
    expect(zeroQty.items[0].total).toBe(0);
    expect(zeroQty.total).toBe(0);

    const decimalFactura = computeDocumentTotals(
      [
        {
          categoria: 'materiales',
          nombre: 'Cable fino',
          cantidad: 10,
          unidad: 'ml',
          valorUnitario: 125.5,
          descuento: 0,
        },
      ],
      { tipoDocumento: 'factura' },
    );
    expect(decimalFactura.neto).toBe(1255);
    expect(decimalFactura.items[0].neto).toBe(1255);
    expect(decimalFactura.items[0].valorUnitario).toBe(126); // redondeado para bigint en DB

    expect(recalculateUnitPriceFromSubtotal(5000, 4, 0)).toBe(1250);
    expect(recalculateUnitPriceFromSubtotal(4500, 4, 10)).toBe(1250);
    expect(recalculateUnitPriceFromSubtotal(1000, 0, 0)).toBe(0);
    expect(recalculateUnitPriceFromSubtotal(1000, 2, 100)).toBe(0);
  });

  it('usa fecha local en formatLocalDateISO y getTodayISO sin desfase UTC (F-09)', () => {
    const lateLocalNight = new Date(2026, 11, 31, 23, 45, 0);
    expect(formatLocalDateISO(lateLocalNight)).toBe('2026-12-31');
    expect(getTodayISO(0, lateLocalNight)).toBe('2026-12-31');
    expect(getTodayISO(1, lateLocalNight)).toBe('2027-01-01');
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

  it('formatea fechas numéricas y construye últimos movimientos ordenados', () => {
    expect(formatDateNumericCL('2026-12-17')).toBe('17/12/2026');
    expect(formatDateNumericCL('')).toBe('—');

    const expenses: FieldExpense[] = [
      {
        id: 'e1',
        projectId: 'p1',
        category: 'materiales',
        description: 'Saco cemento',
        amount: 11000,
        date: '2026-12-16',
        documentRef: '123',
        documentType: 'boleta',
        vendor: 'Sodimac',
        quantity: 2,
        unit: 'saco',
        unitPrice: 5500,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: 'p1/foto.jpg',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-16T10:00:00Z',
      },
      {
        id: 'e2',
        projectId: 'p1',
        category: 'maquinarias_herramientas',
        description: 'Arriendo taladro',
        amount: 15000,
        date: '2026-12-17',
        documentRef: '',
        documentType: 'boleta',
        vendor: 'MaqSur',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 15000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-17T09:00:00Z',
      },
    ];

    const advances: FieldAdvance[] = [
      {
        id: 'a1',
        projectId: 'p1',
        amount: 30000,
        date: '2026-12-17',
        description: 'Abono terreno',
        method: 'efectivo',
        bank: '',
        senderName: 'Admin',
        operationNumber: '',
        receiptPath: '',
        createdBy: 'u1',
        createdAt: '2026-12-17T12:00:00Z',
      },
    ];

    const movements = buildRecentMovements(expenses, advances, 2);
    expect(movements).toHaveLength(2);
    expect(movements[0]).toMatchObject({
      kind: 'advance',
      title: 'Abono terreno',
      badgeLabel: 'Efectivo',
      amount: 30000,
    });
    expect(movements[1]).toMatchObject({
      kind: 'expense',
      title: 'Arriendo taladro',
      badgeLabel: 'Maq. y herram.',
      detailText: 'MaqSur',
    });

    const allMovements = buildRecentMovements(expenses, advances, 10);
    expect(allMovements[2].detailText).toBe('2 saco × $5.500');
    expect(allMovements[2].receiptPath).toBe('p1/foto.jpg');
  });

  it('clasifica ítems de Logística, calcula resumen, movimientos y CSV sin abonos', () => {
    expect(inferStockCategoryFromScannedItem('materiales', 'Casco de seguridad dieléctrico')).toBe('epp');
    expect(inferStockCategoryFromScannedItem('materiales', 'Guantes cabritilla')).toBe('epp');
    expect(inferStockCategoryFromScannedItem('maquinarias_herramientas', 'Taladro percutor 18V')).toBe('herramientas');
    expect(inferStockCategoryFromScannedItem('materiales', 'Cable EVA 2.5mm')).toBe('materiales');

    const purchases: LogisticsPurchase[] = [
      {
        id: 'lp1',
        stockItemId: 's1',
        stockMovementId: 'm1',
        category: 'materiales',
        description: 'Cable EVA 2.5mm',
        amount: 100000,
        date: '2026-12-20',
        documentRef: 'FAC-100',
        documentType: 'factura',
        vendor: 'Dartel',
        quantity: 2,
        unit: 'rollo',
        unitPrice: 42017,
        discountPercent: 0,
        netAmount: 84034,
        taxAmount: 15966,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-20T10:00:00Z',
      },
      {
        id: 'lp2',
        stockItemId: 's2',
        stockMovementId: 'm2',
        category: 'epp',
        description: 'Guantes cabritilla',
        amount: 25000,
        date: '2026-12-21',
        documentRef: 'BOL-50',
        documentType: 'boleta',
        vendor: 'Sodimac',
        quantity: 5,
        unit: 'par',
        unitPrice: 5000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: 'u1/rec.jpg',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-21T09:00:00Z',
      },
      {
        id: 'lp3',
        stockItemId: 's3',
        stockMovementId: 'm3',
        category: 'herramientas',
        description: 'Alicate universal',
        amount: 15000,
        date: '2026-12-21',
        documentRef: '',
        documentType: 'boleta',
        vendor: 'Ferretería Sur',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 15000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-21T11:00:00Z',
      },
    ];

    const summary = calculateLogisticsSummary(purchases);
    expect(summary).toEqual({
      totalSpent: 140000,
      materialsSpent: 100000,
      eppSpent: 25000,
      toolsSpent: 15000,
      purchaseCount: 3,
      totalUnits: 8,
    });

    const movs = buildLogisticsRecentMovements(purchases, 3);
    expect(movs[0]).toMatchObject({ title: 'Alicate universal', badgeLabel: 'Herramientas' });
    expect(movs[1]).toMatchObject({
      title: 'Guantes cabritilla',
      badgeLabel: 'EPP',
      detailText: '5 par × $5.000',
      receiptPath: 'u1/rec.jpg',
    });

    const csv = buildLogisticsCsv(purchases);
    expect(csv).toContain('Logística (Stock de bodega)');
    expect(csv).toContain('EPP');
    expect(csv).toContain('Herramientas');
    expect(csv).not.toContain('DETALLE DE ABONOS');
  });

  it('muestra abonos desde Finanzas con método Tarjeta y calcula saldo restante', () => {
    const project: FieldProject = {
      id: 'p-fin',
      projectNumber: 'PROY-2026-010',
      title: 'Ampliación eléctrica',
      address: 'Santiago',
      status: 'en_curso',
      estMateriales: 400000,
      estMaquinarias: 100000,
    };

    const advances: FieldAdvance[] = [
      {
        id: 'fin-1',
        projectId: 'p-fin',
        amount: 200000,
        date: '2026-12-20',
        description: 'Abono inicial',
        method: 'tarjeta',
        bank: '',
        senderName: 'Cliente SpA',
        operationNumber: 'OP-45',
        receiptPath: '',
        source: 'finanzas',
        createdBy: 'u-admin',
        createdAt: '2026-12-20T10:00:00Z',
      },
    ];

    const expenses: FieldExpense[] = [
      {
        id: 'exp-1',
        projectId: 'p-fin',
        category: 'materiales',
        description: 'Tablero y térmicos',
        amount: 250000,
        date: '2026-12-21',
        documentRef: 'FAC-10',
        documentType: 'factura',
        vendor: 'Dartel',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 210084,
        discountPercent: 0,
        netAmount: 210084,
        taxAmount: 39916,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u-emp',
        createdAt: '2026-12-21T10:00:00Z',
      },
    ];

    const negativeSummary = calculateProjectFieldSummary(project, expenses, advances);
    expect(negativeSummary.totalAdvances).toBe(200000);
    expect(negativeSummary.totalSpent).toBe(250000);
    expect(negativeSummary.balance).toBe(-50000);

    const positiveSummary = calculateProjectFieldSummary(project, [], advances);
    expect(positiveSummary.balance).toBe(200000);

    const movements = buildRecentMovements(expenses, advances, 5);
    expect(movements[1]).toMatchObject({
      kind: 'advance',
      badgeLabel: 'Finanzas · Tarjeta',
      detailText: 'Cliente SpA · OP-45',
    });

    const csv = buildProjectCsv(project, expenses, advances);
    expect(csv).toContain(';Tarjeta;');
  });

  it('formatea etiquetas de dispositivo y mensajes de conflicto de sesión única', () => {
    expect(
      parseDeviceLabel(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome en Android');
    expect(
      parseDeviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari en iPhone');
    expect(parseDeviceLabel('')).toBe('Navegador web');

    const withDevice = formatActiveSessionConflictMessage('Chrome en Android');
    expect(withDevice).toContain('WorkDesk Gastos');
    expect(withDevice).toContain('Chrome en Android');
    expect(isSessionConflictMessage(withDevice)).toBe(true);
    expect(isSessionConflictMessage(SESSION_REVOKED_MESSAGE)).toBe(true);
    expect(isSessionConflictMessage('Invalid login credentials')).toBe(false);
  });

  it('usa gemini-2.5-flash-lite como modelo de IA por defecto sin modelos inexistentes (R-04)', () => {
    expect(DEFAULT_AI_MODEL).toBe('gemini-2.5-flash-lite');
    expect(DIRECT_MODELS[0]).toBe('gemini-2.5-flash-lite');
    expect(DIRECT_MODELS.length).toBeGreaterThan(1);
    expect(DIRECT_MODELS).not.toContain('gemini-helium');
    expect(DIRECT_MODELS).not.toContain('gemini-3.5-flash-lite');
    expect(DIRECT_MODELS).not.toContain('gemini-3.5-flash');
  });

  it('limpia la clave Gemini heredada de localStorage sin fallar en Node (S-06)', () => {
    expect(() => clearLegacyLocalGeminiApiKey()).not.toThrow();

    const store = new Map<string, string>([['workdesk_gastos_gemini_key_v1', 'AIza-old']]);
    const original = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        removeItem: (key: string) => store.delete(key),
      },
    });
    try {
      clearLegacyLocalGeminiApiKey();
      expect(store.has('workdesk_gastos_gemini_key_v1')).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: original,
      });
    }
  });

  it('mapea tablas a scopes de sincronización parcial y detecta cambios de sesión', () => {
    expect(
      tablesToGastosScopes(['project_expenses', 'finance_transactions', 'project_advances']),
    ).toEqual(['expenses', 'advances']);
    expect(tablesToGastosScopes(['stock_items', 'logistics_purchases'])).toEqual(['logistics']);
    expect(doesGastosTableChangeRequireAuthCheck(['project_expenses'])).toBe(false);
    expect(doesGastosTableChangeRequireAuthCheck(['user_active_sessions'])).toBe(true);
    expect(doesGastosTableChangeRequireAuthCheck(['profiles'])).toBe(true);
  });

  it('neutraliza CSV Formula Injection conservando números negativos en reportes (S-07)', () => {
    const project: FieldProject = {
      id: 'p-csv',
      projectNumber: 'PROY-2026-010',
      title: '=1+1',
      address: '+Av. Principal',
      status: 'en_progreso',
      estMateriales: null,
      estMaquinarias: null,
    };
    const expenses: FieldExpense[] = [
      {
        id: 'e-csv',
        projectId: project.id,
        category: 'materiales',
        description: '- Tuerca M8',
        amount: 12000,
        date: '2026-01-10',
        documentRef: '@SUM(A1:A2)',
        documentType: 'boleta',
        vendor: '=HACKER',
        quantity: 2,
        unit: 'Unid',
        unitPrice: 6000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u-1',
        createdAt: '2026-01-10T00:00:00Z',
      },
    ];
    const projCsv = buildProjectCsv(project, expenses, []);
    expect(projCsv).toContain(`'- Tuerca M8`);
    expect(projCsv).toContain(`'@SUM(A1:A2)`);
    expect(projCsv).toContain(`'=HACKER`);
    expect(projCsv).toContain(';-12000');

    const purchases: LogisticsPurchase[] = [
      {
        id: 'lp-csv',
        stockItemId: null,
        stockMovementId: null,
        category: 'materiales',
        description: '=CMD|calc',
        amount: 5000,
        date: '2026-01-10',
        documentRef: '+123',
        documentType: 'boleta',
        vendor: '@Evil',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 5000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u-1',
        createdAt: '2026-01-10T00:00:00Z',
      },
    ];
    const logCsv = buildLogisticsCsv(purchases);
    expect(logCsv).toContain(`'=CMD|calc`);
    expect(logCsv).toContain(`'+123`);
    expect(logCsv).toContain(`'@Evil`);
  });

  it('expira automáticamente sesiones tras 10 horas de inactividad (M-09)', () => {
    expect(SESSION_INACTIVITY_TIMEOUT_MS).toBe(10 * 60 * 60 * 1000);
    const now = Date.parse('2026-12-26T18:00:00Z');
    const nineHours59 = now - (10 * 60 * 60 * 1000 - 60_000);
    const tenHours = now - 10 * 60 * 60 * 1000;

    expect(isSessionInactiveExpired(nineHours59, now)).toBe(false);
    expect(isSessionInactiveExpired(tenHours, now)).toBe(true);
    expect(isSessionInactiveExpired(null, now)).toBe(false);

    expect(isRemoteSessionExpired(new Date(nineHours59).toISOString(), now)).toBe(false);
    expect(isRemoteSessionExpired(new Date(tenHours).toISOString(), now)).toBe(true);
    expect(isRemoteSessionExpired('', now)).toBe(false);

    expect(isSessionConflictMessage(SESSION_EXPIRED_MESSAGE)).toBe(true);
  });

  it('mapea project_assignments a projects, expenses y advances sin duplicados (M-10)', () => {
    expect(tablesToGastosScopes(['project_assignments'])).toEqual([
      'projects',
      'expenses',
      'advances',
    ]);
    expect(tablesToGastosScopes(['projects', 'project_assignments'])).toEqual([
      'projects',
      'expenses',
      'advances',
    ]);
  });

  it('trata estimados en 0 como sin estimado definido evitando falsas alertas de 100% (M-10)', () => {
    const projectNoEst: FieldProject = {
      id: 'p-zero-est',
      projectNumber: 'PROY-2026-099',
      title: 'Proyecto directo sin estimados',
      status: 'en_curso',
      address: '',
      estMateriales: 0,
      estMaquinarias: 0,
    };
    const expenses: FieldExpense[] = [
      {
        id: 'e-mat',
        projectId: 'p-zero-est',
        category: 'materiales',
        description: 'Tornillos',
        amount: 12000,
        date: '2026-12-26',
        documentRef: '1',
        documentType: 'boleta',
        vendor: 'Ferretería',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 12000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-26T10:00:00Z',
      },
      {
        id: 'e-maq',
        projectId: 'p-zero-est',
        category: 'maquinarias_herramientas',
        description: 'Arriendo sierra',
        amount: 25000,
        date: '2026-12-26',
        documentRef: '2',
        documentType: 'boleta',
        vendor: 'Arriendos',
        quantity: 1,
        unit: 'Unid',
        unitPrice: 25000,
        discountPercent: 0,
        netAmount: 0,
        taxAmount: 0,
        receiptPath: '',
        sourceApp: 'workdesk_gastos',
        createdBy: 'u1',
        createdAt: '2026-12-26T11:00:00Z',
      },
    ];

    const summary = calculateProjectFieldSummary(projectNoEst, expenses, []);
    expect(summary.materialsSpent).toBe(12000);
    expect(summary.machinerySpent).toBe(25000);
    expect(summary.materialsEstimated).toBeNull();
    expect(summary.machineryEstimated).toBeNull();
    expect(summary.materialsUsagePercent).toBeNull();
    expect(summary.machineryUsagePercent).toBeNull();
  });
});
