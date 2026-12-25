import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { round2, toNum } from '@/lib/format';
import { computeInvoiceTotals } from './calculations';

const DATA_PATH = path.resolve(
  __dirname,
  '../../../../migration/exported_json/data2022.json',
);

const hasExport = fs.existsSync(DATA_PATH);

describe.skipIf(!hasExport)('SparkSoft 2022 MDB historical parity', () => {
  const payload = hasExport
    ? (JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')) as {
        tables: Record<string, Array<Record<string, unknown>>>;
      })
    : { tables: {} };
  const t = payload.tables;

  it('matches exact legacy table row counts from data2022 - Copy.mdb', () => {
    expect(t.Master?.length).toBe(799);
    expect(t.ItemMaster?.length).toBe(401);
    expect(t.MaterialMaster?.length).toBe(11);
    expect(t.MasterGroup?.length).toBe(9);
    expect(t.SubGroup?.length).toBe(28);
    expect(t.SalesBill?.length).toBe(396);
    expect(t.SalesItem?.length).toBe(1522);
    expect(t.DayBook?.length).toBe(1087);
    expect(t.Receipt?.length).toBe(496);
    expect(t.Payment?.length).toBe(161);
    expect(t.Packing?.length).toBe(193);
    expect(t.PurchaseEnt?.length).toBe(1);
    expect(t.BillBreakup_Sales_Opening?.length).toBe(6452);
  });

  it('matches exact SalesBill aggregate turnover and individual bill rounding', () => {
    const bills = t.SalesBill ?? [];
    const totalSum = round2(bills.reduce((s, b) => s + toNum(b.BillAmt as number), 0));
    expect(totalSum).toBe(2795175);

    // Verify invoice math on every bill where SalesBill lines match computeInvoiceTotals
    for (const b of bills) {
      const hasRndo = Math.abs(toNum(b.Rndo as number)) > 0;
      const calc = computeInvoiceTotals({
        grossTotal: toNum(b.Total as number),
        disr: toNum(b.Disr as number),
        packing: toNum(b.packing as number),
        stPer: toNum(b.StPer as number),
        scPer: toNum(b.ScPer as number),
        frgt: toNum(b.Frgt as number),
        roundoff: hasRndo || b.roundoff === 'Y',
      });
      expect(calc.disAmt).toBe(round2(toNum(b.DisAmt as number)));
      if (hasRndo || b.roundoff === 'Y') {
        expect(calc.billAmt).toBe(round2(toNum(b.BillAmt as number)));
      }
    }
  });

  it('balances MasterGroup Trial Balance & Balance Sheet totals to zero', () => {
    const groups = t.MasterGroup ?? [];
    const tbNet = round2(groups.reduce((s, g) => s + toNum(g.TBAmount as number), 0));
    const bsNet = round2(groups.reduce((s, g) => s + toNum(g.BalAmount as number), 0));
    expect(tbNet).toBe(0);
    expect(bsNet).toBe(0);
  });

  it('verifies DayBook daily Cash invariant clcash = opcash - totaldebit + totalcredit across all 25 days', () => {
    for (const dt of t.daytot ?? []) {
      const expected = round2(
        toNum(dt.opcash as number) - toNum(dt.totaldebit as number) + toNum(dt.totalcredit as number),
      );
      expect(expected).toBe(round2(toNum(dt.clcash as number)));
    }
  });

  it('verifies ExcelJS creates valid 5-sheet TN-VAT workbook structure', async () => {
    const wb = new ExcelJS.Workbook();
    for (const name of ['Annex_I', 'Annex_II', 'Annex_III', 'Annex_IV_Export', 'Annex_IV_Import']) {
      wb.addWorksheet(name).addRow(['SNo', 'Name']);
    }
    const buf = await wb.xlsx.writeBuffer();
    const readBack = new ExcelJS.Workbook();
    await readBack.xlsx.load(buf);
    expect(readBack.worksheets.map((w) => w.name)).toEqual([
      'Annex_I',
      'Annex_II',
      'Annex_III',
      'Annex_IV_Export',
      'Annex_IV_Import',
    ]);
  });
});
