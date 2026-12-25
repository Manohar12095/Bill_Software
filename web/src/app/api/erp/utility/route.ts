import { metric } from '@vercel/functions';
import { and, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { rolloverFiscalYear } from '@/lib/services/final-accounts';
import { deleteFgRecord } from '@/lib/services/posting';

const utilityActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('rollover_fy'),
    newLabel: z.string().trim().min(4).max(20),
    newFromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    newToDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal('fg_delete'),
    kind: z.enum(['packing', 'fg_purchase']),
    targetNo: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('update_cl_stk'),
    amount: z.number().finite().nonnegative(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    part: z.string().trim().max(100).optional().default('Closing Stock Value'),
  }),
  z.object({
    action: z.literal('set_cform'),
    salBookCode: z.number().int().nonnegative(),
    billNo: z.number().int().positive(),
    formNo: z.string().trim().max(40),
    formDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }),
  z.object({
    action: z.literal('add_form_xx'),
    date1: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    formNo: z.string().trim().max(40),
    billNo: z.string().trim().max(40),
    billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    partyCode: z.number().int().nonnegative().default(0),
    part: z.string().trim().max(120).optional().default(''),
    qty: z.number().int().nonnegative().default(0),
    qtyUnit: z.string().trim().max(20).optional().default('DOZ'),
    amount: z.number().finite().nonnegative().default(0),
  }),
  z.object({
    action: z.literal('add_vat_journal'),
    vatDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    adjType: z.string().trim().max(60),
    part: z.string().trim().max(120).optional().default(''),
    part1: z.string().trim().max(120).optional().default(''),
    inAmt: z.number().finite().min(0).default(0),
    outAmt: z.number().finite().min(0).default(0),
  }),
]);

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const json = await request.json();
    const input = utilityActionSchema.parse(json);
    const db = getDb();

    if (input.action === 'rollover_fy') {
      const res = await rolloverFiscalYear(ctx, input);
      metric('sparksoft.utility.action', 1, { action: 'rollover_fy', outcome: 'success' });
      return NextResponse.json(res);
    }

    if (input.action === 'fg_delete') {
      const res = await deleteFgRecord(ctx, input.kind, input.targetNo);
      metric('sparksoft.utility.action', 1, { action: 'fg_delete', outcome: 'success' });
      return NextResponse.json(res);
    }

    if (input.action === 'update_cl_stk') {
      await db
        .delete(schema.clStk)
        .where(
          and(
            eq(schema.clStk.companyId, ctx.companyId),
            eq(schema.clStk.fiscalYearId, ctx.fiscalYearId),
          ),
        );
      const [row] = await db
        .insert(schema.clStk)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          code: 1,
          amount: String(input.amount),
          date: input.date,
          clDate1: input.date,
          part: input.part,
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (input.action === 'set_cform') {
      const [row] = await db
        .update(schema.salesBills)
        .set({
          formNo: input.formNo,
          formDate: input.formDate ?? null,
          issueDate: input.issueDate ?? null,
        })
        .where(
          and(
            eq(schema.salesBills.companyId, ctx.companyId),
            eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesBills.salBookCode, input.salBookCode),
            eq(schema.salesBills.billNo, input.billNo),
          ),
        )
        .returning();
      return NextResponse.json({ row });
    }

    if (input.action === 'add_form_xx') {
      const [maxRec] = await db
        .select({ m: sql<number>`COALESCE(MAX(${schema.formXx.recNo}), 0)::bigint` })
        .from(schema.formXx)
        .where(
          and(
            eq(schema.formXx.companyId, ctx.companyId),
            eq(schema.formXx.fiscalYearId, ctx.fiscalYearId),
          ),
        );
      const [row] = await db
        .insert(schema.formXx)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: Number(maxRec?.m ?? 0) + 1,
          date1: input.date1,
          formNo: input.formNo,
          billNo: input.billNo,
          billDate: input.billDate ?? null,
          partyCode: input.partyCode,
          part: input.part,
          qty: input.qty,
          qtyUnit: input.qtyUnit,
          amount: String(input.amount),
        })
        .returning();
      return NextResponse.json({ row });
    }

    const [maxVat] = await db
      .select({ m: sql<number>`COALESCE(MAX(${schema.vatJournals.vatNo}), 0)::bigint` })
      .from(schema.vatJournals)
      .where(
        and(
          eq(schema.vatJournals.companyId, ctx.companyId),
          eq(schema.vatJournals.fiscalYearId, ctx.fiscalYearId),
        ),
      );
    const [row] = await db
      .insert(schema.vatJournals)
      .values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        vatNo: Number(maxVat?.m ?? 0) + 1,
        vatDate: input.vatDate,
        adjType: input.adjType,
        part: input.part,
        part1: input.part1,
        inAmt: String(input.inAmt),
        outAmt: String(input.outAmt),
      })
      .returning();
    return NextResponse.json({ row });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
