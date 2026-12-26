import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { getPartyLedger } from '@/lib/services/outstanding';
import { saveCreditDebitNote, saveJournalVoucher } from '@/lib/services/posting';
import { dayBookEntrySchema, noteInputSchema } from '@/lib/validators';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const view = searchParams.get('view') ?? 'daybook';
    const fromDate = searchParams.get('fromDate') ?? ctx.fiscalFromDate;
    const toDate = searchParams.get('toDate') ?? ctx.fiscalToDate;
    const db = getDb();

    if (view === 'ledger') {
      const partyCode = Number(searchParams.get('partyCode'));
      if (!Number.isFinite(partyCode)) {
        return NextResponse.json({ error: 'partyCode is required' }, { status: 400 });
      }
      const ledger = await getPartyLedger(ctx, partyCode, fromDate, toDate);
      return NextResponse.json(ledger);
    }

    if (view === 'cashbook') {
      const rows = await db
        .select()
        .from(schema.dayTot)
        .where(
          and(
            eq(schema.dayTot.companyId, ctx.companyId),
            eq(schema.dayTot.fiscalYearId, ctx.fiscalYearId),
            gte(schema.dayTot.tdate, fromDate),
            lte(schema.dayTot.tdate, toDate),
          ),
        )
        .orderBy(asc(schema.dayTot.tdate));
      return NextResponse.json({ rows });
    }

    if (view === 'notes') {
      const [creditNotes, debitNotes] = await Promise.all([
        db
          .select()
          .from(schema.creditNotes)
          .where(
            and(
              eq(schema.creditNotes.companyId, ctx.companyId),
              eq(schema.creditNotes.fiscalYearId, ctx.fiscalYearId),
            ),
          )
          .orderBy(desc(schema.creditNotes.cnDate)),
        db
          .select()
          .from(schema.debitNotes)
          .where(
            and(
              eq(schema.debitNotes.companyId, ctx.companyId),
              eq(schema.debitNotes.fiscalYearId, ctx.fiscalYearId),
            ),
          )
          .orderBy(desc(schema.debitNotes.dnDate)),
      ]);
      return NextResponse.json({ creditNotes, debitNotes });
    }

    if (view === 'returns') {
      const [salesReturns, purchaseReturns] = await Promise.all([
        db
          .select()
          .from(schema.salesReturns)
          .where(
            and(
              eq(schema.salesReturns.companyId, ctx.companyId),
              eq(schema.salesReturns.fiscalYearId, ctx.fiscalYearId),
            ),
          )
          .orderBy(desc(schema.salesReturns.billDate)),
        db
          .select()
          .from(schema.purchaseReturns)
          .where(
            and(
              eq(schema.purchaseReturns.companyId, ctx.companyId),
              eq(schema.purchaseReturns.fiscalYearId, ctx.fiscalYearId),
            ),
          )
          .orderBy(desc(schema.purchaseReturns.billDate)),
      ]);
      return NextResponse.json({ salesReturns, purchaseReturns });
    }

    const typeFilter = searchParams.get('type');
    const rows = await db
      .select()
      .from(schema.dayBook)
      .where(
        and(
          eq(schema.dayBook.companyId, ctx.companyId),
          eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
          gte(schema.dayBook.date1, fromDate),
          lte(schema.dayBook.date1, toDate),
          typeFilter ? eq(schema.dayBook.type, typeFilter) : undefined,
        ),
      )
      .orderBy(desc(schema.dayBook.date1), desc(schema.dayBook.recNo))
      .limit(2000);

    return NextResponse.json({ rows });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const body = await request.json();
    if (body.kind === 'note') {
      const input = noteInputSchema.parse(body);
      const saved = await saveCreditDebitNote(ctx, input);
      return NextResponse.json(saved);
    }
    const input = dayBookEntrySchema.parse(body);
    const saved = await saveJournalVoucher(ctx, input);
    return NextResponse.json(saved);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
