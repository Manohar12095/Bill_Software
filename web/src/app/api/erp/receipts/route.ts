import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { getOutstandingReport } from '@/lib/services/outstanding';
import { saveReceiptVoucher } from '@/lib/services/posting';
import { receiptInputSchema } from '@/lib/validators';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const partyCode = searchParams.get('partyCode');
    const db = getDb();

    if (partyCode) {
      const open = await getOutstandingReport(ctx, { partyCode: Number(partyCode) });
      return NextResponse.json({ openBills: open.bills });
    }

    const rows = await db
      .select()
      .from(schema.receipts)
      .where(
        and(
          eq(schema.receipts.companyId, ctx.companyId),
          eq(schema.receipts.fiscalYearId, ctx.fiscalYearId),
        ),
      )
      .orderBy(desc(schema.receipts.recDate), desc(schema.receipts.recNo))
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
    const input = receiptInputSchema.parse(json);
    const saved = await saveReceiptVoucher(ctx, input);
    return NextResponse.json({ receipt: saved });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
