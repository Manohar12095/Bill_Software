'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Printer, Save, Trash2 } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney, toNum } from '@/lib/format';
import { computeInvoiceTotals } from '@/lib/services/calculations';

interface BillLineState {
  itemCode: number;
  cp: 'C' | 'P';
  qty: number;
  rate: number;
}

interface SalesBillRow {
  id: number;
  salBookCode: number;
  billPrefix: string | null;
  billNo: number;
  billDate: string;
  partyCode: number;
  salesCode: number;
  billAmt: string;
  mode: string;
  cstBill: string;
}

export default function SalesBillingPage() {
  const { data, refresh, openPrint } = useErp();
  const [bills, setBills] = useState<SalesBillRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [salBookCode, setSalBookCode] = useState(0);
  const [billNo, setBillNo] = useState<string>('');
  const [billDateOverride, setBillDateOverride] = useState<string | null>(null);
  const billDate = billDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setBillDate = setBillDateOverride;
  const [partyCode, setPartyCode] = useState(0);
  const [salesCode, setSalesCode] = useState(13);
  const [mode, setMode] = useState<'H' | 'C'>('H');
  const [cstBill, setCstBill] = useState<'Y' | 'N'>('N');
  const [disr, setDisr] = useState(0);
  const [packing, setPacking] = useState(0);
  const [stPer, setStPer] = useState(0);
  const [scPer, setScPer] = useState(0);
  const [frgt, setFrgt] = useState(0);
  const [roundoff, setRoundoff] = useState<'Y' | 'N'>('Y');
  const [lines, setLines] = useState<BillLineState[]>([
    { itemCode: 0, cp: 'C', qty: 1, rate: 0 },
  ]);

  const loadBills = useCallback(async () => {
    const res = await fetch('/api/erp/sales', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setBills(json.rows ?? []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/erp/sales', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.rows) setBills(json.rows);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resetNew = useCallback(() => {
    setBillNo('');
    setDisr(0);
    setPacking(0);
    setStPer(0);
    setScPer(0);
    setFrgt(0);
    setLines([{ itemCode: data?.items[0]?.itemCode ?? 0, cp: 'C', qty: 1, rate: toNum(data?.items[0]?.salRate) }]);
    setFeedback(null);
  }, [data]);

  useEffect(() => {
    const onHotKey = (e: Event) => {
      if ((e as CustomEvent<string>).detail === 'new') resetNew();
    };
    window.addEventListener('sparksoft:hotkey', onHotKey);
    return () => window.removeEventListener('sparksoft:hotkey', onHotKey);
  }, [resetNew]);

  const partyOptions = useMemo(
    () =>
      (data?.masters ?? []).map((m) => ({
        value: m.code,
        label: m.name,
        meta: m.city || '',
      })),
    [data?.masters],
  );

  const itemOptions = useMemo(
    () =>
      (data?.items ?? []).map((i) => ({
        value: i.itemCode,
        label: `${i.partNo ? `[${i.partNo}] ` : ''}${i.itemName}`,
        meta: `₹${toNum(i.salRate).toFixed(2)}`,
      })),
    [data?.items],
  );

  const grossTotal = useMemo(
    () => lines.reduce((s, l) => s + Number((l.qty * l.rate).toFixed(2)), 0),
    [lines],
  );

  const calc = useMemo(
    () =>
      computeInvoiceTotals({
        grossTotal,
        disr,
        packing,
        stPer,
        scPer,
        frgt,
        roundoff: roundoff === 'Y',
      }),
    [grossTotal, disr, packing, stPer, scPer, frgt, roundoff],
  );

  if (!data) return null;

  const itemMap = new Map(data.items.map((i) => [i.itemCode, i]));
  const masterMap = new Map(data.masters.map((m) => [m.code, m]));

  const updateLine = (idx: number, patch: Partial<BillLineState>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.itemCode !== undefined) {
          const im = itemMap.get(patch.itemCode);
          if (im && patch.rate === undefined) {
            next.rate = toNum(im.salRate);
          }
        }
        return next;
      }),
    );
  };

  const handleSave = async (andPrint = false) => {
    const validLines = lines.filter((l) => l.itemCode > 0 && l.qty > 0);
    if (!partyCode || validLines.length === 0) {
      setFeedback('Select customer account and at least one item line.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salBookCode,
          billNo: billNo ? Number(billNo) : undefined,
          billDate,
          partyCode,
          salesCode,
          disr,
          packing,
          stPer,
          scPer,
          frgt,
          mode,
          cstBill,
          roundoff,
          items: validLines,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);

      setBillNo(String(json.bill.billNo));
      setFeedback(`Saved Sales Bill #${json.bill.billNo} — Net ₹${fmtMoney(json.totals.billAmt)}`);
      await Promise.all([loadBills(), refresh()]);

      if (andPrint) {
        const prRes = await fetch(
          `/api/erp/sales?billNo=${json.bill.billNo}&salBookCode=${json.bill.salBookCode}`,
        );
        if (prRes.ok) {
          const prJson = await prRes.json();
          if (prJson.printable) openPrint(prJson.printable);
        }
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const loadForEdit = async (bNo: number, bookCode: number, printImmediately = false) => {
    const res = await fetch(`/api/erp/sales?billNo=${bNo}&salBookCode=${bookCode}`);
    if (!res.ok) return;
    const json = await res.json();
    if (printImmediately && json.printable) {
      openPrint(json.printable);
      return;
    }
    const b = json.bill;
    setSalBookCode(b.salBookCode);
    setBillNo(String(b.billNo));
    setBillDate(b.billDate);
    setPartyCode(b.partyCode);
    setSalesCode(b.salesCode || 13);
    setMode(b.mode === 'C' ? 'C' : 'H');
    setCstBill(b.cstBill === 'Y' ? 'Y' : 'N');
    setDisr(toNum(b.disr));
    setPacking(toNum(b.packing));
    setStPer(toNum(b.stPer));
    setScPer(toNum(b.scPer));
    setFrgt(toNum(b.frgt));
    setRoundoff(b.roundoff === 'N' ? 'N' : 'Y');
    setLines(
      (json.items ?? []).map((it: { itemCode: number; cp: string; qty: number; rate: string }) => ({
        itemCode: it.itemCode,
        cp: it.cp === 'P' ? 'P' : 'C',
        qty: it.qty,
        rate: toNum(it.rate),
      })),
    );
    setFeedback(`Loaded Bill #${b.billNo} for editing.`);
  };

  const handleDeleteBill = async (bNo: number, bookCode: number) => {
    if (!confirm(`Reverse & Delete Sales Bill #${bNo}?`)) return;
    await fetch(`/api/erp/sales?billNo=${bNo}&salBookCode=${bookCode}`, { method: 'DELETE' });
    setFeedback(`Reversed Bill #${bNo}`);
    await Promise.all([loadBills(), refresh()]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Sales Invoice &amp; Estimate Billing</h1>
          <p className="text-xs text-slate-500">
            Posts `SalesBill`, `SalesItem`, `DayBook (SAL)`, `Billbreakup_Sales` &amp; FG Stock (`ItemMaster.slqty`) atomically
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={resetNew}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> New Bill (Alt+N)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Save className="h-3.5 w-3.5" /> Save Bill
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" /> Save &amp; Print
          </button>
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Invoice Workbench */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 xl:col-span-8">
          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div>
              <label htmlFor="sal-book" className="font-semibold text-slate-700">Book Series</label>
              <select
                id="sal-book"
                value={salBookCode}
                onChange={(e) => setSalBookCode(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value={0}>Default (0)</option>
                {data.salesBooks.map((b) => (
                  <option key={b.salBookCode} value={b.salBookCode}>
                    {b.salBookName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sal-billno" className="font-semibold text-slate-700">Bill No (Auto if blank)</label>
              <input
                id="sal-billno"
                value={billNo}
                onChange={(e) => setBillNo(e.target.value)}
                placeholder="Auto Next"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="sal-billdate" className="font-semibold text-slate-700">Bill Date</label>
              <input
                id="sal-billdate"
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="sal-mode" className="font-semibold text-slate-700">Mode &amp; CST</label>
              <div className="mt-1 flex gap-1.5">
                <select
                  id="sal-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'H' | 'C')}
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="H">Credit (H)</option>
                  <option value="C">Cash (C)</option>
                </select>
                <select
                  name="sal-cst-bill"
                  aria-label="CST Interstate Flag"
                  value={cstBill}
                  onChange={(e) => setCstBill(e.target.value as 'Y' | 'N')}
                  className="w-20 rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="N">Local</option>
                  <option value="Y">CST</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-2">
              <SearchSelect
                label="Customer / Party Account"
                lookupKind="accounts"
                value={partyCode}
                onChange={setPartyCode}
                options={partyOptions}
                placeholder="Select customer (F2)..."
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sal-tax-preset" className="font-semibold text-slate-700">Sales Tax Preset</label>
              <select
                id="sal-tax-preset"
                onChange={(e) => {
                  const st = data.salesTaxes.find((t) => t.code === Number(e.target.value));
                  if (st) {
                    setStPer(toNum(st.taxPer));
                    setScPer(toNum(st.scPer));
                    if (st.salesCode) setSalesCode(st.salesCode);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="">Custom / Manual Rate</option>
                {data.salesTaxes.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.taxType} ({toNum(t.taxPer)}% Tax)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Line Items Grid */}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2.5 py-2 w-8">#</th>
                  <th className="px-2.5 py-2 min-w-52">Finished Goods Item (F2)</th>
                  <th className="px-2.5 py-2 w-24">Unit (C/P)</th>
                  <th className="px-2.5 py-2 w-20 text-right">Qty</th>
                  <th className="px-2.5 py-2 w-28 text-right">Rate</th>
                  <th className="px-2.5 py-2 w-28 text-right">Amount</th>
                  <th className="px-2 py-2 w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => {
                  const amt = Number((line.qty * line.rate).toFixed(2));
                  return (
                    <tr key={idx}>
                      <td className="px-2.5 py-2 font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-2.5 py-1.5">
                        <SearchSelect
                          lookupKind="items"
                          value={line.itemCode}
                          onChange={(c) => updateLine(idx, { itemCode: c })}
                          options={itemOptions}
                          placeholder="Pick item..."
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <select
                          name={`sal-line-unit-${idx}`}
                          aria-label={`Line ${idx + 1} Unit`}
                          value={line.cp}
                          onChange={(e) => updateLine(idx, { cp: e.target.value as 'C' | 'P' })}
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        >
                          <option value="C">Case</option>
                          <option value="P">Pcs</option>
                        </select>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          name={`sal-line-qty-${idx}`}
                          aria-label={`Line ${idx + 1} Quantity`}
                          type="number"
                          min={1}
                          value={line.qty}
                          onChange={(e) => updateLine(idx, { qty: Math.max(1, Number(e.target.value)) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          name={`sal-line-rate-${idx}`}
                          aria-label={`Line ${idx + 1} Rate`}
                          type="number"
                          step="0.01"
                          value={line.rate}
                          onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono font-semibold">
                        {fmtMoney(amt)}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          aria-label={`Remove Line ${idx + 1}`}
                          onClick={() =>
                            setLines((prev) =>
                              prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                            )
                          }
                          className="text-slate-600 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, { itemCode: 0, cp: 'C', qty: 1, rate: 0 }])}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
          >
            <Plus className="h-3.5 w-3.5" /> Add Item Row
          </button>

          {/* Footer Calculations */}
          <div className="grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sal-dis" className="font-semibold text-slate-700">Discount %</label>
                <input
                  id="sal-dis"
                  type="number"
                  step="0.01"
                  value={disr}
                  onChange={(e) => setDisr(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="sal-pack" className="font-semibold text-slate-700">Packing</label>
                <input
                  id="sal-pack"
                  type="number"
                  step="0.01"
                  value={packing}
                  onChange={(e) => setPacking(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="sal-vat" className="font-semibold text-slate-700">VAT / CST %</label>
                <input
                  id="sal-vat"
                  type="number"
                  step="0.01"
                  value={stPer}
                  onChange={(e) => setStPer(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="sal-sc" className="font-semibold text-slate-700">Surcharge %</label>
                <input
                  id="sal-sc"
                  type="number"
                  step="0.01"
                  value={scPer}
                  onChange={(e) => setScPer(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="sal-frgt" className="font-semibold text-slate-700">Freight</label>
                <input
                  id="sal-frgt"
                  type="number"
                  step="0.01"
                  value={frgt}
                  onChange={(e) => setFrgt(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label htmlFor="sal-roundoff" className="flex items-center gap-2 font-semibold text-slate-700">
                  <input
                    id="sal-roundoff"
                    name="roundoff"
                    type="checkbox"
                    checked={roundoff === 'Y'}
                    onChange={(e) => setRoundoff(e.target.checked ? 'Y' : 'N')}
                    className="h-4 w-4 rounded"
                  />
                  Round Off (`Rndo`)
                </label>
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">Gross Total</span>
                <span>₹{fmtMoney(calc.total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Discount ({disr}%)</span>
                <span>-₹{fmtMoney(calc.disAmt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Tax + Surcharge</span>
                <span>₹{fmtMoney(calc.stAmt + calc.scAmt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Round Off</span>
                <span>₹{fmtMoney(calc.rndo)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold text-indigo-700">
                <span>Net Bill Amount</span>
                <span>₹{fmtMoney(calc.billAmt)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Sales Bills Register */}
        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-4">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
            Sales Register ({bills.length} shown)
          </div>
          <div className="max-h-[38rem] divide-y divide-slate-100 overflow-y-auto text-xs">
            {bills.map((b) => {
              const pName = masterMap.get(b.partyCode)?.name ?? `Party #${b.partyCode}`;
              return (
                <div key={`${b.salBookCode}:${b.billNo}`} className="flex items-center justify-between px-3.5 py-2.5 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <span className="font-mono text-indigo-600">#{b.billNo}</span>
                      <span className="truncate">{pName}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {fmtDateIN(b.billDate)} • {b.mode === 'C' ? 'CASH' : 'CREDIT'}
                    </div>
                  </div>
                  <div className="ml-2 flex items-center gap-1.5">
                    <span className="font-mono font-semibold tabular-nums">
                      ₹{fmtMoney(b.billAmt)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Print Bill #${b.billNo}`}
                      onClick={() => void loadForEdit(b.billNo, b.salBookCode, true)}
                      title="Print Bill"
                      className="rounded p-1 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadForEdit(b.billNo, b.salBookCode, false)}
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium hover:bg-slate-100"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete Bill #${b.billNo}`}
                      onClick={() => void handleDeleteBill(b.billNo, b.salBookCode)}
                      className="rounded p-1 text-slate-600 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
