/**
 * Formatting, rounding, and date utilities preserving legacy SparkSoft accounting math.
 */

export function toNum(val: string | number | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function round2(val: number): number {
  const r = Math.round((val + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r;
}

export function round4(val: number): number {
  const r = Math.round((val + Number.EPSILON) * 10000) / 10000;
  return r === 0 ? 0 : r;
}

/**
 * Legacy SparkSoft round-off calculation: rounds grand total to nearest rupee (0.50 up)
 * and returns `{ roundedTotal, rndo }` where `rndo = roundedTotal - rawTotal`.
 */
export function computeRoundOff(rawTotal: number, enabled = true): {
  roundedTotal: number;
  rndo: number;
} {
  if (!enabled) {
    const r = round2(rawTotal);
    return { roundedTotal: r, rndo: 0 };
  }
  const roundedTotal = Math.round(rawTotal);
  const rndo = round2(roundedTotal - rawTotal);
  return { roundedTotal, rndo };
}

export function fmtMoney(val: string | number | null | undefined, decimals = 2): string {
  const n = toNum(val);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtPlain(val: string | number | null | undefined, decimals = 2): string {
  return toNum(val).toFixed(decimals);
}

/**
 * Format ISO `YYYY-MM-DD` (or Date) to SparkSoft display `DD-MM-YYYY`.
 */
export function fmtDateIN(input: string | Date | null | undefined): string {
  if (!input) return '';
  const iso = typeof input === 'string' ? input.slice(0, 10) : input.toISOString().slice(0, 10);
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function fmtDateSlashIN(input: string | Date | null | undefined): string {
  if (!input) return '';
  const iso = typeof input === 'string' ? input.slice(0, 10) : input.toISOString().slice(0, 10);
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function toIsoDate(input: string | Date | null | undefined): string | null {
  if (!input) return null;
  if (input instanceof Date) return input.toISOString().slice(0, 10);
  return input.slice(0, 10);
}

/**
 * Combine `cls` strings conditionally without pulling extra heavy utilities.
 */
export function cn(...inputs: Array<string | false | null | undefined>): string {
  return inputs.filter(Boolean).join(' ');
}
