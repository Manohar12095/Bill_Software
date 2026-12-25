import React, { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { ErpProvider } from '@/components/ErpContext';
import { requirePageErpContext } from '@/lib/auth/session-context';

async function ErpAuthGate({ children }: { children: React.ReactNode }) {
  await requirePageErpContext();
  return <>{children}</>;
}

export default function ErpLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs font-medium text-slate-600">
          Verifying SparkSoft session...
        </div>
      }
    >
      <ErpAuthGate>
        <ErpProvider>
          <AppShell>{children}</AppShell>
        </ErpProvider>
      </ErpAuthGate>
    </Suspense>
  );
}
