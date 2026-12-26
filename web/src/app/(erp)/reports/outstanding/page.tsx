'use client';

import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtDateIN, fmtMoney } from '@/lib/format';
import { formatTabularTextReport } from '@/lib/services/print-format';

interface OutstandingPayload {
  asOfDate: string;
  parties: Array<{
    partyCode: number;
    partyName: string;
    city: string;
    billCount: number;
    totalBillAmt: number;
    totalRecAmt: number;
    pendingBillwiseAmt: number;
    ledgerBalanceAmt: number;
    unreconciledDiff: number;
    maxAgeDays: number;
  }>;
  bills: Array<{
    source: 'opening' | 'sales';
    id: number;
    billNo: number;
    billDate: string;
    partyCode: number;
    partyName: string;
    city: string;
    billAmt: number;
    recAmt: number;
    balanceAmt: number;
    ageDays: number;
    bucket: string;
  }>;
}

export default function OutstandingPage() {
  const { data, openPrint } = useErp();
  const [view, setView] = useState<'parties' | 'bills' | 'ageing'>('parties');
  const [asOfDateOverride, setAsOfDateOverride] = useState<string | null>(null);
  const [areaCode, setAreaCode] = useState('');
  const [payload, setPayload] = useState<OutstandingPayload | null>(null);

  const asOfDate = asOfDateOverride ?? data?.ctx.fiscalToDate ?? '';
  const setAsOfDate = setAsOfDateOverride;

  useEffect(() => {
    if (!asOfDate) return;
    let cancelled = false;
    fetch(`/api/erp/reports?type=outstanding&asOfDate=${asOfDate}${areaCode ? `&areaCode=${areaCode}` : ''}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setPayload(j);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, areaCode]);

  if (!data) return null;

  const totalPending = (payload?.parties ?? []).reduce((s, p) => s + p.pendingBillwiseAmt, 0);

  const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
  for (const b of payload?.bills ?? []) {
    if (b.bucket in buckets) {
      buckets[b.bucket as keyof typeof buckets] += b.balanceAmt;
    }
  }

  const handlePrint = () => {
    if (!payload) return;
    openPrint(
      formatTabularTextReport({
        companyName: data.ctx.companyName,
        title: 'DEBTORS OUTSTANDING & AGEING SUMMARY',
        subtitle: `As of ${fmtDateIN(payload.asOfDate)}`,
        columns: [
          { key: 'code', label: 'Code', width: 6 },
          { key: 'name', label: 'Party Name', width: 30 },
          { key: 'city', label: 'City', width: 14 },
          { key: 'bills', label: 'Bills', width: 5, align: 'right' },
          { key: 'age', label: 'MaxAge', width: 7, align: 'right' },
          { key: 'pending', label: 'Pending Amt', width: 14, align: 'right' },
        ],
        rows: payload.parties.slice(0, 300).map((p) => ({
          code: p.partyCode,
          name: p.partyName,
          city: p.city,
          bills: p.billCount,
          age: `${p.maxAgeDays}d`,
          pending: p.pendingBillwiseAmt,
        })),
        summaryLines: [{ label: 'Total Pending Bill-wise Receivables', value: fmtMoney(totalPending) }],
      }),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Outstanding &amp; Bill Ageing (`FrmOut` / `FrmAgewise`)</h1>
          <p className="text-xs text-slate-500">
            Reconciles `BillBreakup_Sales_Opening` + `Billbreakup_Sales` against `Master` Ledger Balances
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['parties', 'Party Summary'],
                ['bills', 'Bill-by-Bill'],
                ['ageing', 'Ageing Buckets'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setView(k)}
                className={`rounded-md px-3 py-1.5 ${view === k ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </div>

      {/* Filters & Ageing Summary */}
      <div className="grid gap-3 sm:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <label htmlFor="out-asof-date" className="font-semibold text-slate-700">As-of Date</label>
          <input
            id="out-asof-date"
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1 font-mono"
          />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <label htmlFor="out-area-filter" className="font-semibold text-slate-700">Area Filter</label>
          <select
            id="out-area-filter"
            value={areaCode}
            onChange={(e) => setAreaCode(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
          >
            <option value="">All Areas</option>
            {data.areas.map((a) => (
              <option key={a.areaCode} value={a.areaCode}>
                {a.areaName}
              </option>
            ))}
          </select>
        </div>
        {(
          [
            ['0 – 30 Days', buckets['0-30'], 'text-emerald-700'],
            ['31 – 60 Days', buckets['31-60'], 'text-indigo-700'],
            ['61 – 90 Days', buckets['61-90'], 'text-amber-700'],
            ['90+ Days', buckets['90+'], 'text-rose-700'],
          ] as const
        ).map(([lbl, val, cls]) => (
          <div key={lbl} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[11px] font-medium text-slate-500">{lbl}</div>
            <div className={`mt-1 font-mono text-sm font-bold ${cls}`}>₹{fmtMoney(val)}</div>
          </div>
        ))}
      </div>

      {view === 'parties' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">City</th>
                  <th className="px-3 py-2 text-right">Bills</th>
                  <th className="px-3 py-2 text-right">Max Age</th>
                  <th className="px-3 py-2 text-right">Pending Bill-wise</th>
                  <th className="px-3 py-2 text-right">Ledger TB Bal</th>
                  <th className="px-3 py-2 text-right">Diff (`BreakCheck`)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(payload?.parties ?? []).map((p) => (
                  <tr key={p.partyCode} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-500">{p.partyCode}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{p.partyName}</td>
                    <td className="px-3 py-2 text-slate-600">{p.city}</td>
                    <td className="px-3 py-2 text-right font-mono">{p.billCount}</td>
                    <td className="px-3 py-2 text-right font-mono">{p.maxAgeDays}d</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      ₹{fmtMoney(p.pendingBillwiseAmt)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(p.ledgerBalanceAmt)}</td>
                    <td
                      className={`px-3 py-2 text-right font-mono ${
                        Math.abs(p.unreconciledDiff) > 1 ? 'text-amber-700 font-semibold' : 'text-slate-600'
                      }`}
                    >
                      ₹{fmtMoney(p.unreconciledDiff)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Bill #</th>
                  <th className="px-3 py-2">Bill Date</th>
                  <th className="px-3 py-2">Party Name</th>
                  <th className="px-3 py-2 text-right">Bill Amt</th>
                  <th className="px-3 py-2 text-right">Recd Amt</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                  <th className="px-3 py-2 text-right">Age (Bucket)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(payload?.bills ?? []).slice(0, 400).map((b) => (
                  <tr key={`${b.source}:${b.id}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2 uppercase font-mono text-[10px] text-slate-500">
                      {b.source}
                    </td>
                    <td className="px-3 py-2 font-mono">{b.billNo}</td>
                    <td className="px-3 py-2 font-mono">{fmtDateIN(b.billDate)}</td>
                    <td className="px-3 py-2 font-medium">{b.partyName}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(b.billAmt)}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      ₹{fmtMoney(b.recAmt)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-rose-700">
                      ₹{fmtMoney(b.balanceAmt)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {b.ageDays}d ({b.bucket})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
