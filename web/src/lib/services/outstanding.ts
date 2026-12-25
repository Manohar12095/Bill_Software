import { and, asc, eq, lte } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { round2, toNum } from '@/lib/format';

export interface OutstandingBillRow {
  source: 'opening' | 'sales';
  id: number;
  billNo: number;
  billDate: string;
  partyCode: number;
  partyName: string;
  city: string;
  part: string;
  billAmt: number;
  recAmt: number;
  balanceAmt: number;
  ageDays: number;
  bucket: '0-30' | '31-60' | '61-90' | '90+';
}

export interface PartyOutstandingSummary {
  partyCode: number;
  partyName: string;
  city: string;
  areaCode: number;
  billCount: number;
  totalBillAmt: number;
  totalRecAmt: number;
  pendingBillwiseAmt: number;
  ledgerBalanceAmt: number;
  unreconciledDiff: number;
  maxAgeDays: number;
}

function calcAgeDays(billDate: string, asOfDate: string): number {
  const b = new Date(`${billDate.slice(0, 10)}T00:00:00Z`).getTime();
  const a = new Date(`${asOfDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(b) || !Number.isFinite(a)) return 0;
  return Math.max(0, Math.floor((a - b) / 86400000));
}

function ageBucket(days: number): OutstandingBillRow['bucket'] {
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

/**
 * Computes bill-wise pending invoices & ageing (`FrmOut`, `FrmAging`, `FrmAgewise`)
 * across `BillBreakup_Sales_Opening` + `Billbreakup_Sales`, cross-checked against `Master.tb_amount`.
 */
export async function getOutstandingReport(
  ctx: ActiveErpContext,
  options?: {
    asOfDate?: string;
    partyCode?: number;
    areaCode?: number;
    includeSettled?: boolean;
  },
) {
  const db = getDb();
  const asOfDate = options?.asOfDate ?? ctx.fiscalToDate;

  const [mastersRows, openingRows, salesRows] = await Promise.all([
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
      .from(schema.billBreakupSalesOpening)
      .where(
        and(
          eq(schema.billBreakupSalesOpening.companyId, ctx.companyId),
          eq(schema.billBreakupSalesOpening.fiscalYearId, ctx.fiscalYearId),
          options?.partyCode ? eq(schema.billBreakupSalesOpening.partyCode, options.partyCode) : undefined,
        ),
      )
      .orderBy(asc(schema.billBreakupSalesOpening.billDate), asc(schema.billBreakupSalesOpening.billNo)),
    db
      .select()
      .from(schema.billBreakupSales)
      .where(
        and(
          eq(schema.billBreakupSales.companyId, ctx.companyId),
          eq(schema.billBreakupSales.fiscalYearId, ctx.fiscalYearId),
          options?.partyCode ? eq(schema.billBreakupSales.partyCode, options.partyCode) : undefined,
        ),
      )
      .orderBy(asc(schema.billBreakupSales.billDate), asc(schema.billBreakupSales.billNo)),
  ]);

  const masterMap = new Map(mastersRows.map((m) => [m.code, m]));

  const combined = [
    ...openingRows.map((r) => ({ ...r, source: 'opening' as const })),
    ...salesRows.map((r) => ({ ...r, source: 'sales' as const })),
  ];

  const bills: OutstandingBillRow[] = [];
  const partyMap = new Map<number, PartyOutstandingSummary>();

  for (const b of combined) {
    const party = masterMap.get(b.partyCode);
    if (options?.areaCode && (party?.areaCode ?? 0) !== options.areaCode) continue;

    const billAmt = round2(toNum(b.billAmt));
    const recAmt = round2(toNum(b.recAmt));
    const balanceAmt = round2(billAmt - recAmt);
    if (!options?.includeSettled && Math.abs(balanceAmt) < 0.01) continue;

    const bDate = b.billDate ?? ctx.fiscalFromDate;
    const ageDays = calcAgeDays(bDate, asOfDate);

    bills.push({
      source: b.source,
      id: b.id,
      billNo: b.billNo,
      billDate: bDate,
      partyCode: b.partyCode,
      partyName: party?.name ?? `Party #${b.partyCode}`,
      city: party?.city ?? '',
      part: b.part ?? '',
      billAmt,
      recAmt,
      balanceAmt,
      ageDays,
      bucket: ageBucket(ageDays),
    });

    const existing = partyMap.get(b.partyCode) ?? {
      partyCode: b.partyCode,
      partyName: party?.name ?? `Party #${b.partyCode}`,
      city: party?.city ?? '',
      areaCode: party?.areaCode ?? 0,
      billCount: 0,
      totalBillAmt: 0,
      totalRecAmt: 0,
      pendingBillwiseAmt: 0,
      ledgerBalanceAmt: round2(toNum(party?.tbAmount)),
      unreconciledDiff: 0,
      maxAgeDays: 0,
    };

    existing.billCount += 1;
    existing.totalBillAmt = round2(existing.totalBillAmt + billAmt);
    existing.totalRecAmt = round2(existing.totalRecAmt + recAmt);
    existing.pendingBillwiseAmt = round2(existing.pendingBillwiseAmt + balanceAmt);
    existing.maxAgeDays = Math.max(existing.maxAgeDays, ageDays);
    existing.unreconciledDiff = round2(existing.ledgerBalanceAmt - existing.pendingBillwiseAmt);

    partyMap.set(b.partyCode, existing);
  }

  return {
    asOfDate,
    bills,
    parties: [...partyMap.values()].sort((a, b) => a.partyName.localeCompare(b.partyName)),
  };
}

/**
 * Compute Day-by-Day Party Ledger statement (`FrmLedPri`) with running balance and Dr/Cr.
 */
export async function getPartyLedger(
  ctx: ActiveErpContext,
  partyCode: number,
  fromDate?: string,
  toDate?: string,
) {
  const db = getDb();
  const fDate = fromDate ?? ctx.fiscalFromDate;
  const tDate = toDate ?? ctx.fiscalToDate;

  const [master] = await db
    .select()
    .from(schema.masters)
    .where(
      and(
        eq(schema.masters.companyId, ctx.companyId),
        eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
        eq(schema.masters.code, partyCode),
      ),
    )
    .limit(1);

  if (!master) {
    throw new Error(`Account code ${partyCode} not found.`);
  }

  const allEntries = await db
    .select()
    .from(schema.dayBook)
    .where(
      and(
        eq(schema.dayBook.companyId, ctx.companyId),
        eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
        eq(schema.dayBook.code, partyCode),
        lte(schema.dayBook.date1, tDate),
      ),
    )
    .orderBy(asc(schema.dayBook.date1), asc(schema.dayBook.recNo));

  let openingSigned = (master.opBalDc === 'C' ? -1 : 1) * toNum(master.opBal);
  const periodEntries: Array<{
    id: number;
    recNo: number;
    date1: string;
    type: string;
    vouNo: number;
    part: string;
    part1: string;
    debit: number;
    credit: number;
    runningBalance: number;
    dc: 'Dr' | 'Cr';
  }> = [];

  for (const row of allEntries) {
    const amt = round2(toNum(row.amount));
    const dr = row.dc === 'D' ? amt : 0;
    const cr = row.dc === 'C' ? amt : 0;
    if (row.date1 < fDate) {
      openingSigned = round2(openingSigned + dr - cr);
    } else {
      periodEntries.push({
        id: row.id,
        recNo: row.recNo,
        date1: row.date1,
        type: row.type,
        vouNo: row.vouNo,
        part: row.part ?? '',
        part1: row.part1 ?? '',
        debit: dr,
        credit: cr,
        runningBalance: 0,
        dc: 'Dr',
      });
    }
  }

  let running = round2(openingSigned);
  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of periodEntries) {
    running = round2(running + line.debit - line.credit);
    totalDebit = round2(totalDebit + line.debit);
    totalCredit = round2(totalCredit + line.credit);
    line.runningBalance = Math.abs(running);
    line.dc = running >= 0 ? 'Dr' : 'Cr';
  }

  return {
    master,
    fromDate: fDate,
    toDate: tDate,
    openingBalance: Math.abs(round2(openingSigned)),
    openingDc: openingSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
    totalDebit,
    totalCredit,
    closingBalance: Math.abs(running),
    closingDc: running >= 0 ? ('Dr' as const) : ('Cr' as const),
    entries: periodEntries,
  };
}
