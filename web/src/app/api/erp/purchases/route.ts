import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { deleteFgRecord, savePurchaseVoucher } from '@/lib/services/posting';
import { purchaseBillInputSchema } from '@/lib/validators';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get('kind') === 'fg' ? 'fg' : 'raw';
    const db = getDb();

    if (kind === 'fg') {
      const rows = await db
        .select()
        .from(schema.purchaseEnt)
        .where(
          and(
            eq(schema.purchaseEnt.companyId, ctx.companyId),
            eq(schema.purchaseEnt.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(desc(schema.purchaseEnt.vouDate), desc(schema.purchaseEnt.vouNo))
        .limit(200);
      return NextResponse.json({ rows });
    }

    const rows = await db
      .select()
      .from(schema.purchases)
      .where(
        and(
          eq(schema.purchases.companyId, ctx.companyId),
          eq(schema.purchases.fiscalYearId, ctx.fiscalYearId),
        ),
      )
      .orderBy(desc(schema.purchases.vouDate), desc(schema.purchases.vouNo))
      .limit(200);
    return NextResponse.json({ rows });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const json = await request.json();
    const input = purchaseBillInputSchema.parse(json);
    const saved = await savePurchaseVoucher(ctx, input);
    return NextResponse.json(saved);
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get('kind');
    const vouNo = Number(searchParams.get('vouNo'));
    if (kind !== 'fg' || !Number.isFinite(vouNo)) {
      return NextResponse.json({ error: 'Only FG purchase delete supported here' }, { status: 400 });
    }
    const res = await deleteFgRecord(ctx, 'fg_purchase', vouNo);
    return NextResponse.json(res);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
