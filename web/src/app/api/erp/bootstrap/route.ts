import { metric } from '@vercel/functions';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { round2, toNum } from '@/lib/format';

export async function GET() {
  const startedAt = performance.now();
  try {
    const ctx = await requireApiErpContext();
    const db = getDb();
    const scopeFilter = (tbl: { companyId: unknown; fiscalYearId: unknown }) =>
      and(
        eq(tbl.companyId as typeof schema.masters.companyId, ctx.companyId),
        eq(tbl.fiscalYearId as typeof schema.masters.fiscalYearId, ctx.fiscalYearId),
      );

    const [
      companyRows,
      fiscalYears,
      masterGroups,
      subGroups,
      areas,
      categories,
      masters,
      items,
      materials,
      salesTaxes,
      purchaseTaxes,
      salesBooks,
      commodities,
      narrations,
      salesStats,
      receiptStats,
      paymentStats,
      latestDayTot,
    ] = await Promise.all([
      db.select().from(schema.companies).where(eq(schema.companies.id, ctx.companyId)).limit(1),
      db.select().from(schema.fiscalYears).where(eq(schema.fiscalYears.companyId, ctx.companyId)).orderBy(asc(schema.fiscalYears.fromDate)),
      db.select().from(schema.masterGroups).where(scopeFilter(schema.masterGroups)).orderBy(asc(schema.masterGroups.groupCode)),
      db.select().from(schema.subGroups).where(scopeFilter(schema.subGroups)).orderBy(asc(schema.subGroups.subGroupCode)),
      db.select().from(schema.areaMasters).where(scopeFilter(schema.areaMasters)).orderBy(asc(schema.areaMasters.areaName)),
      db.select().from(schema.categories).where(scopeFilter(schema.categories)).orderBy(asc(schema.categories.catName)),
      db.select().from(schema.masters).where(scopeFilter(schema.masters)).orderBy(asc(schema.masters.name)),
      db.select().from(schema.itemMasters).where(scopeFilter(schema.itemMasters)).orderBy(asc(schema.itemMasters.itemName)),
      db.select().from(schema.materialMasters).where(scopeFilter(schema.materialMasters)).orderBy(asc(schema.materialMasters.itemName)),
      db.select().from(schema.salesTaxes).where(scopeFilter(schema.salesTaxes)).orderBy(asc(schema.salesTaxes.code)),
      db.select().from(schema.purchaseTaxes).where(scopeFilter(schema.purchaseTaxes)).orderBy(asc(schema.purchaseTaxes.code)),
      db.select().from(schema.salesBooks).where(scopeFilter(schema.salesBooks)).orderBy(asc(schema.salesBooks.salBookCode)),
      db.select().from(schema.commodityCodes).where(scopeFilter(schema.commodityCodes)).orderBy(asc(schema.commodityCodes.comName)),
      db.select().from(schema.narrations).where(scopeFilter(schema.narrations)).orderBy(asc(schema.narrations.narrName)),
      db
        .select({
          count: sql<number>`count(*)::int`,
          totalAmt: sql<string>`COALESCE(SUM(${schema.salesBills.billAmt}), 0)`,
        })
        .from(schema.salesBills)
        .where(scopeFilter(schema.salesBills)),
      db
        .select({
          count: sql<number>`count(*)::int`,
          totalAmt: sql<string>`COALESCE(SUM(CASE WHEN ${schema.receipts.cancel} <> 'Y' THEN ${schema.receipts.amount} ELSE 0 END), 0)`,
        })
        .from(schema.receipts)
        .where(scopeFilter(schema.receipts)),
      db
        .select({
          count: sql<number>`count(*)::int`,
          totalAmt: sql<string>`COALESCE(SUM(${schema.payments.amount}), 0)`,
        })
        .from(schema.payments)
        .where(scopeFilter(schema.payments)),
      db
        .select()
        .from(schema.dayTot)
        .where(scopeFilter(schema.dayTot))
        .orderBy(desc(schema.dayTot.tdate))
        .limit(1),
    ]);

    const debtorOutstanding = round2(
      masters
        .filter((m) => m.subGroupCode === 10 && toNum(m.tbAmount) > 0)
        .reduce((s, m) => s + toNum(m.tbAmount), 0),
    );

    metric('sparksoft.bootstrap.loaded', 1, { outcome: 'success' });
    metric('sparksoft.bootstrap.duration_ms', Math.round(performance.now() - startedAt));

    return NextResponse.json({
      ctx,
      company: companyRows[0] ?? null,
      fiscalYears,
      masterGroups,
      subGroups,
      areas,
      categories,
      masters,
      items,
      materials,
      salesTaxes,
      purchaseTaxes,
      salesBooks,
      commodities,
      narrations,
      kpis: {
        salesBillCount: salesStats[0]?.count ?? 0,
        salesTotal: round2(toNum(salesStats[0]?.totalAmt)),
        receiptCount: receiptStats[0]?.count ?? 0,
        receiptsTotal: round2(toNum(receiptStats[0]?.totalAmt)),
        paymentCount: paymentStats[0]?.count ?? 0,
        paymentsTotal: round2(toNum(paymentStats[0]?.totalAmt)),
        cashInHand: round2(toNum(latestDayTot[0]?.clCash)),
        debtorOutstanding,
        itemCount: items.length,
        materialCount: materials.length,
        partyCount: masters.length,
      },
    });
  } catch (err) {
    metric('sparksoft.bootstrap.loaded', 1, { outcome: 'error' });
    return apiErrorResponse(err);
  }
}
