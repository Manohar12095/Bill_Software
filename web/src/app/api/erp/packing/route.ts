import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import {
  deleteFgRecord,
  saveConsumptionEntry,
  savePackingEntry,
} from '@/lib/services/posting';
import { consumptionInputSchema, packingInputSchema } from '@/lib/validators';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get('kind') ?? 'packing';
    const db = getDb();

    if (kind === 'consumption') {
      const rows = await db
        .select()
        .from(schema.consumptions)
        .where(
          and(
            eq(schema.consumptions.companyId, ctx.companyId),
            eq(schema.consumptions.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(desc(schema.consumptions.conDate), desc(schema.consumptions.conNo))
        .limit(1000);
      return NextResponse.json({ rows });
    }

    const rows = await db
      .select()
      .from(schema.packings)
      .where(
        and(
          eq(schema.packings.companyId, ctx.companyId),
          eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
        ),
      )
      .orderBy(desc(schema.packings.packDate), desc(schema.packings.packNo))
      .limit(1000);
    return NextResponse.json({ rows });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const body = await request.json();
    if (body.kind === 'consumption') {
      const input = consumptionInputSchema.parse(body);
      const saved = await saveConsumptionEntry(ctx, input);
      return NextResponse.json(saved);
    }
    const input = packingInputSchema.parse(body);
    const saved = await savePackingEntry(ctx, input);
    return NextResponse.json(saved);
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const packNo = Number(searchParams.get('packNo'));
    if (!Number.isFinite(packNo)) {
      return NextResponse.json({ error: 'packNo is required' }, { status: 400 });
    }
    const res = await deleteFgRecord(ctx, 'packing', packNo);
    return NextResponse.json(res);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
