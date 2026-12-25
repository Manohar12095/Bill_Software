import { metric } from '@vercel/functions';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { type AnalysisReportKey, runAnalysisReport } from '@/lib/services/analysis';
import { computeFinalAccounts } from '@/lib/services/final-accounts';
import { getOutstandingReport } from '@/lib/services/outstanding';
import {
  getFinishedGoodsStock,
  getItemMovementLedger,
  getRawMaterialStock,
} from '@/lib/services/stock';
import { getVatRegisterData } from '@/lib/services/vat-excel';

export async function GET(request: Request) {
  const startedAt = performance.now();
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') ?? 'stock_fg';
    const fromDate = searchParams.get('fromDate') ?? undefined;
    const toDate = searchParams.get('toDate') ?? undefined;
    const db = getDb();

    if (type === 'stock_fg') {
      const catCode = searchParams.get('catCode');
      const query = searchParams.get('q') ?? undefined;
      const rows = await getFinishedGoodsStock(ctx, {
        catCode: catCode ? Number(catCode) : undefined,
        query,
      });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json({ rows });
    }

    if (type === 'stock_raw') {
      const catCode = searchParams.get('catCode');
      const query = searchParams.get('q') ?? undefined;
      const rows = await getRawMaterialStock(ctx, {
        catCode: catCode ? Number(catCode) : undefined,
        query,
      });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json({ rows });
    }

    if (type === 'stock_ledger') {
      const itemKind = searchParams.get('itemKind') === 'raw' ? 'raw' : 'fg';
      const itemCode = Number(searchParams.get('itemCode'));
      if (!Number.isFinite(itemCode)) {
        return NextResponse.json({ error: 'itemCode is required' }, { status: 400 });
      }
      const res = await getItemMovementLedger(ctx, { itemKind, itemCode, fromDate, toDate });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json(res);
    }

    if (type === 'outstanding') {
      const partyCode = searchParams.get('partyCode');
      const areaCode = searchParams.get('areaCode');
      const includeSettled = searchParams.get('includeSettled') === 'true';
      const asOfDate = searchParams.get('asOfDate') ?? toDate;
      const res = await getOutstandingReport(ctx, {
        asOfDate,
        partyCode: partyCode ? Number(partyCode) : undefined,
        areaCode: areaCode ? Number(areaCode) : undefined,
        includeSettled,
      });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json(res);
    }

    if (type === 'final_accounts') {
      const clStkRaw = searchParams.get('closingStock');
      const res = await computeFinalAccounts(ctx, {
        fromDate,
        toDate,
        closingStockOverride: clStkRaw ? Number(clStkRaw) : undefined,
      });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json(res);
    }

    if (type === 'vat_register') {
      const res = await getVatRegisterData(ctx, { fromDate, toDate });
      metric('sparksoft.report.viewed', 1, { type });
      return NextResponse.json(res);
    }

    if (type === 'cform') {
      const rows = await db
        .select()
        .from(schema.salesBills)
        .where(
          and(
            eq(schema.salesBills.companyId, ctx.companyId),
            eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesBills.cstBill, 'Y'),
            fromDate ? gte(schema.salesBills.billDate, fromDate) : undefined,
            toDate ? lte(schema.salesBills.billDate, toDate) : undefined,
          ),
        )
        .orderBy(desc(schema.salesBills.billDate));
      return NextResponse.json({ rows });
    }

    if (type === 'form_xx') {
      const rows = await db
        .select()
        .from(schema.formXx)
        .where(
          and(
            eq(schema.formXx.companyId, ctx.companyId),
            eq(schema.formXx.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(desc(schema.formXx.date1));
      return NextResponse.json({ rows });
    }

    if (type === 'vat_journal') {
      const rows = await db
        .select()
        .from(schema.vatJournals)
        .where(
          and(
            eq(schema.vatJournals.companyId, ctx.companyId),
            eq(schema.vatJournals.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(desc(schema.vatJournals.vatDate));
      return NextResponse.json({ rows });
    }

    if (type === 'analysis') {
      const report = (searchParams.get('report') ?? 'customer_sales') as AnalysisReportKey;
      const res = await runAnalysisReport(ctx, report, { fromDate, toDate });
      metric('sparksoft.report.viewed', 1, { type: `analysis_${report}` });
      metric('sparksoft.report.duration_ms', Math.round(performance.now() - startedAt));
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: 'Unknown report type' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
