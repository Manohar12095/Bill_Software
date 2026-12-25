import { computeRoundOff, round2, round4 } from '@/lib/format';

export interface LineCalcInput {
  qty: number;
  rate: number;
  cp?: 'C' | 'P';
  unitMultiplier?: number;
}

export interface InvoiceTotalsInput {
  grossTotal: number;
  disr: number;
  packing?: number;
  stPer: number;
  scPer: number;
  frgt?: number;
  roundoff?: boolean;
}

export interface InvoiceTotalsResult {
  total: number;
  disAmt: number;
  taxableAmount: number;
  stAmt: number;
  scAmt: number;
  packing: number;
  frgt: number;
  rndo: number;
  billAmt: number;
}

/**
 * Legacy SparkSoft Case ('C') / Piece ('P') line calculation.
 * When `cp === 'C'`, `qty` is in Cases and converted by `ItemMaster.Unit` (pcs/case) if rate is per piece,
 * OR matches stored `SalesItem.Amount` = `qty * rate` (note: in SparkSoft `SalesItem.Rate` is stored in the billed unit: case rate for 'C', piece rate for 'P', while stock deduction multiplies `'C'` qty by `ItemMaster.Unit`).
 */
export function computeSalesLineAmount(qty: number, rate: number): number {
  return round2(qty * rate);
}

/**
 * Total physical pieces represented by a Sales line or Packing line:
 * `'C'` = Cases * `ItemMaster.Unit`, `'P'` = Pieces.
 */
export function computePhysicalPieces(
  qty: number,
  cp: 'C' | 'P',
  unitMultiplier: number,
): number {
  const safeMult = unitMultiplier > 0 ? unitMultiplier : 1;
  return cp === 'C' ? qty * safeMult : qty;
}

/**
 * Split physical pieces back into `{ cases, pcs }` for Stock Ledger displays.
 */
export function splitPiecesToCasePcs(totalPieces: number, unitMultiplier: number): {
  cases: number;
  pcs: number;
} {
  const safeMult = unitMultiplier > 0 ? unitMultiplier : 1;
  const sign = totalPieces < 0 ? -1 : 1;
  const abs = Math.abs(Math.trunc(totalPieces));
  const cases = sign * Math.floor(abs / safeMult);
  const pcs = sign * (abs % safeMult);
  return { cases, pcs };
}

/**
 * Exact legacy SparkSoft invoice tax, discount, surcharge, freight & round-off pipeline:
 * 1. DisAmt = round2(Total * (Disr / 100))
 * 2. Taxable = round2(Total - DisAmt + Packing)
 * 3. StAmt = round2(Taxable * (StPer / 100))
 * 4. ScAmt = round2(StAmt * (ScPer / 100))
 * 5. RawBill = Taxable + StAmt + ScAmt + Frgt
 * 6. If roundoff enabled: BillAmt = Math.round(RawBill), Rndo = round2(BillAmt - RawBill)
 */
export function computeInvoiceTotals(input: InvoiceTotalsInput): InvoiceTotalsResult {
  const total = round2(input.grossTotal);
  const disAmt = round2((total * input.disr) / 100);
  const packing = round2(input.packing ?? 0);
  const taxableAmount = round2(total - disAmt + packing);
  const stAmt = round2((taxableAmount * input.stPer) / 100);
  const scAmt = round2((stAmt * input.scPer) / 100);
  const frgt = round2(input.frgt ?? 0);
  const rawBill = round2(taxableAmount + stAmt + scAmt + frgt);
  const { roundedTotal, rndo } = computeRoundOff(rawBill, input.roundoff ?? true);
  return {
    total,
    disAmt,
    taxableAmount,
    stAmt,
    scAmt,
    packing,
    frgt,
    rndo,
    billAmt: roundedTotal,
  };
}

/**
 * Effective raw material / FG unit stock balance formula from SparkSoft:
 * Closing = Opening(opqty + opqty1) + Purchase(prqty) - PurchaseReturn(prrqty) - Sold/Consumed(slqty) + SalesReturn(slrqty) + Packed/ClosingAdj
 */
export function computeItemBalance(item: {
  opqty: number;
  opqty1: number;
  prqty: number;
  prrqty: number;
  slqty: number;
  slrqty: number;
}): number {
  return round4(
    item.opqty + item.opqty1 + item.prqty - item.prrqty - item.slqty + item.slrqty,
  );
}

/**
 * FIFO bill breakup allocation across opening and current FY unpaid sales bills.
 */
export interface OpenBillSlot {
  source: 'opening' | 'sales';
  id: number;
  billNo: number;
  billDate: string;
  billAmt: number;
  recAmt: number;
}

export interface FifoAllocationResult {
  allocations: Array<{
    source: 'opening' | 'sales';
    id: number;
    billNo: number;
    allocatedAmt: number;
    newRecAmt: number;
  }>;
  unallocatedAmt: number;
}

export function allocateFifoReceipts(
  bills: OpenBillSlot[],
  receiptAmount: number,
): FifoAllocationResult {
  const ordered = [...bills].sort((a, b) => {
    const da = a.billDate || '1900-01-01';
    const db = b.billDate || '1900-01-01';
    if (da !== db) return da.localeCompare(db);
    return a.billNo - b.billNo;
  });

  let remaining = round2(receiptAmount);
  const allocations: FifoAllocationResult['allocations'] = [];

  for (const bill of ordered) {
    if (remaining <= 0) break;
    const due = round2(bill.billAmt - bill.recAmt);
    if (due <= 0) continue;
    const take = round2(Math.min(due, remaining));
    allocations.push({
      source: bill.source,
      id: bill.id,
      billNo: bill.billNo,
      allocatedAmt: take,
      newRecAmt: round2(bill.recAmt + take),
    });
    remaining = round2(remaining - take);
  }

  return { allocations, unallocatedAmt: remaining };
}
