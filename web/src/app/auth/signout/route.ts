import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  COMPANY_COOKIE,
  EST_FLAG_COOKIE,
  FISCAL_YEAR_COOKIE,
} from '@/lib/auth/session-context';
import { createClient } from '@/lib/supabase/server';

async function clearErpCookies() {
  const cookieStore = await cookies();
  cookieStore.delete(COMPANY_COOKIE);
  cookieStore.delete(FISCAL_YEAR_COOKIE);
  cookieStore.delete(EST_FLAG_COOKIE);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  await clearErpCookies();
  const { origin } = new URL(request.url);
  return NextResponse.redirect(`${origin}/login`, { status: 303 });
}

export async function GET(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  await clearErpCookies();
  const { origin } = new URL(request.url);
  return NextResponse.redirect(`${origin}/login`, { status: 303 });
}
