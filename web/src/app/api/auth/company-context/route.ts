import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { and, asc, eq, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, schema } from '@/db';
import {
  COMPANY_COOKIE,
  EST_FLAG_COOKIE,
  FISCAL_YEAR_COOKIE,
  getAuthenticatedUser,
  hashCompanyPassword,
  resolveErpContext,
  verifyCompanyMembership,
} from '@/lib/auth/session-context';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('select'),
    companyId: z.number().int().positive(),
    fiscalYearId: z.number().int().positive(),
    estFlag: z.enum(['Y', 'N']).default('Y'),
  }),
  z.object({
    action: z.literal('claim'),
    companyId: z.number().int().positive(),
    password: z.string().max(40).default(''),
    estFlag: z.enum(['Y', 'N']).default('Y'),
  }),
  z.object({
    action: z.literal('create'),
    companyName: z.string().trim().min(2).max(120),
    city: z.string().trim().max(60).optional().default(''),
    accountYear: z.string().trim().min(4).max(20).default('2025-2026'),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2025-04-01'),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2026-03-31'),
    estFlag: z.enum(['Y', 'N']).default('Y'),
  }),
]);

async function setErpCookies(companyId: number, fiscalYearId: number, estFlag: 'Y' | 'N') {
  const cookieStore = await cookies();
  const opts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  };
  cookieStore.set(COMPANY_COOKIE, String(companyId), opts);
  cookieStore.set(FISCAL_YEAR_COOKIE, String(fiscalYearId), opts);
  cookieStore.set(EST_FLAG_COOKIE, estFlag, opts);
}

export async function GET() {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const db = getDb();
  const memberships = await db
    .select({
      companyId: schema.companies.id,
      companyName: schema.companies.companyName,
      city: schema.companies.city,
      accountYear: schema.companies.accountYear,
      estFlag: schema.companies.estFlag,
      role: schema.companyMembers.role,
    })
    .from(schema.companyMembers)
    .innerJoin(schema.companies, eq(schema.companies.id, schema.companyMembers.companyId))
    .where(eq(schema.companyMembers.userId, authUser.userId))
    .orderBy(asc(schema.companies.id));

  const companyIds = memberships.map((m) => m.companyId);
  const fiscalYears =
    companyIds.length > 0
      ? await db
          .select()
          .from(schema.fiscalYears)
          .orderBy(asc(schema.fiscalYears.fromDate))
      : [];

  const claimableCompanies = await db
    .select({
      id: schema.companies.id,
      companyName: schema.companies.companyName,
      city: schema.companies.city,
      accountYear: schema.companies.accountYear,
      hasPassword: sql<boolean>`(${schema.companies.passwordHash} IS NOT NULL AND ${schema.companies.passwordHash} <> '')`,
    })
    .from(schema.companies)
    .where(
      sql`NOT EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = ${schema.companies.id})`,
    )
    .orderBy(asc(schema.companies.id));

  const active = await resolveErpContext();

  return NextResponse.json({
    user: authUser,
    active,
    companies: memberships.map((m) => ({
      ...m,
      fiscalYears: fiscalYears.filter((fy) => fy.companyId === m.companyId),
    })),
    claimableCompanies,
  });
}

export async function POST(request: Request) {
  const startedAt = performance.now();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let parsedBody: z.infer<typeof actionSchema>;
  try {
    const json = await request.json();
    parsedBody = actionSchema.parse(json);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid request payload' },
      { status: 400 },
    );
  }

  const db = getDb();

  try {
    if (parsedBody.action === 'select') {
      const membership = await verifyCompanyMembership(authUser.userId, parsedBody.companyId);
      if (!membership) {
        return NextResponse.json({ error: 'Forbidden company access' }, { status: 403 });
      }
      const [fy] = await db
        .select()
        .from(schema.fiscalYears)
        .where(
          and(
            eq(schema.fiscalYears.id, parsedBody.fiscalYearId),
            eq(schema.fiscalYears.companyId, parsedBody.companyId),
          ),
        )
        .limit(1);
      if (!fy) {
        return NextResponse.json({ error: 'Fiscal year not found for company' }, { status: 404 });
      }

      await setErpCookies(parsedBody.companyId, fy.id, parsedBody.estFlag);
      metric('sparksoft.company_context.action', 1, { action: 'select', outcome: 'success' });
      return NextResponse.json({ ok: true, companyId: parsedBody.companyId, fiscalYearId: fy.id });
    }

    if (parsedBody.action === 'claim') {
      const [company] = await db
        .select()
        .from(schema.companies)
        .where(eq(schema.companies.id, parsedBody.companyId))
        .limit(1);

      if (!company) {
        return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      }

      const [{ memberCount }] = await db
        .select({ memberCount: sql<number>`count(*)::int` })
        .from(schema.companyMembers)
        .where(eq(schema.companyMembers.companyId, parsedBody.companyId));

      if (memberCount > 0) {
        return NextResponse.json(
          { error: 'Company already has an owner. Request an invitation from your administrator.' },
          { status: 403 },
        );
      }

      if (company.passwordHash) {
        const expected = Buffer.from(company.passwordHash, 'utf8');
        const provided = Buffer.from(hashCompanyPassword(parsedBody.password), 'utf8');
        if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
          metric('sparksoft.company_context.action', 1, { action: 'claim', outcome: 'denied' });
          return NextResponse.json({ error: 'Invalid company lock password' }, { status: 403 });
        }
      }

      await db.insert(schema.companyMembers).values({
        companyId: parsedBody.companyId,
        userId: authUser.userId,
        role: 'owner',
      });

      const [fy] = await db
        .select()
        .from(schema.fiscalYears)
        .where(eq(schema.fiscalYears.companyId, parsedBody.companyId))
        .orderBy(sql`${schema.fiscalYears.isActive} DESC`, asc(schema.fiscalYears.fromDate))
        .limit(1);

      if (!fy) {
        return NextResponse.json({ error: 'No fiscal years found for company' }, { status: 404 });
      }

      await setErpCookies(parsedBody.companyId, fy.id, parsedBody.estFlag);
      metric('sparksoft.company_context.action', 1, { action: 'claim', outcome: 'success' });
      return NextResponse.json({ ok: true, companyId: parsedBody.companyId, fiscalYearId: fy.id });
    }

    // create brand-new company + default SparkSoft account groups & ledgers
    const created = await db.transaction(async (tx) => {
      const [comp] = await tx
        .insert(schema.companies)
        .values({
          companyName: parsedBody.companyName,
          city: parsedBody.city ?? '',
          accountYear: parsedBody.accountYear,
          estFlag: parsedBody.estFlag,
          createdBy: authUser.userId,
        })
        .returning();

      await tx
        .insert(schema.companyMembers)
        .values({ companyId: comp.id, userId: authUser.userId, role: 'owner' })
        .onConflictDoNothing();

      const [fy] = await tx
        .insert(schema.fiscalYears)
        .values({
          companyId: comp.id,
          label: parsedBody.accountYear,
          sourceTag: 'created',
          fromDate: parsedBody.fromDate,
          toDate: parsedBody.toDate,
          isActive: true,
        })
        .returning();

      const scope = { companyId: comp.id, fiscalYearId: fy.id };
      await tx.insert(schema.masterGroups).values([
        { ...scope, groupCode: 1, groupName: 'Capital Account', groupType: 'B', groupOrder: 1 },
        { ...scope, groupCode: 2, groupName: 'Current Assets', groupType: 'B', groupOrder: 2 },
        { ...scope, groupCode: 3, groupName: 'Current Liabilities', groupType: 'B', groupOrder: 3 },
        { ...scope, groupCode: 4, groupName: 'Fixed Assets', groupType: 'B', groupOrder: 4 },
        { ...scope, groupCode: 8, groupName: 'Revenue Accounts', groupType: 'P', groupOrder: 8 },
      ]);
      await tx.insert(schema.subGroups).values([
        { ...scope, subGroupCode: 1, subGroupName: 'Equity Share Capital', subGroupOrder: 8, groupCode: 1 },
        { ...scope, subGroupCode: 4, subGroupName: 'Bank Account', subGroupOrder: 0, groupCode: 2 },
        { ...scope, subGroupCode: 5, subGroupName: 'Cash In Hand', subGroupOrder: 0, groupCode: 2 },
        { ...scope, subGroupCode: 10, subGroupName: 'Sundry Debtors', subGroupOrder: 0, groupCode: 2 },
        { ...scope, subGroupCode: 13, subGroupName: 'Sundry Creditors', subGroupOrder: 0, groupCode: 3 },
        { ...scope, subGroupCode: 26, subGroupName: 'Purchase A/c.', subGroupOrder: 2, groupCode: 8 },
        { ...scope, subGroupCode: 27, subGroupName: 'Sales A/c.', subGroupOrder: 4, groupCode: 8 },
      ]);
      await tx.insert(schema.masters).values([
        { ...scope, code: 1, name: 'CASH IN HAND A/C', groupCode: 2, subGroupCode: 5, opBalDc: 'D' },
        { ...scope, code: 12, name: 'PURCHASE A/C', groupCode: 8, subGroupCode: 26, opBalDc: 'D' },
        { ...scope, code: 13, name: 'SALES A/C', groupCode: 8, subGroupCode: 27, opBalDc: 'C' },
      ]);
      await tx.insert(schema.salesBooks).values([
        { ...scope, salBookCode: 1, salBookName: 'MAIN SALES BOOK', prefix: '' },
      ]);

      return { companyId: comp.id, fiscalYearId: fy.id };
    });

    await setErpCookies(created.companyId, created.fiscalYearId, parsedBody.estFlag);
    metric('sparksoft.company_context.action', 1, { action: 'create', outcome: 'success' });
    metric('sparksoft.company_context.duration_ms', Math.round(performance.now() - startedAt));
    return NextResponse.json({ ok: true, ...created });
  } catch (err) {
    metric('sparksoft.company_context.action', 1, {
      action: parsedBody.action,
      outcome: 'error',
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update company context' },
      { status: 500 },
    );
  }
}
