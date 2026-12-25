import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'sparksoft-erp',
    timestamp: new Date().toISOString(),
  });
}
