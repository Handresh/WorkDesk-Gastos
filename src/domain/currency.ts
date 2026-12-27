export const COMMON_UNITS = [
  'Unid',
  'ml',
  'm²',
  'm³',
  'Kg',
  'Lt',
  'GL',
  'hr',
  'día',
  'saco',
  'caja',
  'paquete',
  'rollo',
  'plancha',
] as const;

export function roundCLP(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

export function formatCLP(value: number): string {
  const safe = roundCLP(value);
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString('es-CL')}`;
}

export function formatDateCL(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.length === 10 ? `${dateStr}T12:00:00` : dateStr;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateNumericCL(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.length === 10 ? `${dateStr}T12:00:00` : dateStr;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const d = String(parsed.getDate()).padStart(2, '0');
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const y = parsed.getFullYear();
  return `${d}/${m}/${y}`;
}

export function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO(offsetDays = 0, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  if (offsetDays !== 0) {
    d.setDate(d.getDate() + offsetDays);
  }
  return formatLocalDateISO(d);
}

export function parseLocalizedNumber(
  raw: unknown,
  { isMoney = false }: { isMoney?: boolean } = {},
): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (raw === null || raw === undefined) return NaN;

  const str = String(raw).trim();
  if (!str) return NaN;

  // Solo aceptar signo negativo cuando está al inicio (con o sin símbolo $)
  const isNegative = /^\s*(?:-\s*\$?|\$\s*-)\s*(?:\d|[.,]\d)/.test(str);
  const tokenMatch = str.match(/(?:\d[\d.,]*|[.,]\d+)/);
  if (!tokenMatch) return NaN;

  let cleaned = tokenMatch[0].replace(/[.,]+$/, '');
  if (!cleaned || !/\d/.test(cleaned)) return NaN;

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (isMoney && /^[1-9]\d{0,2}(,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else if (commaCount > 1) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (hasDot) {
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1 || (isMoney && /^[1-9]\d{0,2}\.\d{3}$/.test(cleaned))) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return NaN;
  return isNegative && num !== 0 ? -num : num;
}

export function formatNumberEsCL(val: number, maxDecimals = 2, minDecimals = 0): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('es-CL', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
}
