import { and, asc, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { toNum } from '@/lib/format';
import { computePhysicalPieces } from '@/lib/services/calculations';
import { formatSalesBillText } from '@/lib/services/print-format';
import { recalcDayTotFromDate, saveSalesBill, syncMasterLedgerBalances } from '@/lib/services/posting';
import { salesBillInputSchema } from '@/lib/validators';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const billNo = searchParams.get('billNo');
    const salBookCode = Number(searchParams.get('salBookCode') ?? '0');
    const db = getDb();

    if (billNo) {
      const bNo = Number(billNo);
      const [bill] = await db
        .select()
        .from(schema.salesBills)
        .where(
          and(
            eq(schema.salesBills.companyId, ctx.companyId),
            eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesBills.billNo, bNo),
            searchParams.has('salBookCode') ? eq(schema.salesBills.salBookCode, salBookCode) : undefined,
          ),
        )
        .limit(1);

      if (!bill) {
        return NextResponse.json({ error: 'Sales bill not found' }, { status: 404 });
      }

      const [lines, party, itemList, company] = await Promise.all([
        db
          .select()
          .from(schema.salesItems)
          .where(
            and(
              eq(schema.salesItems.companyId, ctx.companyId),
              eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
              eq(schema.salesItems.salBookCode, bill.salBookCode),
              eq(schema.salesItems.billNo, bill.billNo),
            ),
          )
          .orderBy(asc(schema.salesItems.recNo)),
        db
          .select()
          .from(schema.masters)
          .where(
            and(
              eq(schema.masters.companyId, ctx.companyId),
              eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
              eq(schema.masters.code, bill.partyCode),
            ),
          )
          .limit(1),
        db
          .select()
          .from(schema.itemMasters)
          .where(
            and(
              eq(schema.itemMasters.companyId, ctx.companyId),
              eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        db.select().from(schema.companies).where(eq(schema.companies.id, ctx.companyId)).limit(1),
      ]);

      const itemMap = new Map(itemList.map((i) => [i.itemCode, i]));
      const printable = formatSalesBillText({
        companyName: company[0]?.companyName ?? ctx.companyName,
        companyAddr: [company[0]?.address1, company[0]?.city].filter(Boolean).join(', '),
        tinNo: company[0]?.rcNo ?? undefined,
        billNo: bill.billNo,
        billPrefix: bill.billPrefix ?? '',
        billDate: bill.billDate,
        partyName: party[0]?.name || bill.name || `Party #${bill.partyCode}`,
        partyAddr: [party[0]?.address1, party[0]?.city].filter(Boolean).join(', '),
        partyTin: bill.tinNo || party[0]?.tinNo || undefined,
        mode: bill.mode,
        cstBill: bill.cstBill,
        lines: lines.map((l, idx) => ({
          sNo: idx + 1,
          partNo: l.partNo || itemMap.get(l.itemCode)?.partNo || '',
          itemName: itemMap.get(l.itemCode)?.itemName || `Item #${l.itemCode}`,
          cp: l.cp,
          qty: l.qty,
          rate: toNum(l.rate),
          amount: toNum(l.amount),
        })),
        total: toNum(bill.total),
        disr: toNum(bill.disr),
        disAmt: toNum(bill.disAmt),
        packing: toNum(bill.packing),
        stPer: toNum(bill.stPer),
        stAmt: toNum(bill.stAmt),
        scPer: toNum(bill.scPer),
        scAmt: toNum(bill.scAmt),
        frgt: toNum(bill.frgt),
        rndo: toNum(bill.rndo),
        billAmt: toNum(bill.billAmt),
      });

      return NextResponse.json({ bill, items: lines, printable });
    }

    const rows = await db
      .select()
      .from(schema.salesBills)
      .where(
        and(
          eq(schema.salesBills.companyId, ctx.companyId),
          eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
        ),
      )
      .orderBy(desc(schema.salesBills.billDate), desc(schema.salesBills.billNo))
      .limit(1000);

    return NextResponse.json({ rows });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const json = await request.json();
    const input = salesBillInputSchema.parse(json);
    const saved = await saveSalesBill(ctx, input);
    return NextResponse.json(saved);
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const billNo = Number(searchParams.get('billNo'));
    const salBookCode = Number(searchParams.get('salBookCode') ?? '0');
    if (!Number.isFinite(billNo)) {
      return NextResponse.json({ error: 'billNo is required' }, { status: 400 });
    }
    const db = getDb();

    await db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(schema.salesBills)
        .where(
          and(
            eq(schema.salesBills.companyId, ctx.companyId),
            eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesBills.salBookCode, salBookCode),
            eq(schema.salesBills.billNo, billNo),
          ),
        )
        .limit(1);
      if (!bill) return;

      const items = await tx
        .select()
        .from(schema.salesItems)
        .where(
          and(
            eq(schema.salesItems.companyId, ctx.companyId),
            eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesItems.salBookCode, salBookCode),
            eq(schema.salesItems.billNo, billNo),
          ),
        );

      for (const l of items) {
        const [im] = await tx
          .select()
          .from(schema.itemMasters)
          .where(
            and(
              eq(schema.itemMasters.companyId, ctx.companyId),
              eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
              eq(schema.itemMasters.itemCode, l.itemCode),
            ),
          )
          .limit(1);
        if (im) {
          const pcs = computePhysicalPieces(l.qty, l.cp === 'P' ? 'P' : 'C', im.unit);
          await tx
            .update(schema.itemMasters)
            .set({ slqty: Math.max(0, im.slqty - pcs) })
            .where(eq(schema.itemMasters.id, im.id));
        }
      }

      await tx
        .delete(schema.salesItems)
        .where(
          and(
            eq(schema.salesItems.companyId, ctx.companyId),
            eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesItems.salBookCode, salBookCode),
            eq(schema.salesItems.billNo, billNo),
          ),
        );
      await tx
        .delete(schema.billBreakupSales)
        .where(
          and(
            eq(schema.billBreakupSales.companyId, ctx.companyId),
            eq(schema.billBreakupSales.fiscalYearId, ctx.fiscalYearId),
            eq(schema.billBreakupSales.billNo, billNo),
          ),
        );
      await tx
        .delete(schema.dayBook)
        .where(
          and(
            eq(schema.dayBook.companyId, ctx.companyId),
            eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
            eq(schema.dayBook.type, 'SAL'),
            eq(schema.dayBook.vouNo, billNo),
          ),
        );
      await tx.delete(schema.salesBills).where(eq(schema.salesBills.id, bill.id));

      await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
        bill.partyCode,
        bill.salesCode,
      ]);
      await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, bill.billDate);
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
