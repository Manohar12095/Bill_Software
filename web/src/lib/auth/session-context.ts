import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { and, asc, eq } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { createClient } from '@/lib/supabase/server';

export const COMPANY_COOKIE = 'sparksoft_company_id';
export const FISCAL_YEAR_COOKIE = 'sparksoft_fiscal_year_id';
export const EST_FLAG_COOKIE = 'sparksoft_est_flag';

export interface ActiveErpContext {
  userId: string;
  userEmail: string;
  companyId: number;
  companyName: string;
  fiscalYearId: number;
  fiscalYearLabel: string;
  fiscalFromDate: string;
  fiscalToDate: string;
  estFlag: 'Y' | 'N';
  role: string;
}

export class UnauthorizedError extends Error {
  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = 'Company access required') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export function hashCompanyPassword(rawPassword: string): string {
  const clean = rawPassword.trim();
  if (!clean) return '';
  const pepper = process.env.COMPANY_LOCK_PEPPER ?? 'sparksoft-default-dev-pepper';
  return crypto.createHmac('sha256', pepper).update(clean).digest('hex');
}

export async function getAuthenticatedUser() {
  // Always read cookies first in Next.js 16 Cache Components so prerendered
  // Suspense boundaries mark auth gates as request-time dynamic.
  await cookies();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return null;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) {
    return null;
  }
  return {
    userId: String(data.claims.sub),
    email: typeof data.claims.email === 'string' ? data.claims.email : '',
  };
}

/**
 * Resolve and validate the current authenticated user, active Company membership,
 * active Fiscal Year, and Estimate/Tax visibility flag (`EstFlag`).
 * Used by Server Components, Route Handlers, and Server Actions.
 */
export async function resolveErpContext(): Promise<ActiveErpContext | null> {
  const authUser = await getAuthenticatedUser();
  if (!authUser) return null;

  const cookieStore = await cookies();
  const rawCompanyId = cookieStore.get(COMPANY_COOKIE)?.value;
  const rawFyId = cookieStore.get(FISCAL_YEAR_COOKIE)?.value;
  const rawEstFlag = cookieStore.get(EST_FLAG_COOKIE)?.value;

  const db = getDb();

  const memberships = await db
    .select({
      companyId: schema.companyMembers.companyId,
      role: schema.companyMembers.role,
      companyName: schema.companies.companyName,
      companyEstFlag: schema.companies.estFlag,
    })
    .from(schema.companyMembers)
    .innerJoin(schema.companies, eq(schema.companies.id, schema.companyMembers.companyId))
    .where(eq(schema.companyMembers.userId, authUser.userId))
    .orderBy(asc(schema.companyMembers.companyId));

  if (memberships.length === 0) {
    return null;
  }

  const parsedCompanyId = rawCompanyId ? Number(rawCompanyId) : NaN;
  const selectedMembership =
    memberships.find((m) => m.companyId === parsedCompanyId) ?? memberships[0];

  const years = await db
    .select()
    .from(schema.fiscalYears)
    .where(eq(schema.fiscalYears.companyId, selectedMembership.companyId))
    .orderBy(asc(schema.fiscalYears.fromDate));

  if (years.length === 0) {
    return null;
  }

  const parsedFyId = rawFyId ? Number(rawFyId) : NaN;
  const selectedFy =
    years.find((y) => y.id === parsedFyId) ??
    years.find((y) => y.isActive) ??
    years[0];

  const estFlag: 'Y' | 'N' =
    rawEstFlag === 'Y' || rawEstFlag === 'N'
      ? rawEstFlag
      : selectedMembership.companyEstFlag === 'Y'
        ? 'Y'
        : 'N';

  return {
    userId: authUser.userId,
    userEmail: authUser.email,
    companyId: selectedMembership.companyId,
    companyName: selectedMembership.companyName,
    fiscalYearId: selectedFy.id,
    fiscalYearLabel: selectedFy.label,
    fiscalFromDate: selectedFy.fromDate,
    fiscalToDate: selectedFy.toDate,
    estFlag,
    role: selectedMembership.role,
  };
}

/**
 * Require authenticated ERP context inside Route Handlers & Server Actions.
 */
export async function requireApiErpContext(): Promise<ActiveErpContext> {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    throw new UnauthorizedError();
  }
  const ctx = await resolveErpContext();
  if (!ctx) {
    throw new ForbiddenError('Select or claim a company workspace before continuing.');
  }
  return ctx;
}

/**
 * Require authenticated ERP context inside Page Server Components.
 */
export async function requirePageErpContext(): Promise<ActiveErpContext> {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    redirect('/login');
  }
  const ctx = await resolveErpContext();
  if (!ctx) {
    redirect('/login?step=company');
  }
  return ctx;
}

/**
 * Validate whether an authenticated user belongs to a target company.
 */
export async function verifyCompanyMembership(userId: string, companyId: number) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.companyMembers)
    .where(
      and(
        eq(schema.companyMembers.userId, userId),
        eq(schema.companyMembers.companyId, companyId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}
