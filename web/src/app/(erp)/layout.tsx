import React from 'react';
import { AppShell } from '@/components/AppShell';
import { ErpProvider } from '@/components/ErpContext';
import { requirePageErpContext } from '@/lib/auth/session-context';

export const dynamic = 'force-dynamic';

export default async function ErpLayout({ children }: { children: React.ReactNode }) {
  await requirePageErpContext();
  return (
    <ErpProvider>
      <AppShell>{children}</AppShell>
    </ErpProvider>
  );
}
