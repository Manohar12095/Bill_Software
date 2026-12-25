import { describe, expect, it } from 'vitest';
import {
  allocateFifoReceipts,
  computeInvoiceTotals,
  computeItemBalance,
  computePhysicalPieces,
  computeSalesLineAmount,
  splitPiecesToCasePcs,
} from './calculations';

describe('SparkSoft core calculations', () => {
  it('computes Case vs Piece stock multipliers cleanly', () => {
    // 5 cases at 12 doz/case (Unit=144 or Unit=12 depending on item setup)
    expect(computePhysicalPieces(5, 'C', 12)).toBe(60);
    expect(computePhysicalPieces(7, 'P', 12)).toBe(7);
    expect(splitPiecesToCasePcs(67, 12)).toEqual({ cases: 5, pcs: 7 });
  });

  it('matches legacy SalesBill No. 2186 discount and round-off math', () => {
    // Real row from data2022.json: BillNo=2186, Total=6990, Disr=5, DisAmt=349.5, Rndo=0.5, BillAmt=6641
    const res = computeInvoiceTotals({
      grossTotal: 6990,
      disr: 5,
      packing: 0,
      stPer: 0,
      scPer: 0,
      frgt: 0,
      roundoff: true,
    });
    expect(res.disAmt).toBe(349.5);
    expect(res.rndo).toBe(0.5);
    expect(res.billAmt).toBe(6641);
  });

  it('computes VAT, surcharge on tax, freight, and rounding', () => {
    const res = computeInvoiceTotals({
      grossTotal: 10000,
      disr: 10,
      packing: 100,
      stPer: 5,
      scPer: 5,
      frgt: 250.25,
      roundoff: true,
    });
    // Taxable = 10000 - 1000 + 100 = 9100
    // StAmt = 455, ScAmt = 22.75 -> Raw = 9100 + 455 + 22.75 + 250.25 = 9828.00
    expect(res.taxableAmount).toBe(9100);
    expect(res.stAmt).toBe(455);
    expect(res.scAmt).toBe(22.75);
    expect(res.billAmt).toBe(9828);
    expect(res.rndo).toBe(0);
  });

  it('computes dual stock balance formula', () => {
    expect(
      computeItemBalance({
        opqty: 100,
        opqty1: 20,
        prqty: 50,
        prrqty: 5,
        slqty: 30,
        slrqty: 3,
      }),
    ).toBe(138);
  });

  it('allocates FIFO receipts across opening and sales bills oldest-first', () => {
    const res = allocateFifoReceipts(
      [
        {
          source: 'sales',
          id: 2,
          billNo: 2010,
          billDate: '2022-09-30',
          billAmt: 10000,
          recAmt: 0,
        },
        {
          source: 'opening',
          id: 1,
          billNo: 1850,
          billDate: '2022-03-15',
          billAmt: 5000,
          recAmt: 1000,
        },
      ],
      6500,
    );

    expect(res.allocations).toEqual([
      {
        source: 'opening',
        id: 1,
        billNo: 1850,
        allocatedAmt: 4000,
        newRecAmt: 5000,
      },
      {
        source: 'sales',
        id: 2,
        billNo: 2010,
        allocatedAmt: 2500,
        newRecAmt: 2500,
      },
    ]);
    expect(res.unallocatedAmt).toBe(0);
  });

  it('computes line total safely', () => {
    expect(computeSalesLineAmount(12, 125.5)).toBe(1506);
  });
});
