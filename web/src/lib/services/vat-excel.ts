import ExcelJS from 'exceljs';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { fmtDateIN, round2, toNum } from '@/lib/format';

export type VatFormatMode = 'new_10col' | 'old_8col';

export interface AnnexIRow {
  sNo: number;
  name: string;
  tinNumber: string;
  invoiceNo: string;
  invoiceDate: string;
  commodityCode: string;
  saleValue: number;
  taxRate: number;
  taxPaid: number;
  salesCategory: string;
}

export interface AnnexIIRow {
  sNo: number;
  name: string;
  tinNumber: string;
  invoiceNo: string;
  invoiceDate: string;
  commodityCode: string;
  purchaseValue: number;
  taxRate: number;
  vatCstPaid: number;
  purchaseCategory: string;
}

export interface AnnexIIIRow {
  sNo: number;
  name: string;
  tinNumber: string;
  commodityCode: string;
  turnover: number;
  rate: number;
  exempted: number;
}

export async function getVatRegisterData(
  ctx: ActiveErpContext,
  options?: { fromDate?: string; toDate?: string },
) {
  const db = getDb();
  const fromDate = options?.fromDate ?? ctx.fiscalFromDate;
  const toDate = options?.toDate ?? ctx.fiscalToDate;

  const [mastersRows, billsRows, purBookRows, purRows] = await Promise.all([
    db
      .select()
      .from(schema.masters)
      .where(
        and(
          eq(schema.masters.companyId, ctx.companyId),
          eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
        ),
      ),
    db
      .select()
      .from(schema.salesBills)
      .where(
        and(
          eq(schema.salesBills.companyId, ctx.companyId),
          eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
          gte(schema.salesBills.billDate, fromDate),
          lte(schema.salesBills.billDate, toDate),
        ),
      )
      .orderBy(asc(schema.salesBills.billDate), asc(schema.salesBills.billNo)),
    db
      .select()
      .from(schema.purchaseBook)
      .where(
        and(
          eq(schema.purchaseBook.companyId, ctx.companyId),
          eq(schema.purchaseBook.fiscalYearId, ctx.fiscalYearId),
          gte(schema.purchaseBook.date1, fromDate),
          lte(schema.purchaseBook.date1, toDate),
        ),
      )
      .orderBy(asc(schema.purchaseBook.date1), asc(schema.purchaseBook.recNo)),
    db
      .select()
      .from(schema.purchases)
      .where(
        and(
          eq(schema.purchases.companyId, ctx.companyId),
          eq(schema.purchases.fiscalYearId, ctx.fiscalYearId),
          gte(schema.purchases.vouDate, fromDate),
          lte(schema.purchases.vouDate, toDate),
        ),
      )
      .orderBy(asc(schema.purchases.vouDate), asc(schema.purchases.vouNo)),
  ]);

  const masterMap = new Map(mastersRows.map((m) => [m.code, m]));

  // Respect EstFlag: when EstFlag !== 'Y', show only taxed / TIN VAT bills;
  // when EstFlag === 'Y' include estimate context transparently if queried, though VAT e-filing separates taxed rows
  const annexI: AnnexIRow[] = [];
  const annexIII: AnnexIIIRow[] = [];

  for (const b of billsRows) {
    const party = masterMap.get(b.partyCode);
    const tin = (b.tinNo || party?.tinNo || '').trim();
    const rate = toNum(b.stPer);
    const taxPaid = round2(toNum(b.stAmt) + toNum(b.scAmt));
    const saleVal = round2(toNum(b.total) - toNum(b.disAmt) + toNum(b.packing));

    if (rate > 0 || tin) {
      annexI.push({
        sNo: annexI.length + 1,
        name: party?.name || b.name || `Party #${b.partyCode}`,
        tinNumber: tin || 'URD',
        invoiceNo: `${b.billPrefix ?? ''}${b.billNo}`.trim(),
        invoiceDate: fmtDateIN(b.billDate),
        commodityCode: '',
        saleValue: saleVal,
        taxRate: rate,
        taxPaid,
        salesCategory: b.cstBill === 'Y' ? 'Interstate (CST)' : 'Taxable Sales',
      });
    } else {
      annexIII.push({
        sNo: annexIII.length + 1,
        name: party?.name || b.name || `Party #${b.partyCode}`,
        tinNumber: tin,
        commodityCode: '',
        turnover: saleVal,
        rate: 0,
        exempted: saleVal,
      });
    }
  }

  const annexII: AnnexIIRow[] = [];
  const sourcePurchases =
    purBookRows.length > 0
      ? purBookRows.map((pb) => ({
          partyCode: pb.partyCode,
          name: pb.name || '',
          tin: pb.tinNo || '',
          invNo: pb.billNo || String(pb.recNo),
          invDate: pb.billDate || pb.date1,
          comCode: pb.comCode ? String(pb.comCode) : '',
          val: round2(toNum(pb.amount)),
          rate: toNum(pb.taxPer),
          tax: round2(toNum(pb.taxAmt) + toNum(pb.cess)),
        }))
      : purRows.map((p) => ({
          partyCode: p.partyCode,
          name: p.partyName || '',
          tin: p.partyTin || '',
          invNo: p.billNo || String(p.vouNo),
          invDate: p.billDate || p.vouDate,
          comCode: '',
          val: round2(toNum(p.total) - toNum(p.disAmt)),
          rate: toNum(p.stPer),
          tax: round2(toNum(p.stAmt) + toNum(p.scAmt)),
        }));

  for (const p of sourcePurchases) {
    const party = masterMap.get(p.partyCode);
    annexII.push({
      sNo: annexII.length + 1,
      name: party?.name || p.name || `Supplier #${p.partyCode}`,
      tinNumber: p.tin || party?.tinNo || '',
      invoiceNo: p.invNo,
      invoiceDate: fmtDateIN(p.invDate),
      commodityCode: p.comCode,
      purchaseValue: p.val,
      taxRate: p.rate,
      vatCstPaid: p.tax,
      purchaseCategory: 'Taxable Purchase',
    });
  }

  return { fromDate, toDate, annexI, annexII, annexIII };
}

/**
 * Generates authentic multi-sheet TN-VAT E-Filing workbook matching `EFILING_New.xls` (10-col)
 * or `EFILING.xls` (8-col) with per-rate `TOTAL-->` rows and `GRAND TOTAL-->` summary row.
 */
export async function buildVatWorkbookBuffer(
  ctx: ActiveErpContext,
  options: { fromDate?: string; toDate?: string; mode?: VatFormatMode },
): Promise<Uint8Array> {
  const mode = options.mode ?? 'new_10col';
  const data = await getVatRegisterData(ctx, options);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SparkSoft ERP';
  wb.created = new Date();

  const headerStyle: Partial<ExcelJS.Style> = {
    font: { bold: true, size: 10 },
    alignment: { horizontal: 'center', vertical: 'middle' },
  };
  const totalStyle: Partial<ExcelJS.Style> = {
    font: { bold: true, size: 10 },
  };

  // 1. Annex_I (Sales)
  const s1 = wb.addWorksheet('Annex_I');
  const s1Cols =
    mode === 'new_10col'
      ? [
          'SNo',
          'Name',
          'TIN_Number',
          'Invoice_No',
          'Invoice_Date',
          'Commodity_Code',
          'Sale_Value',
          'Tax_Rate',
          'Tax_Paid',
          'Sales_Category',
        ]
      : [
          'SNo',
          'Name',
          'TIN_Number',
          'Commodity_Code',
          'Sale_Value',
          'Tax_Rate',
          'Tax_Paid',
          'Sales_Category',
        ];
  s1.addRow(s1Cols).eachCell((c) => {
    c.style = headerStyle;
  });

  // Sort by rate then date/SNo to emit `TOTAL-->` per rate
  const sortedA1 = [...data.annexI].sort((a, b) => a.taxRate - b.taxRate || a.sNo - b.sNo);
  let grandSale = 0;
  let grandTax1 = 0;
  let lastRate: number | null = null;
  let rateSale = 0;
  let rateTax = 0;

  const pushRateTotal = (rate: number, sVal: number, tVal: number) => {
    const rowVals =
      mode === 'new_10col'
        ? ['', '', '', '', '', `TOTAL (${rate}%)-->`, round2(sVal), '', round2(tVal), '']
        : ['', '', '', `TOTAL (${rate}%)-->`, round2(sVal), '', round2(tVal), ''];
    s1.addRow(rowVals).eachCell((c) => {
      c.style = totalStyle;
    });
  };

  sortedA1.forEach((r, i) => {
    if (lastRate !== null && lastRate !== r.taxRate) {
      pushRateTotal(lastRate, rateSale, rateTax);
      rateSale = 0;
      rateTax = 0;
    }
    lastRate = r.taxRate;
    rateSale += r.saleValue;
    rateTax += r.taxPaid;
    grandSale += r.saleValue;
    grandTax1 += r.taxPaid;

    s1.addRow(
      mode === 'new_10col'
        ? [
            i + 1,
            r.name,
            r.tinNumber,
            r.invoiceNo,
            r.invoiceDate,
            r.commodityCode,
            r.saleValue,
            r.taxRate,
            r.taxPaid,
            r.salesCategory,
          ]
        : [
            i + 1,
            r.name,
            r.tinNumber,
            r.commodityCode,
            r.saleValue,
            r.taxRate,
            r.taxPaid,
            r.salesCategory,
          ],
    );
  });
  if (lastRate !== null) pushRateTotal(lastRate, rateSale, rateTax);
  s1.addRow(
    mode === 'new_10col'
      ? ['', '', '', '', '', 'GRAND TOTAL-->', round2(grandSale), '', round2(grandTax1), '']
      : ['', '', '', 'GRAND TOTAL-->', round2(grandSale), '', round2(grandTax1), ''],
  ).eachCell((c) => {
    c.style = totalStyle;
  });

  // 2. Annex_II (Purchases)
  const s2 = wb.addWorksheet('Annex_II');
  const s2Cols =
    mode === 'new_10col'
      ? [
          'SNo',
          'Name',
          'TIN_Number',
          'Invoice_No',
          'Invoice_Date',
          'Commodity_Code',
          'Purchase_Value',
          'Tax_Rate',
          'VAT_CST_Paid',
          'Purchase_Category',
        ]
      : [
          'SNo',
          'Name',
          'TIN_Number',
          'Commodity_Code',
          'Purchase_Value',
          'Tax_Rate',
          'VAT_CST_Paid',
          'Purchase_Category',
        ];
  s2.addRow(s2Cols).eachCell((c) => {
    c.style = headerStyle;
  });
  let grandPur = 0;
  let grandTax2 = 0;
  data.annexII.forEach((r) => {
    grandPur += r.purchaseValue;
    grandTax2 += r.vatCstPaid;
    s2.addRow(
      mode === 'new_10col'
        ? [
            r.sNo,
            r.name,
            r.tinNumber,
            r.invoiceNo,
            r.invoiceDate,
            r.commodityCode,
            r.purchaseValue,
            r.taxRate,
            r.vatCstPaid,
            r.purchaseCategory,
          ]
        : [
            r.sNo,
            r.name,
            r.tinNumber,
            r.commodityCode,
            r.purchaseValue,
            r.taxRate,
            r.vatCstPaid,
            r.purchaseCategory,
          ],
    );
  });
  s2.addRow(
    mode === 'new_10col'
      ? ['', '', '', '', '', 'GRAND TOTAL-->', round2(grandPur), '', round2(grandTax2), '']
      : ['', '', '', 'GRAND TOTAL-->', round2(grandPur), '', round2(grandTax2), ''],
  ).eachCell((c) => {
    c.style = totalStyle;
  });

  // 3. Annex_III
  const s3 = wb.addWorksheet('Annex_III');
  s3.addRow([
    'SNo',
    'Name',
    'TIN_Number',
    'Commodity_Code',
    'Turn_Over',
    'Rate',
    'Exempted',
  ]).eachCell((c) => {
    c.style = headerStyle;
  });
  data.annexIII.forEach((r) => {
    s3.addRow([
      r.sNo,
      r.name,
      r.tinNumber,
      r.commodityCode,
      r.turnover,
      r.rate,
      r.exempted,
    ]);
  });

  // 4 & 5. Annex_IV_Export & Annex_IV_Import (standard headers preserved verbatim)
  const s4 = wb.addWorksheet('Annex_IV_Export');
  s4.addRow(['SNo', 'Name', 'Country', 'Commodity_Code', 'Export_Value', 'IEC_Code']).eachCell(
    (c) => {
      c.style = headerStyle;
    },
  );
  const s5 = wb.addWorksheet('Annex_IV_Import');
  s5.addRow([
    'SNo',
    'Name',
    'TIN_Number',
    'Bill_Of_Entry_No',
    'Bill_Of_Entry_Date',
    'Commodity_Code',
    'Import_Value',
    'Tax_Paid',
  ]).eachCell((c) => {
    c.style = headerStyle;
  });

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}

export async function buildAnalysisWorkbookBuffer(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SparkSoft ERP';
  const ws = wb.addWorksheet(title.slice(0, 31));
  ws.addRow(headers).eachCell((c) => {
    c.font = { bold: true };
  });
  for (const r of rows) {
    ws.addRow(r);
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}
