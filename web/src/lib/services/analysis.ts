import { and, eq, gte, lte } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { round2, toNum } from '@/lib/format';
import { computePhysicalPieces } from '@/lib/services/calculations';

const FY_MONTH_LABELS = [
  { m: 4, label: 'Apr' },
  { m: 5, label: 'May' },
  { m: 6, label: 'Jun' },
  { m: 7, label: 'Jul' },
  { m: 8, label: 'Aug' },
  { m: 9, label: 'Sep' },
  { m: 10, label: 'Oct' },
  { m: 11, label: 'Nov' },
  { m: 12, label: 'Dec' },
  { m: 1, label: 'Jan' },
  { m: 2, label: 'Feb' },
  { m: 3, label: 'Mar' },
];

export type AnalysisReportKey =
  | 'customer_sales'
  | 'area_sales'
  | 'product_sales'
  | 'category_stock'
  | 'monthly_turnover'
  | 'party_collection'
  | 'material_consumption'
  | 'bill_register';

export async function runAnalysisReport(
  ctx: ActiveErpContext,
  report: AnalysisReportKey,
  options?: { fromDate?: string; toDate?: string },
) {
  const db = getDb();
  const fromDate = options?.fromDate ?? ctx.fiscalFromDate;
  const toDate = options?.toDate ?? ctx.fiscalToDate;

  const [mastersRows, areasRows, itemsRows, matsRows, catsRows, billsRows, salesItemRows, receiptsRows, packRows, conRows] =
    await Promise.all([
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
        .from(schema.areaMasters)
        .where(
          and(
            eq(schema.areaMasters.companyId, ctx.companyId),
            eq(schema.areaMasters.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
      db
        .select()
        .from(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
      db
        .select()
        .from(schema.materialMasters)
        .where(
          and(
            eq(schema.materialMasters.companyId, ctx.companyId),
            eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
      db
        .select()
        .from(schema.categories)
        .where(
          and(
            eq(schema.categories.companyId, ctx.companyId),
            eq(schema.categories.fiscalYearId, ctx.fiscalYearId),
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
        ),
      db
        .select()
        .from(schema.salesItems)
        .where(
          and(
            eq(schema.salesItems.companyId, ctx.companyId),
            eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
      db
        .select()
        .from(schema.receipts)
        .where(
          and(
            eq(schema.receipts.companyId, ctx.companyId),
            eq(schema.receipts.fiscalYearId, ctx.fiscalYearId),
            gte(schema.receipts.recDate, fromDate),
            lte(schema.receipts.recDate, toDate),
          ),
        ),
      db
        .select()
        .from(schema.packings)
        .where(
          and(
            eq(schema.packings.companyId, ctx.companyId),
            eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
            gte(schema.packings.packDate, fromDate),
            lte(schema.packings.packDate, toDate),
          ),
        ),
      db
        .select()
        .from(schema.consumptions)
        .where(
          and(
            eq(schema.consumptions.companyId, ctx.companyId),
            eq(schema.consumptions.fiscalYearId, ctx.fiscalYearId),
            gte(schema.consumptions.conDate, fromDate),
            lte(schema.consumptions.conDate, toDate),
          ),
        ),
    ]);

  const masterMap = new Map(mastersRows.map((m) => [m.code, m]));
  const areaMap = new Map(areasRows.map((a) => [a.areaCode, a.areaName]));
  const itemMap = new Map(itemsRows.map((i) => [i.itemCode, i]));
  const catMap = new Map(catsRows.map((c) => [c.catCode, c.catName]));
  const validBillKeys = new Set(billsRows.map((b) => `${b.salBookCode}:${b.billNo}`));

  if (report === 'customer_sales') {
    const agg = new Map<
      number,
      { partyCode: number; partyName: string; city: string; bills: number; gross: number; discount: number; tax: number; net: number }
    >();
    for (const b of billsRows) {
      const m = masterMap.get(b.partyCode);
      const cur = agg.get(b.partyCode) ?? {
        partyCode: b.partyCode,
        partyName: m?.name || b.name || `Party #${b.partyCode}`,
        city: m?.city || '',
        bills: 0,
        gross: 0,
        discount: 0,
        tax: 0,
        net: 0,
      };
      cur.bills += 1;
      cur.gross = round2(cur.gross + toNum(b.total));
      cur.discount = round2(cur.discount + toNum(b.disAmt));
      cur.tax = round2(cur.tax + toNum(b.stAmt) + toNum(b.scAmt));
      cur.net = round2(cur.net + toNum(b.billAmt));
      agg.set(b.partyCode, cur);
    }
    const rows = [...agg.values()].sort((a, b) => b.net - a.net);
    return {
      title: 'Customer-wise Sales Analysis',
      headers: ['Code', 'Party Name', 'City', 'Bills', 'Gross Total', 'Discount', 'Tax Amt', 'Net Sales'],
      rows: rows.map((r) => [r.partyCode, r.partyName, r.city, r.bills, r.gross, r.discount, r.tax, r.net]),
    };
  }

  if (report === 'area_sales') {
    const agg = new Map<
      string,
      { areaName: string; parties: Set<number>; bills: number; net: number }
    >();
    for (const b of billsRows) {
      const m = masterMap.get(b.partyCode);
      const areaName = (m?.areaCode ? areaMap.get(m.areaCode) : null) || 'Unassigned Area';
      const cur = agg.get(areaName) ?? { areaName, parties: new Set(), bills: 0, net: 0 };
      cur.parties.add(b.partyCode);
      cur.bills += 1;
      cur.net = round2(cur.net + toNum(b.billAmt));
      agg.set(areaName, cur);
    }
    const rows = [...agg.values()].sort((a, b) => b.net - a.net);
    return {
      title: 'Area-wise Sales Matrix',
      headers: ['Area Name', 'Active Parties', 'Bill Count', 'Net Sales Turnover'],
      rows: rows.map((r) => [r.areaName, r.parties.size, r.bills, r.net]),
    };
  }

  if (report === 'product_sales') {
    const agg = new Map<
      number,
      { itemCode: number; partNo: string; itemName: string; cases: number; pcs: number; totalPieces: number; value: number }
    >();
    for (const si of salesItemRows) {
      if (!validBillKeys.has(`${si.salBookCode}:${si.billNo}`)) continue;
      const im = itemMap.get(si.itemCode);
      const cur = agg.get(si.itemCode) ?? {
        itemCode: si.itemCode,
        partNo: im?.partNo || si.partNo || '',
        itemName: im?.itemName || `Item #${si.itemCode}`,
        cases: 0,
        pcs: 0,
        totalPieces: 0,
        value: 0,
      };
      if (si.cp === 'C') cur.cases += si.qty;
      else cur.pcs += si.qty;
      cur.totalPieces += computePhysicalPieces(si.qty, si.cp === 'P' ? 'P' : 'C', im?.unit ?? 1);
      cur.value = round2(cur.value + toNum(si.amount));
      agg.set(si.itemCode, cur);
    }
    const rows = [...agg.values()].sort((a, b) => b.value - a.value);
    return {
      title: 'Product-wise FG Sales Analysis',
      headers: ['Code', 'Part No', 'Item Name', 'Billed Cases', 'Billed Pcs', 'Total Pieces', 'Sales Value'],
      rows: rows.map((r) => [r.itemCode, r.partNo, r.itemName, r.cases, r.pcs, r.totalPieces, r.value]),
    };
  }

  if (report === 'category_stock') {
    const agg = new Map<
      string,
      { catName: string; skuCount: number; closingPieces: number; stockValue: number }
    >();
    for (const im of itemsRows) {
      const catName = catMap.get(im.catCode) || 'Uncategorized';
      const cur = agg.get(catName) ?? { catName, skuCount: 0, closingPieces: 0, stockValue: 0 };
      const closing = im.opqty + im.opqty1 + im.prqty - im.prrqty - im.slqty + im.slrqty;
      const ratePerPc =
        toNum(im.xrate) > 0 ? toNum(im.xrate) : im.unit > 0 ? toNum(im.salRate) / im.unit : toNum(im.salRate);
      cur.skuCount += 1;
      cur.closingPieces += closing;
      cur.stockValue = round2(cur.stockValue + closing * ratePerPc);
      agg.set(catName, cur);
    }
    return {
      title: 'Category-wise FG Stock & Valuation',
      headers: ['Category', 'SKUs', 'Closing Pieces', 'Estimated Stock Value'],
      rows: [...agg.values()].map((r) => [r.catName, r.skuCount, r.closingPieces, r.stockValue]),
    };
  }

  if (report === 'monthly_turnover') {
    const monthSales = new Map<number, { bills: number; sales: number; collections: number; packs: number }>();
    for (const m of FY_MONTH_LABELS) {
      monthSales.set(m.m, { bills: 0, sales: 0, collections: 0, packs: 0 });
    }
    for (const b of billsRows) {
      const mo = Number(b.billDate.slice(5, 7));
      const slot = monthSales.get(mo);
      if (slot) {
        slot.bills += 1;
        slot.sales = round2(slot.sales + toNum(b.billAmt));
      }
    }
    for (const rec of receiptsRows) {
      if (rec.cancel === 'Y') continue;
      const mo = Number(rec.recDate.slice(5, 7));
      const slot = monthSales.get(mo);
      if (slot) {
        slot.collections = round2(slot.collections + toNum(rec.amount));
      }
    }
    for (const pk of packRows) {
      const mo = Number(pk.packDate.slice(5, 7));
      const slot = monthSales.get(mo);
      if (slot) slot.packs += pk.cases;
    }

    return {
      title: 'Monthly Sales, Collection & Packing Matrix (Apr-Mar)',
      headers: ['Month', 'Bills', 'Sales Value', 'Collections Received', 'Packed Cases'],
      rows: FY_MONTH_LABELS.map((m) => {
        const s = monthSales.get(m.m)!;
        return [m.label, s.bills, s.sales, s.collections, s.packs];
      }),
    };
  }

  if (report === 'party_collection') {
    const map = new Map<
      number,
      { partyCode: number; name: string; billed: number; collected: number; netDelta: number }
    >();
    for (const b of billsRows) {
      const cur = map.get(b.partyCode) ?? {
        partyCode: b.partyCode,
        name: masterMap.get(b.partyCode)?.name || b.name || `Party #${b.partyCode}`,
        billed: 0,
        collected: 0,
        netDelta: 0,
      };
      cur.billed = round2(cur.billed + toNum(b.billAmt));
      cur.netDelta = round2(cur.billed - cur.collected);
      map.set(b.partyCode, cur);
    }
    for (const rec of receiptsRows) {
      if (rec.cancel === 'Y') continue;
      const cur = map.get(rec.partyCode) ?? {
        partyCode: rec.partyCode,
        name: masterMap.get(rec.partyCode)?.name || `Party #${rec.partyCode}`,
        billed: 0,
        collected: 0,
        netDelta: 0,
      };
      cur.collected = round2(cur.collected + toNum(rec.amount));
      cur.netDelta = round2(cur.billed - cur.collected);
      map.set(rec.partyCode, cur);
    }
    const rows = [...map.values()].sort((a, b) => b.billed + b.collected - (a.billed + a.collected));
    return {
      title: 'Customer Sales vs Collections Analysis',
      headers: ['Code', 'Customer Name', 'FY Sales Billed', 'FY Receipts Collected', 'Net Change'],
      rows: rows.map((r) => [r.partyCode, r.name, r.billed, r.collected, r.netDelta]),
    };
  }

  if (report === 'material_consumption') {
    const conAgg = new Map<number, { qty: number; val: number }>();
    for (const c of conRows) {
      const cur = conAgg.get(c.itemCode) ?? { qty: 0, val: 0 };
      const q = toNum(c.qty);
      cur.qty = round2(cur.qty + q);
      cur.val = round2(cur.val + q * toNum(c.rate));
      conAgg.set(c.itemCode, cur);
    }
    return {
      title: 'Raw Material Stock & Consumption Analysis',
      headers: ['Code', 'Material Name', 'Opening Qty', 'Purchased', 'Consumed (Master)', 'Period Consumption', 'Closing Qty'],
      rows: matsRows.map((m) => {
        const pCon = conAgg.get(m.itemCode)?.qty ?? 0;
        const op = round2(toNum(m.opqty) + toNum(m.opqty1));
        const pur = round2(toNum(m.prqty));
        const sl = round2(toNum(m.slqty));
        const closing = round2(op + pur - toNum(m.prrqty) - sl - toNum(m.salEntQty) + toNum(m.slrqty));
        return [m.itemCode, m.itemName, op, pur, sl, pCon, closing];
      }),
    };
  }

  // bill_register
  return {
    title: 'Sales Bill Register Detailed Matrix',
    headers: ['Bill No', 'Date', 'Party Code', 'Customer Name', 'Mode', 'Gross', 'Discount', 'Tax', 'Net Bill Amt'],
    rows: billsRows.map((b) => [
      `${b.billPrefix ?? ''}${b.billNo}`.trim(),
      b.billDate,
      b.partyCode,
      masterMap.get(b.partyCode)?.name || b.name || '',
      b.mode === 'C' ? 'CASH' : 'CREDIT',
      round2(toNum(b.total)),
      round2(toNum(b.disAmt)),
      round2(toNum(b.stAmt) + toNum(b.scAmt)),
      round2(toNum(b.billAmt)),
    ]),
  };
}
