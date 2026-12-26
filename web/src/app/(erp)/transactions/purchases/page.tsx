'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney } from '@/lib/format';
import { computeInvoiceTotals } from '@/lib/services/calculations';

interface PurchaseRow {
  id: number;
  vouNo: number;
  vouDate: string;
  billNo: string | null;
  partyCode: number;
  partyName: string | null;
  billAmt: string;
}

export default function PurchasesPage() {
  const { data, refresh } = useErp();
  const [kind, setKind] = useState<'raw' | 'fg'>('raw');
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [vouDateOverride, setVouDateOverride] = useState<string | null>(null);
  const vouDate = vouDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setVouDate = setVouDateOverride;
  const [billNo, setBillNo] = useState('');
  const [partyCode, setPartyCode] = useState(0);
  const [purchaseCode, setPurchaseCode] = useState(12);
  const [mode, setMode] = useState<'H' | 'C'>('H');
  const [disr, setDisr] = useState(0);
  const [stPer, setStPer] = useState(0);
  const [scPer, setScPer] = useState(0);
  const [frgt, setFrgt] = useState(0);
  const [lines, setLines] = useState([
    { itemCode: 0, units: 'KGS', qty: 1, rate: 0, taxAmount: 0 },
  ]);

  const loadList = useCallback(async () => {
    const res = await fetch(`/api/erp/purchases?kind=${kind}`, { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setRows(json.rows ?? []);
    }
  }, [kind]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/erp/purchases?kind=${kind}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.rows) setRows(json.rows);
      });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  const partyOptions = useMemo(
    () => (data?.masters ?? []).map((m) => ({ value: m.code, label: m.name, meta: m.city ?? '' })),
    [data?.masters],
  );

  const itemOptions = useMemo(() => {
    if (kind === 'fg') {
      return (data?.items ?? []).map((i) => ({
        value: i.itemCode,
        label: i.itemName,
        meta: i.partNo ?? '',
      }));
    }
    return (data?.materials ?? []).map((m) => ({ value: m.itemCode, label: m.itemName }));
  }, [data?.items, data?.materials, kind]);

  const gross = lines.reduce((s, l) => s + Number((l.qty * l.rate).toFixed(2)), 0);
  const calc = computeInvoiceTotals({
    grossTotal: gross,
    disr,
    packing: 0,
    stPer,
    scPer,
    frgt,
    roundoff: true,
  });

  if (!data) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = lines.filter((l) => l.itemCode > 0 && l.qty > 0);
    if (!partyCode || valid.length === 0) {
      setFeedback('Select Supplier and at least one item.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          vouDate,
          billNo,
          partyCode,
          purchaseCode,
          disr,
          stPer,
          scPer,
          frgt,
          mode,
          roundoff: 'Y',
          items: valid,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved ${kind.toUpperCase()} Purchase Voucher #${json.vouNo} — ₹${fmtMoney(json.totals.billAmt)}`);
      setBillNo('');
      await Promise.all([loadList(), refresh()]);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Purchase Entry (Raw Materials &amp; F.G.)</h1>
          <p className="text-xs text-slate-500">
            Raw Material (`FrmPur` → `PUR` + `PurchaseBook`) &amp; Finished Goods Purchase (`FrmPurEnt` → `PFG`)
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setKind('raw');
              setLines([{ itemCode: 0, units: 'KGS', qty: 1, rate: 0, taxAmount: 0 }]);
            }}
            className={`rounded-md px-3 py-1.5 ${kind === 'raw' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Raw Material Purchase
          </button>
          <button
            type="button"
            onClick={() => {
              setKind('fg');
              setLines([{ itemCode: 0, units: 'C', qty: 1, rate: 0, taxAmount: 0 }]);
            }}
            className={`rounded-md px-3 py-1.5 ${kind === 'fg' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            FG Purchase (`PurchaseEnt`)
          </button>
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-12">
        <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 xl:col-span-8">
          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div>
              <label htmlFor="pur-date" className="font-semibold text-slate-700">Voucher Date</label>
              <input
                id="pur-date"
                type="date"
                value={vouDate}
                onChange={(e) => setVouDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pur-billno" className="font-semibold text-slate-700">Supplier Bill No</label>
              <input
                id="pur-billno"
                value={billNo}
                onChange={(e) => setBillNo(e.target.value)}
                placeholder="Supplier Inv #"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="pur-ledger" className="font-semibold text-slate-700">Purchase Ledger</label>
              <select
                id="pur-ledger"
                value={purchaseCode}
                onChange={(e) => setPurchaseCode(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value={12}>12 — PURCHASE A/C</option>
                {data.masters
                  .filter((m) => m.groupCode === 8 && m.code !== 12)
                  .map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.code} — {m.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="pur-mode" className="font-semibold text-slate-700">Mode</label>
              <select
                id="pur-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'H' | 'C')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="H">Credit (H)</option>
                <option value="C">Cash (C)</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <SearchSelect
                label="Supplier Account"
                lookupKind="accounts"
                value={partyCode}
                onChange={setPartyCode}
                options={partyOptions}
                placeholder="Select supplier..."
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2.5 py-2">{kind === 'fg' ? 'Finished Goods' : 'Raw Material'}</th>
                  <th className="px-2.5 py-2 w-24">Unit</th>
                  <th className="px-2.5 py-2 w-24 text-right">Qty</th>
                  <th className="px-2.5 py-2 w-28 text-right">Rate</th>
                  <th className="px-2.5 py-2 w-28 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="px-2.5 py-1.5">
                      <SearchSelect
                        lookupKind={kind === 'fg' ? 'items' : 'materials'}
                        value={l.itemCode}
                        onChange={(c) =>
                          setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, itemCode: c } : x)))
                        }
                        options={itemOptions}
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        name={`pur-line-unit-${idx}`}
                        aria-label={`Line ${idx + 1} Unit`}
                        value={l.units}
                        onChange={(e) =>
                          setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, units: e.target.value } : x)))
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        name={`pur-line-qty-${idx}`}
                        aria-label={`Line ${idx + 1} Quantity`}
                        type="number"
                        step="0.001"
                        value={l.qty}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)),
                          )
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono"
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        name={`pur-line-rate-${idx}`}
                        aria-label={`Line ${idx + 1} Rate`}
                        type="number"
                        step="0.01"
                        value={l.rate}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) } : x)),
                          )
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono"
                      />
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono font-semibold">
                      ₹{fmtMoney(l.qty * l.rate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            onClick={() =>
              setLines((prev) => [
                ...prev,
                { itemCode: 0, units: kind === 'fg' ? 'C' : 'KGS', qty: 1, rate: 0, taxAmount: 0 },
              ])
            }
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
          >
            <Plus className="h-3.5 w-3.5" /> Add Line
          </button>

          <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-5 text-xs">
            <div>
              <label htmlFor="pur-dis" className="font-semibold text-slate-700">Dis %</label>
              <input
                id="pur-dis"
                type="number"
                step="0.01"
                value={disr}
                onChange={(e) => setDisr(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pur-tax" className="font-semibold text-slate-700">Tax %</label>
              <input
                id="pur-tax"
                type="number"
                step="0.01"
                value={stPer}
                onChange={(e) => setStPer(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pur-sc" className="font-semibold text-slate-700">SC %</label>
              <input
                id="pur-sc"
                type="number"
                step="0.01"
                value={scPer}
                onChange={(e) => setScPer(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pur-frgt" className="font-semibold text-slate-700">Freight</label>
              <input
                id="pur-frgt"
                type="number"
                step="0.01"
                value={frgt}
                onChange={(e) => setFrgt(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <div className="flex flex-col justify-end">
              <div className="text-right font-mono text-sm font-bold text-indigo-700">
                Net: ₹{fmtMoney(calc.billAmt)}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="mt-1 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 py-1.5 font-semibold text-white hover:bg-indigo-700"
              >
                <Save className="h-3.5 w-3.5" /> Save Voucher
              </button>
            </div>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-4">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
            {kind === 'fg' ? 'FG Purchase Vouchers (`PFG`)' : 'Raw Material Purchases (`PUR`)'}
          </div>
          <div className="max-h-[34rem] divide-y divide-slate-100 overflow-y-auto text-xs">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    #{r.vouNo} — {r.partyName || `Party #${r.partyCode}`}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {fmtDateIN(r.vouDate)} • Bill: {r.billNo || '-'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">₹{fmtMoney(r.billAmt)}</span>
                  {kind === 'fg' ? (
                    <button
                      type="button"
                      aria-label={`Delete FG Purchase #${r.vouNo}`}
                      onClick={async () => {
                        if (!confirm(`Delete FG Purchase #${r.vouNo}?`)) return;
                        await fetch(`/api/erp/purchases?kind=fg&vouNo=${r.vouNo}`, { method: 'DELETE' });
                        await Promise.all([loadList(), refresh()]);
                      }}
                      className="text-slate-600 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
