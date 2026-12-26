'use client';

import React, { useState } from 'react';
import { AlertTriangle, CalendarSync, Trash2 } from 'lucide-react';
import { useErp } from '@/components/ErpContext';

export default function UtilityPage() {
  const { data, refresh } = useErp();
  const [newLabelOverride, setNewLabelOverride] = useState<string | null>(null);
  const [newFromOverride, setNewFromOverride] = useState<string | null>(null);
  const [newToOverride, setNewToOverride] = useState<string | null>(null);
  const [delKind, setDelKind] = useState<'packing' | 'fg_purchase'>('packing');
  const [delNo, setDelNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!data) return null;

  const endYearNum = Number((data.ctx.fiscalToDate || '2023-03-31').slice(0, 4)) || 2023;
  const newLabel = newLabelOverride ?? `${endYearNum}-${endYearNum + 1}`;
  const newFrom = newFromOverride ?? `${endYearNum}-04-01`;
  const newTo = newToOverride ?? `${endYearNum + 1}-03-31`;
  const setNewLabel = setNewLabelOverride;
  const setNewFrom = setNewFromOverride;
  const setNewTo = setNewToOverride;

  const runRollover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirm(`Roll over Closing Balances, Stock & Pending Bills into FY ${newLabel}?`)) {
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/utility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rollover_fy',
          newLabel,
          newFromDate: newFrom,
          newToDate: newTo,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(
        `Rollover complete → FY ${json.newLabel}: ${json.carriedMasters} Masters, ${json.carriedItems} FG Items, ${json.carriedPendingBills} Pending Bills carried forward.`,
      );
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Rollover failed');
    } finally {
      setBusy(false);
    }
  };

  const runFgDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delNo || !confirm(`Permanently reverse & delete ${delKind} #${delNo}?`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/utility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'fg_delete',
          kind: delKind,
          targetNo: Number(delNo),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Deleted ${json.deleted} record(s) for ${delKind} #${delNo}.`);
      setDelNo('');
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Utility &amp; Administration (`FrmUpd` / `FrmFGDel`)</h1>
        <p className="text-xs text-slate-500">
          Next Financial Year balance carry-forward &amp; Finished Goods transaction reversal utility
        </p>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <form onSubmit={runRollover} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CalendarSync className="h-4 w-4 text-indigo-600" />
            Financial Year End Rollover (`FrmUpd`)
          </div>
          <p className="text-slate-600">
            Carries forward Balance Sheet closing balances, FG &amp; Raw Material closing stocks, and pending customer bills from{' '}
            <strong>FY {data.ctx.fiscalYearLabel}</strong> into the target accounting year.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="util-fy-label" className="font-semibold text-slate-700">Target FY Label</label>
              <input
                id="util-fy-label"
                required
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="util-fy-from" className="font-semibold text-slate-700">From Date</label>
              <input
                id="util-fy-from"
                type="date"
                value={newFrom}
                onChange={(e) => setNewFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="util-fy-to" className="font-semibold text-slate-700">To Date</label>
              <input
                id="util-fy-to"
                type="date"
                value={newTo}
                onChange={(e) => setNewTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
          >
            Execute Year Rollover
          </button>
        </form>

        <form onSubmit={runFgDelete} className="space-y-4 rounded-xl border border-rose-200 bg-white p-5 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-rose-800">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            F.G. Delete Utility (`FrmFGDel`)
          </div>
          <p className="text-slate-600">
            Safely deletes a Finished Goods Packing slip or FG Purchase voucher (`PurchaseEnt`) while automatically reversing `ItemMaster` stock counters and `DayBook` (`PFG`).
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="util-del-kind" className="font-semibold text-slate-700">Record Type</label>
              <select
                id="util-del-kind"
                value={delKind}
                onChange={(e) => setDelKind(e.target.value as 'packing' | 'fg_purchase')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="packing">FG Packing (`PackNo`)</option>
                <option value="fg_purchase">FG Purchase (`VouNo`)</option>
              </select>
            </div>
            <div>
              <label htmlFor="util-del-no" className="font-semibold text-slate-700">Voucher / Pack No</label>
              <input
                id="util-del-no"
                type="number"
                required
                value={delNo}
                onChange={(e) => setDelNo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" /> Reverse &amp; Delete F.G. Entry
          </button>
        </form>
      </div>
    </div>
  );
}
