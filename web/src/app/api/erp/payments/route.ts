import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { savePaymentVoucher } from '@/lib/services/posting';
import { paymentInputSchema } from '@/lib/validators';

export async function GET() {
  try {
    const ctx = await requireApiErpContext();
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.payments)
      .where(
        and(
          eq(schema.payments.companyId, ctx.companyId),
          eq(schema.payments.fiscalYearId, ctx.fiscalYearId),
        ),
      )
      .orderBy(desc(schema.payments.payDate), desc(schema.payments.id))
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
    const input = paymentInputSchema.parse(json);
    const saved = await savePaymentVoucher(ctx, input);
    return NextResponse.json({ payment: saved });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
