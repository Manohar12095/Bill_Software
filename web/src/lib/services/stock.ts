import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { round2, round4, toNum } from '@/lib/format';
import { computeItemBalance, splitPiecesToCasePcs } from '@/lib/services/calculations';

export interface FinishedGoodsStockRow {
  itemCode: number;
  partNo: string;
  itemName: string;
  catCode: number;
  unit: number;
  unitName: string;
  opPieces: number;
  prPieces: number;
  slPieces: number;
  slrPieces: number;
  closingPieces: number;
  closingCases: number;
  closingLoosePcs: number;
  salRate: number;
  xrate: number;
  stockValue: number;
  reorderLevel: number;
  belowReorder: boolean;
}

export interface RawMaterialStockRow {
  itemCode: number;
  itemName: string;
  catCode: number;
  opQty: number;
  prQty: number;
  prrQty: number;
  conQty: number;
  salEntQty: number;
  closingQty: number;
}

export async function getFinishedGoodsStock(
  ctx: ActiveErpContext,
  options?: { catCode?: number; query?: string },
): Promise<FinishedGoodsStockRow[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.itemMasters)
    .where(
      and(
        eq(schema.itemMasters.companyId, ctx.companyId),
        eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
        options?.catCode ? eq(schema.itemMasters.catCode, options.catCode) : undefined,
      ),
    )
    .orderBy(asc(schema.itemMasters.itemName));

  const q = options?.query?.trim().toLowerCase() ?? '';

  return rows
    .filter(
      (r) =>
        !q ||
        r.itemName.toLowerCase().includes(q) ||
        (r.partNo ?? '').toLowerCase().includes(q) ||
        String(r.itemCode).includes(q),
    )
    .map((r) => {
      const opPieces = r.opqty + r.opqty1;
      const closingPieces = computeItemBalance({
        opqty: r.opqty,
        opqty1: r.opqty1,
        prqty: r.prqty,
        prrqty: r.prrqty,
        slqty: r.slqty,
        slrqty: r.slrqty,
      });
      const split = splitPiecesToCasePcs(closingPieces, r.unit);
      const salRate = toNum(r.salRate);
      const xrate = toNum(r.xrate);
      const valRate = xrate > 0 ? xrate : r.unit > 0 ? salRate / r.unit : salRate;
      const stockValue = round2(closingPieces * valRate);

      return {
        itemCode: r.itemCode,
        partNo: r.partNo ?? '',
        itemName: r.itemName,
        catCode: r.catCode,
        unit: r.unit,
        unitName: r.unitName ?? '',
        opPieces,
        prPieces: r.prqty,
        slPieces: r.slqty,
        slrPieces: r.slrqty,
        closingPieces,
        closingCases: split.cases,
        closingLoosePcs: split.pcs,
        salRate,
        xrate,
        stockValue,
        reorderLevel: r.purQty,
        belowReorder: r.purQty > 0 && closingPieces <= r.purQty,
      };
    });
}

export async function getRawMaterialStock(
  ctx: ActiveErpContext,
  options?: { catCode?: number; query?: string },
): Promise<RawMaterialStockRow[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.materialMasters)
    .where(
      and(
        eq(schema.materialMasters.companyId, ctx.companyId),
        eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
        options?.catCode ? eq(schema.materialMasters.catCode, options.catCode) : undefined,
      ),
    )
    .orderBy(asc(schema.materialMasters.itemName));

  const q = options?.query?.trim().toLowerCase() ?? '';

  return rows
    .filter((r) => !q || r.itemName.toLowerCase().includes(q) || String(r.itemCode).includes(q))
    .map((r) => {
      const opQty = round4(toNum(r.opqty) + toNum(r.opqty1));
      const prQty = round4(toNum(r.prqty));
      const prrQty = round4(toNum(r.prrqty));
      const conQty = round4(toNum(r.slqty));
      const salEntQty = round4(toNum(r.salEntQty));
      const closingQty = round4(opQty + prQty - prrQty - conQty - salEntQty + toNum(r.slrqty));
      return {
        itemCode: r.itemCode,
        itemName: r.itemName,
        catCode: r.catCode,
        opQty,
        prQty,
        prrQty,
        conQty,
        salEntQty,
        closingQty,
      };
    });
}

export async function getItemMovementLedger(
  ctx: ActiveErpContext,
  params: {
    itemKind: 'fg' | 'raw';
    itemCode: number;
    fromDate?: string;
    toDate?: string;
  },
) {
  const db = getDb();
  const fromDate = params.fromDate ?? ctx.fiscalFromDate;
  const toDate = params.toDate ?? ctx.fiscalToDate;

  if (params.itemKind === 'fg') {
    const [im] = await db
      .select()
      .from(schema.itemMasters)
      .where(
        and(
          eq(schema.itemMasters.companyId, ctx.companyId),
          eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
          eq(schema.itemMasters.itemCode, params.itemCode),
        ),
      )
      .limit(1);
    if (!im) throw new Error(`FG item ${params.itemCode} not found.`);

    const [packRows, peRows, salesItemRows, salesBillsRows, retRows, mastersRows] = await Promise.all([
      db
        .select()
        .from(schema.packings)
        .where(
          and(
            eq(schema.packings.companyId, ctx.companyId),
            eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
            eq(schema.packings.itemCode, params.itemCode),
            gte(schema.packings.packDate, fromDate),
            lte(schema.packings.packDate, toDate),
          ),
        ),
      db
        .select({
          vouNo: schema.purchaseEnt.vouNo,
          vouDate: schema.purchaseEnt.vouDate,
          partyName: schema.purchaseEnt.partyName,
          qty: schema.purchaseEntItems.qty,
          units: schema.purchaseEntItems.units,
          rate: schema.purchaseEntItems.rate,
        })
        .from(schema.purchaseEntItems)
        .innerJoin(
          schema.purchaseEnt,
          and(
            eq(schema.purchaseEnt.companyId, schema.purchaseEntItems.companyId),
            eq(schema.purchaseEnt.fiscalYearId, schema.purchaseEntItems.fiscalYearId),
            eq(schema.purchaseEnt.vouNo, schema.purchaseEntItems.vouNo),
          ),
        )
        .where(
          and(
            eq(schema.purchaseEntItems.companyId, ctx.companyId),
            eq(schema.purchaseEntItems.fiscalYearId, ctx.fiscalYearId),
            eq(schema.purchaseEntItems.itemCode, params.itemCode),
            gte(schema.purchaseEnt.vouDate, fromDate),
            lte(schema.purchaseEnt.vouDate, toDate),
          ),
        ),
      db
        .select()
        .from(schema.salesItems)
        .where(
          and(
            eq(schema.salesItems.companyId, ctx.companyId),
            eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesItems.itemCode, params.itemCode),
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
        .from(schema.salesRetItems)
        .where(
          and(
            eq(schema.salesRetItems.companyId, ctx.companyId),
            eq(schema.salesRetItems.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesRetItems.itemCode, params.itemCode),
          ),
        ),
      db
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
    ]);

    const partyMap = new Map(mastersRows.map((m) => [m.code, m.name]));
    const billMap = new Map(salesBillsRows.map((b) => [`${b.salBookCode}:${b.billNo}`, b]));

    type LedgerRow = {
      date: string;
      type: 'PK' | 'PFG' | 'SL' | 'SR';
      refNo: string;
      partyOrDesc: string;
      inQty: number;
      outQty: number;
      rate: number;
      runningQty: number;
    };
    const movements: LedgerRow[] = [];

    for (const p of packRows) {
      const pcs = p.cases * (im.unit > 0 ? im.unit : 1) + p.pcs;
      movements.push({
        date: p.packDate,
        type: 'PK',
        refNo: `PK-${p.packNo}`,
        partyOrDesc: `Packing (${p.cases}C ${p.pcs}P)`,
        inQty: pcs,
        outQty: 0,
        rate: 0,
        runningQty: 0,
      });
    }

    for (const pe of peRows) {
      const q = toNum(pe.qty);
      const pcs = (pe.units ?? '').toUpperCase().startsWith('C') ? q * (im.unit || 1) : q;
      movements.push({
        date: pe.vouDate,
        type: 'PFG',
        refNo: `PFG-${pe.vouNo}`,
        partyOrDesc: pe.partyName ?? 'FG Purchase',
        inQty: pcs,
        outQty: 0,
        rate: toNum(pe.rate),
        runningQty: 0,
      });
    }

    for (const si of salesItemRows) {
      const bill = billMap.get(`${si.salBookCode}:${si.billNo}`);
      if (!bill) continue;
      const pcs = si.cp === 'C' ? si.qty * (im.unit || 1) : si.qty;
      movements.push({
        date: bill.billDate,
        type: 'SL',
        refNo: `SB-${si.billNo}`,
        partyOrDesc: partyMap.get(bill.partyCode) ?? bill.name ?? `Party #${bill.partyCode}`,
        inQty: 0,
        outQty: pcs,
        rate: toNum(si.rate),
        runningQty: 0,
      });
    }

    for (const sr of retRows) {
      const pcs = sr.cp === 'C' ? sr.qty * (im.unit || 1) : sr.qty;
      movements.push({
        date: fromDate,
        type: 'SR',
        refNo: `SR-${sr.billNo}`,
        partyOrDesc: 'Sales Return',
        inQty: pcs,
        outQty: 0,
        rate: toNum(sr.rate),
        runningQty: 0,
      });
    }

    movements.sort((a, b) => a.date.localeCompare(b.date) || a.refNo.localeCompare(b.refNo));
    let running = im.opqty + im.opqty1;
    for (const m of movements) {
      running += m.inQty - m.outQty;
      m.runningQty = running;
    }

    return { item: im, openingQty: im.opqty + im.opqty1, movements, closingQty: running };
  }

  // Raw Material ledger
  const [mm] = await db
    .select()
    .from(schema.materialMasters)
    .where(
      and(
        eq(schema.materialMasters.companyId, ctx.companyId),
        eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
        eq(schema.materialMasters.itemCode, params.itemCode),
      ),
    )
    .limit(1);
  if (!mm) throw new Error(`Material item ${params.itemCode} not found.`);

  const [purRows, conRows] = await Promise.all([
    db
      .select({
        vouNo: schema.purchases.vouNo,
        vouDate: schema.purchases.vouDate,
        partyName: schema.purchases.partyName,
        qty: schema.purchaseItems.qty,
        rate: schema.purchaseItems.rate,
      })
      .from(schema.purchaseItems)
      .innerJoin(
        schema.purchases,
        and(
          eq(schema.purchases.companyId, schema.purchaseItems.companyId),
          eq(schema.purchases.fiscalYearId, schema.purchaseItems.fiscalYearId),
          eq(schema.purchases.vouNo, schema.purchaseItems.vouNo),
        ),
      )
      .where(
        and(
          eq(schema.purchaseItems.companyId, ctx.companyId),
          eq(schema.purchaseItems.fiscalYearId, ctx.fiscalYearId),
          eq(schema.purchaseItems.itemCode, params.itemCode),
          gte(schema.purchases.vouDate, fromDate),
          lte(schema.purchases.vouDate, toDate),
        ),
      ),
    db
      .select()
      .from(schema.consumptions)
      .where(
        and(
          eq(schema.consumptions.companyId, ctx.companyId),
          eq(schema.consumptions.fiscalYearId, ctx.fiscalYearId),
          eq(schema.consumptions.itemCode, params.itemCode),
          gte(schema.consumptions.conDate, fromDate),
          lte(schema.consumptions.conDate, toDate),
        ),
      ),
  ]);

  const movements = [
    ...purRows.map((p) => ({
      date: p.vouDate,
      type: 'PUR' as const,
      refNo: `PUR-${p.vouNo}`,
      partyOrDesc: p.partyName ?? 'Purchase',
      inQty: round4(toNum(p.qty)),
      outQty: 0,
      rate: toNum(p.rate),
      runningQty: 0,
    })),
    ...conRows.map((c) => ({
      date: c.conDate,
      type: 'CON' as const,
      refNo: `CON-${c.conNo}`,
      partyOrDesc: 'Production Consumption',
      inQty: 0,
      outQty: round4(toNum(c.qty)),
      rate: toNum(c.rate),
      runningQty: 0,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.refNo.localeCompare(b.refNo));

  let running = round4(toNum(mm.opqty) + toNum(mm.opqty1));
  const openingQty = running;
  for (const m of movements) {
    running = round4(running + m.inQty - m.outQty);
    m.runningQty = running;
  }

  return { item: mm, openingQty, movements, closingQty: running };
}
