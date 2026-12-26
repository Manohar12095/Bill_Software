'use client';

import { useRouter } from 'next/navigation';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PrintableDocument } from '@/lib/services/print-format';
import { PrintPreviewModal } from './PrintPreviewModal';

export interface ErpBootstrapData {
  ctx: {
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
  };
  company: Record<string, unknown> | null;
  fiscalYears: Array<{
    id: number;
    label: string;
    fromDate: string;
    toDate: string;
    isActive: boolean;
    isClosed: boolean;
  }>;
  masterGroups: Array<{ groupCode: number; groupName: string; groupType: string }>;
  subGroups: Array<{ subGroupCode: number; subGroupName: string; subGroupOrder: number; groupCode: number }>;
  areas: Array<{ areaCode: number; areaName: string }>;
  categories: Array<{ catCode: number; catName: string; kind: string }>;
  masters: Array<{
    code: number;
    name: string;
    city: string | null;
    groupCode: number | null;
    subGroupCode: number | null;
    areaCode: number | null;
    tinNo: string | null;
    opBal: string;
    opBalDc: string | null;
    tbAmount: string;
    address1: string | null;
    address2: string | null;
    phoneOff: string | null;
    email: string | null;
  }>;
  items: Array<{
    itemCode: number;
    itemName: string;
    partNo: string | null;
    unit: number;
    unitName: string | null;
    catCode: number;
    opqty: number;
    opqty1: number;
    prqty: number;
    slqty: number;
    slrqty: number;
    salRate: string;
    xrate: string;
    purQty: number;
    lock: string | null;
  }>;
  materials: Array<{
    itemCode: number;
    itemName: string;
    catCode: number;
    opqty: string;
    opqty1: string;
    prqty: string;
    prrqty: string;
    slqty: string;
    slrqty: string;
    salEntQty: string;
  }>;
  salesTaxes: Array<{
    code: number;
    taxType: string;
    taxPer: string;
    salesCode: number;
    salesTaxCode: number;
    scPer: string;
    taxSett: number;
  }>;
  purchaseTaxes: Array<{
    code: number;
    taxType: string;
    taxPer: string;
    purCode: number;
    purTaxCode: number;
    scPer: string;
    taxSett: number;
  }>;
  salesBooks: Array<{ salBookCode: number; salBookName: string; prefix: string | null }>;
  commodities: Array<{ comCode: number; comName: string; taxCode: number }>;
  narrations: Array<{ narrCode: number; narrName: string }>;
  kpis: {
    salesBillCount: number;
    salesTotal: number;
    receiptCount: number;
    receiptsTotal: number;
    paymentCount: number;
    paymentsTotal: number;
    cashInHand: number;
    debtorOutstanding: number;
    itemCount: number;
    materialCount: number;
    partyCount: number;
  };
}

export type LookupKind = 'accounts' | 'items' | 'materials';

interface ErpContextValue {
  data: ErpBootstrapData | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  openPrint: (doc: PrintableDocument) => void;
  openLookup: (kind: LookupKind, onPick: (code: number, label: string) => void) => void;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export function useErp() {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used inside ErpProvider');
  return ctx;
}

export function ErpProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<ErpBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);
  const [lookupState, setLookupState] = useState<{
    kind: LookupKind;
    onPick: (code: number, label: string) => void;
  } | null>(null);
  const [lookupQuery, setLookupQuery] = useState('');

  const fetchBootstrapJson = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const res = await fetch('/api/erp/bootstrap', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.status === 401) {
        router.replace('/login');
        return null;
      }
      if (res.status === 403) {
        router.replace('/login?step=company');
        return null;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load ERP workspace');
      return json as ErpBootstrapData;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Workspace request timed out. Please retry.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }, [router]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchBootstrapJson();
      if (json) setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace');
    } finally {
      setLoading(false);
    }
  }, [fetchBootstrapJson]);

  useEffect(() => {
    let cancelled = false;
    fetchBootstrapJson()
      .then((json) => {
        if (!cancelled && json) setData(json);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load workspace');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchBootstrapJson]);

  // Global SparkSoft desktop keyboard shortcuts (Alt+N/E/D/S/L/H and F2)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setLookupQuery('');
        setLookupState((prev) =>
          prev ?? { kind: 'accounts', onPick: () => {} },
        );
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        const map: Record<string, string> = {
          n: 'new',
          e: 'edit',
          d: 'delete',
          s: 'save',
          l: 'list',
          h: 'help',
        };
        if (map[key]) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('sparksoft:hotkey', { detail: map[key] }));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const lookupRows = (() => {
    if (!data || !lookupState) return [];
    const q = lookupQuery.trim().toLowerCase();
    if (lookupState.kind === 'accounts') {
      return data.masters
        .filter(
          (m) =>
            !q ||
            m.name.toLowerCase().includes(q) ||
            String(m.code).includes(q) ||
            (m.city ?? '').toLowerCase().includes(q),
        )
        .slice(0, 60)
        .map((m) => ({
          code: m.code,
          title: m.name,
          sub: `${m.city || '-'} • Bal: ₹${Number(m.tbAmount || 0).toFixed(2)}`,
        }));
    }
    if (lookupState.kind === 'items') {
      return data.items
        .filter(
          (i) =>
            !q ||
            i.itemName.toLowerCase().includes(q) ||
            (i.partNo ?? '').toLowerCase().includes(q) ||
            String(i.itemCode).includes(q),
        )
        .slice(0, 60)
        .map((i) => ({
          code: i.itemCode,
          title: `${i.partNo ? `[${i.partNo}] ` : ''}${i.itemName}`,
          sub: `Unit: ${i.unit} (${i.unitName || 'PCS'}) • Rate: ₹${Number(i.salRate || 0).toFixed(2)}`,
        }));
    }
    return data.materials
      .filter((m) => !q || m.itemName.toLowerCase().includes(q) || String(m.itemCode).includes(q))
      .slice(0, 60)
      .map((m) => ({
        code: m.itemCode,
        title: m.itemName,
        sub: `Code #${m.itemCode}`,
      }));
  })();

  return (
    <ErpContext.Provider
      value={{
        data,
        loading,
        error,
        refresh,
        openPrint: (doc) => setPrintDoc(doc),
        openLookup: (kind, onPick) => {
          setLookupQuery('');
          setLookupState({ kind, onPick });
        },
      }}
    >
      {children}
      <PrintPreviewModal doc={printDoc} onClose={() => setPrintDoc(null)} />
      {lookupState ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Lookup"
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 pt-20 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                  F2
                </span>
                <span className="text-sm font-semibold text-slate-800">
                  Quick Lookup —{' '}
                  {lookupState.kind === 'accounts'
                    ? 'Ledger & Party Accounts'
                    : lookupState.kind === 'items'
                      ? 'Finished Goods Items'
                      : 'Raw Materials'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLookupState(null)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Esc to close
              </button>
            </div>
            <div className="border-b border-slate-200 p-3">
              <input
                autoFocus
                name="lookup-query"
                aria-label="Filter lookup records"
                value={lookupQuery}
                onChange={(e) => setLookupQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setLookupState(null);
                  if (e.key === 'Enter' && lookupRows[0]) {
                    lookupState.onPick(lookupRows[0].code, lookupRows[0].title);
                    setLookupState(null);
                  }
                }}
                placeholder="Type code, name, part no, or city..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {lookupRows.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500">No matching records found.</p>
              ) : (
                lookupRows.map((row) => (
                  <button
                    key={row.code}
                    type="button"
                    onClick={() => {
                      lookupState.onPick(row.code, row.title);
                      setLookupState(null);
                    }}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-indigo-50"
                  >
                    <div>
                      <div className="text-sm font-medium text-slate-900">{row.title}</div>
                      <div className="text-xs text-slate-500">{row.sub}</div>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                      #{row.code}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </ErpContext.Provider>
  );
}
