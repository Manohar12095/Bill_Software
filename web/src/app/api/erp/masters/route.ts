import { metric } from '@vercel/functions';
import { and, asc, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, schema } from '@/db';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import {
  itemMasterSchema,
  masterAccountSchema,
  materialMasterSchema,
} from '@/lib/validators';

const simpleDictSchema = z.object({
  entity: z.enum([
    'areas',
    'categories',
    'commodities',
    'narrations',
    'sales_taxes',
    'purchase_taxes',
    'sales_books',
    'company',
  ]),
  data: z.record(z.string(), z.unknown()),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const entity = searchParams.get('entity') ?? 'accounts';
    const db = getDb();

    if (entity === 'accounts') {
      const rows = await db
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.masters.name));
      return NextResponse.json({ rows });
    }
    if (entity === 'items') {
      const rows = await db
        .select()
        .from(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.itemMasters.itemName));
      return NextResponse.json({ rows });
    }
    if (entity === 'materials') {
      const rows = await db
        .select()
        .from(schema.materialMasters)
        .where(
          and(
            eq(schema.materialMasters.companyId, ctx.companyId),
            eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.materialMasters.itemName));
      return NextResponse.json({ rows });
    }

    return NextResponse.json({ error: 'Unknown master entity' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const body = await request.json();
    const entity = String(body.entity ?? 'accounts');
    const db = getDb();

    if (entity === 'accounts') {
      const input = masterAccountSchema.parse(body.data ?? body);
      let code = input.code;
      if (!code) {
        const [maxRow] = await db
          .select({ maxCode: sql<number>`COALESCE(MAX(${schema.masters.code}), 0)::bigint` })
          .from(schema.masters)
          .where(
            and(
              eq(schema.masters.companyId, ctx.companyId),
              eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
            ),
          );
        code = Number(maxRow?.maxCode ?? 0) + 1;
      }

      const signedOp = (input.opBalDc === 'C' ? -1 : 1) * input.opBal;
      const [row] = await db
        .insert(schema.masters)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          code,
          name: input.name,
          address1: input.address1,
          address2: input.address2,
          address3: input.address3,
          city: input.city,
          state: input.state,
          pin: input.pin,
          groupCode: input.groupCode ?? null,
          subGroupCode: input.subGroupCode ?? null,
          areaCode: input.areaCode ?? 0,
          lorry: input.lorry,
          rcNo: input.rcNo,
          cstNo: input.cstNo,
          tinNo: input.tinNo,
          phoneOff: input.phoneOff,
          phoneRes: input.phoneRes,
          phoneFac: input.phoneFac,
          email: input.email,
          fax: input.fax,
          opBal: String(input.opBal),
          opBalDc: input.opBalDc,
          tbAmount: String(signedOp),
          clAmount: String(signedOp),
          balAmount: String(signedOp),
          dosCode: input.dosCode,
          updCode: input.updCode ?? 0,
          groupFlag: input.groupFlag,
        })
        .onConflictDoUpdate({
          target: [schema.masters.companyId, schema.masters.fiscalYearId, schema.masters.code],
          set: {
            name: input.name,
            address1: input.address1,
            address2: input.address2,
            address3: input.address3,
            city: input.city,
            state: input.state,
            pin: input.pin,
            groupCode: input.groupCode ?? null,
            subGroupCode: input.subGroupCode ?? null,
            areaCode: input.areaCode ?? 0,
            lorry: input.lorry,
            rcNo: input.rcNo,
            cstNo: input.cstNo,
            tinNo: input.tinNo,
            phoneOff: input.phoneOff,
            phoneRes: input.phoneRes,
            phoneFac: input.phoneFac,
            email: input.email,
            fax: input.fax,
            opBal: String(input.opBal),
            opBalDc: input.opBalDc,
          },
        })
        .returning();

      metric('sparksoft.master.saved', 1, { entity: 'accounts', outcome: 'success' });
      return NextResponse.json({ row });
    }

    if (entity === 'items') {
      const input = itemMasterSchema.parse(body.data ?? body);
      let itemCode = input.itemCode;
      if (!itemCode) {
        const [maxRow] = await db
          .select({ maxCode: sql<number>`COALESCE(MAX(${schema.itemMasters.itemCode}), 0)::bigint` })
          .from(schema.itemMasters)
          .where(
            and(
              eq(schema.itemMasters.companyId, ctx.companyId),
              eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          );
        itemCode = Number(maxRow?.maxCode ?? 0) + 1;
      }

      const [row] = await db
        .insert(schema.itemMasters)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          itemCode,
          itemName: input.itemName,
          unit: input.unit,
          bags: input.bags,
          box: input.box,
          catCode: input.catCode,
          opqty: input.opqty,
          opqty1: input.opqty1,
          kgs: input.kgs,
          charity: String(input.charity),
          piece: input.piece,
          unitName: input.unitName,
          partNo: input.partNo,
          salRate: String(input.salRate),
          xrate: String(input.xrate),
          lock: input.lock,
        })
        .onConflictDoUpdate({
          target: [schema.itemMasters.companyId, schema.itemMasters.fiscalYearId, schema.itemMasters.itemCode],
          set: {
            itemName: input.itemName,
            unit: input.unit,
            bags: input.bags,
            box: input.box,
            catCode: input.catCode,
            opqty: input.opqty,
            opqty1: input.opqty1,
            kgs: input.kgs,
            charity: String(input.charity),
            piece: input.piece,
            unitName: input.unitName,
            partNo: input.partNo,
            salRate: String(input.salRate),
            xrate: String(input.xrate),
            lock: input.lock,
          },
        })
        .returning();

      metric('sparksoft.master.saved', 1, { entity: 'items', outcome: 'success' });
      return NextResponse.json({ row });
    }

    if (entity === 'materials') {
      const input = materialMasterSchema.parse(body.data ?? body);
      let itemCode = input.itemCode;
      if (!itemCode) {
        const [maxRow] = await db
          .select({ maxCode: sql<number>`COALESCE(MAX(${schema.materialMasters.itemCode}), 0)::bigint` })
          .from(schema.materialMasters)
          .where(
            and(
              eq(schema.materialMasters.companyId, ctx.companyId),
              eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          );
        itemCode = Number(maxRow?.maxCode ?? 0) + 1;
      }

      const [row] = await db
        .insert(schema.materialMasters)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          itemCode,
          itemName: input.itemName,
          bags: input.bags,
          box: input.box,
          catCode: input.catCode,
          opqty: String(input.opqty),
          opqty1: String(input.opqty1),
          kgs: String(input.kgs),
          charity: String(input.charity),
        })
        .onConflictDoUpdate({
          target: [schema.materialMasters.companyId, schema.materialMasters.fiscalYearId, schema.materialMasters.itemCode],
          set: {
            itemName: input.itemName,
            bags: input.bags,
            box: input.box,
            catCode: input.catCode,
            opqty: String(input.opqty),
            opqty1: String(input.opqty1),
            kgs: String(input.kgs),
            charity: String(input.charity),
          },
        })
        .returning();

      metric('sparksoft.master.saved', 1, { entity: 'materials', outcome: 'success' });
      return NextResponse.json({ row });
    }

    const parsed = simpleDictSchema.parse(body);
    const d = parsed.data;
    const scope = { companyId: ctx.companyId, fiscalYearId: ctx.fiscalYearId };

    if (parsed.entity === 'areas') {
      const code = Number(d.areaCode || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.areaMasters)
        .values({ ...scope, areaCode: code, areaName: String(d.areaName ?? '').trim() })
        .onConflictDoUpdate({
          target: [schema.areaMasters.companyId, schema.areaMasters.fiscalYearId, schema.areaMasters.areaCode],
          set: { areaName: String(d.areaName ?? '').trim() },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'categories') {
      const code = Number(d.catCode || 0) || Date.now() % 100000;
      const kind = String(d.kind ?? 'general');
      const [row] = await db
        .insert(schema.categories)
        .values({ ...scope, kind, catCode: code, catName: String(d.catName ?? '').trim() })
        .onConflictDoUpdate({
          target: [
            schema.categories.companyId,
            schema.categories.fiscalYearId,
            schema.categories.kind,
            schema.categories.catCode,
          ],
          set: { catName: String(d.catName ?? '').trim() },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'commodities') {
      const code = Number(d.comCode || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.commodityCodes)
        .values({
          ...scope,
          comCode: code,
          comName: String(d.comName ?? '').trim(),
          taxCode: Number(d.taxCode || 0),
        })
        .onConflictDoUpdate({
          target: [
            schema.commodityCodes.companyId,
            schema.commodityCodes.fiscalYearId,
            schema.commodityCodes.comCode,
          ],
          set: { comName: String(d.comName ?? '').trim(), taxCode: Number(d.taxCode || 0) },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'narrations') {
      const code = Number(d.narrCode || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.narrations)
        .values({ ...scope, narrCode: code, narrName: String(d.narrName ?? '').trim() })
        .onConflictDoUpdate({
          target: [
            schema.narrations.companyId,
            schema.narrations.fiscalYearId,
            schema.narrations.narrCode,
          ],
          set: { narrName: String(d.narrName ?? '').trim() },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'sales_taxes') {
      const code = Number(d.code || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.salesTaxes)
        .values({
          ...scope,
          code,
          taxType: String(d.taxType ?? '').trim(),
          taxPer: String(Number(d.taxPer || 0)),
          salesCode: Number(d.salesCode || 0),
          salesTaxCode: Number(d.salesTaxCode || 0),
          scPer: String(Number(d.scPer || 0)),
          scCode: Number(d.scCode || 0),
          abbv: String(d.abbv ?? ''),
          taxSett: Number(d.taxSett || 1),
          forms: String(d.forms ?? ''),
        })
        .onConflictDoUpdate({
          target: [schema.salesTaxes.companyId, schema.salesTaxes.fiscalYearId, schema.salesTaxes.code],
          set: {
            taxType: String(d.taxType ?? '').trim(),
            taxPer: String(Number(d.taxPer || 0)),
            salesCode: Number(d.salesCode || 0),
            salesTaxCode: Number(d.salesTaxCode || 0),
            scPer: String(Number(d.scPer || 0)),
            taxSett: Number(d.taxSett || 1),
          },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'purchase_taxes') {
      const code = Number(d.code || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.purchaseTaxes)
        .values({
          ...scope,
          code,
          taxType: String(d.taxType ?? '').trim(),
          taxPer: String(Number(d.taxPer || 0)),
          purCode: Number(d.purCode || 0),
          purTaxCode: Number(d.purTaxCode || 0),
          scPer: String(Number(d.scPer || 0)),
          scCode: Number(d.scCode || 0),
          abbv: String(d.abbv ?? ''),
          taxSett: Number(d.taxSett || 1),
          forms: String(d.forms ?? ''),
        })
        .onConflictDoUpdate({
          target: [schema.purchaseTaxes.companyId, schema.purchaseTaxes.fiscalYearId, schema.purchaseTaxes.code],
          set: {
            taxType: String(d.taxType ?? '').trim(),
            taxPer: String(Number(d.taxPer || 0)),
            purCode: Number(d.purCode || 0),
            purTaxCode: Number(d.purTaxCode || 0),
            scPer: String(Number(d.scPer || 0)),
            taxSett: Number(d.taxSett || 1),
          },
        })
        .returning();
      return NextResponse.json({ row });
    }

    if (parsed.entity === 'sales_books') {
      const code = Number(d.salBookCode || 0) || Date.now() % 100000;
      const [row] = await db
        .insert(schema.salesBooks)
        .values({
          ...scope,
          salBookCode: code,
          salBookName: String(d.salBookName ?? '').trim(),
          prefix: String(d.prefix ?? ''),
        })
        .onConflictDoUpdate({
          target: [
            schema.salesBooks.companyId,
            schema.salesBooks.fiscalYearId,
            schema.salesBooks.salBookCode,
          ],
          set: {
            salBookName: String(d.salBookName ?? '').trim(),
            prefix: String(d.prefix ?? ''),
          },
        })
        .returning();
      return NextResponse.json({ row });
    }

    // company profile edit
    const [row] = await db
      .update(schema.companies)
      .set({
        companyName: String(d.companyName ?? ctx.companyName),
        address1: String(d.address1 ?? ''),
        address2: String(d.address2 ?? ''),
        address3: String(d.address3 ?? ''),
        city: String(d.city ?? ''),
        rcNo: String(d.rcNo ?? ''),
        cstNo: String(d.cstNo ?? ''),
        itNo: String(d.itNo ?? ''),
        phone: String(d.phone ?? ''),
        email: String(d.email ?? ''),
        updatedAt: new Date(),
      })
      .where(eq(schema.companies.id, ctx.companyId))
      .returning();
    return NextResponse.json({ row });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const entity = searchParams.get('entity');
    const code = Number(searchParams.get('code'));
    if (!entity || !Number.isFinite(code)) {
      return NextResponse.json({ error: 'entity and code are required' }, { status: 400 });
    }
    const db = getDb();

    if (entity === 'accounts') {
      await db
        .delete(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.masters.code, code),
          ),
        );
    } else if (entity === 'items') {
      await db
        .delete(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.itemMasters.itemCode, code),
          ),
        );
    } else if (entity === 'materials') {
      await db
        .delete(schema.materialMasters)
        .where(
          and(
            eq(schema.materialMasters.companyId, ctx.companyId),
            eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.materialMasters.itemCode, code),
          ),
        );
    }
    metric('sparksoft.master.deleted', 1, { entity, outcome: 'success' });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
