'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, toNum } from '@/lib/format';

interface PackRow {
  id: number;
  packNo: number;
  packDate: string;
  itemCode: number;
  cases: number;
  pcs: number;
  partNo: string | null;
}

interface ConsumptionRow {
  id: number;
  conNo: number;
  conDate: string;
  itemCode: number;
  qty: string;
  rate: string;
}

export default function ProductionPage() {
  const { data, refresh } = useErp();
  const [tab, setTab] = useState<'packing' | 'consumption'>('packing');
  const [packs, setPacks] = useState<PackRow[]>([]);
  const [consumptions, setConsumptions] = useState<ConsumptionRow[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [packDateOverride, setPackDateOverride] = useState<string | null>(null);
  const packDate = packDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setPackDate = setPackDateOverride;
  const [packLines, setPackLines] = useState([{ itemCode: 0, cases: 1, pcs: 0 }]);

  const [conDateOverride, setConDateOverride] = useState<string | null>(null);
  const conDate = conDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setConDate = setConDateOverride;
  const [conLines, setConLines] = useState([{ itemCode: 0, qty: 1, rate: 0 }]);

  const loadData = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      fetch('/api/erp/packing?kind=packing', { cache: 'no-store' }),
      fetch('/api/erp/packing?kind=consumption', { cache: 'no-store' }),
    ]);
    if (pRes.ok) setPacks((await pRes.json()).rows ?? []);
    if (cRes.ok) setConsumptions((await cRes.json()).rows ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/erp/packing?kind=packing', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/erp/packing?kind=consumption', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : null,
      ),
    ]).then(([pJson, cJson]) => {
      if (cancelled) return;
      if (pJson?.rows) setPacks(pJson.rows);
      if (cJson?.rows) setConsumptions(cJson.rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const fgOptions = useMemo(
    () =>
      (data?.items ?? []).map((i) => ({
        value: i.itemCode,
        label: i.itemName,
        meta: `${i.partNo || ''} (${i.unit} ${i.unitName})`,
      })),
    [data?.items],
  );

  const rmOptions = useMemo(
    () => (data?.materials ?? []).map((m) => ({ value: m.itemCode, label: m.itemName })),
    [data?.materials],
  );

  if (!data) return null;
  const fgMap = new Map(data.items.map((i) => [i.itemCode, i]));
  const rmMap = new Map(data.materials.map((m) => [m.itemCode, m]));

  const submitPacking = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = packLines.filter((l) => l.itemCode > 0 && (l.cases > 0 || l.pcs > 0));
    if (valid.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/erp/packing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'packing', packDate, lines: valid }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved Packing #${json.packNo} (${json.linesCount} line(s))`);
      setPackLines([{ itemCode: 0, cases: 1, pcs: 0 }]);
      await Promise.all([loadData(), refresh()]);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Packing save failed');
    } finally {
      setBusy(false);
    }
  };

  const submitConsumption = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = conLines.filter((l) => l.itemCode > 0 && l.qty > 0);
    if (valid.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/erp/packing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'consumption', conDate, lines: valid }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved Raw Material Consumption #${json.conNo}`);
      setConLines([{ itemCode: 0, qty: 1, rate: 0 }]);
      await Promise.all([loadData(), refresh()]);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Consumption save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Production: Packing &amp; Consumption</h1>
          <p className="text-xs text-slate-500">
            Finished Goods Packing (`FrmPack` → updates `ItemMaster`) &amp; Raw Material Consumption (`FrmCon` → updates `MaterialMaster`)
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('packing')}
            className={`rounded-md px-3 py-1.5 ${tab === 'packing' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            FG Packing Entry
          </button>
          <button
            type="button"
            onClick={() => setTab('consumption')}
            className={`rounded-md px-3 py-1.5 ${tab === 'consumption' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Raw Material Consumption
          </button>
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      {tab === 'packing' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <form onSubmit={submitPacking} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 uppercase">Record FG Packing</span>
              <input
                name="pack-date"
                aria-label="Packing Date"
                type="date"
                value={packDate}
                onChange={(e) => setPackDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-mono"
              />
            </div>
            <div className="space-y-2.5">
              {packLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end rounded-lg border border-slate-100 bg-slate-50 p-2">
                  <div className="col-span-6">
                    <SearchSelect
                      label={idx === 0 ? 'FG Item' : undefined}
                      lookupKind="items"
                      value={l.itemCode}
                      onChange={(c) =>
                        setPackLines((prev) => prev.map((x, i) => (i === idx ? { ...x, itemCode: c } : x)))
                      }
                      options={fgOptions}
                    />
                  </div>
                  <div className="col-span-3">
                    <label htmlFor={`pack-cases-${idx}`} className="text-[11px] font-medium text-slate-600">Cases</label>
                    <input
                      id={`pack-cases-${idx}`}
                      type="number"
                      min={0}
                      value={l.cases}
                      onChange={(e) =>
                        setPackLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, cases: Number(e.target.value) } : x)),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                    />
                  </div>
                  <div className="col-span-3">
                    <label htmlFor={`pack-pcs-${idx}`} className="text-[11px] font-medium text-slate-600">Loose Pcs</label>
                    <input
                      id={`pack-pcs-${idx}`}
                      type="number"
                      min={0}
                      value={l.pcs}
                      onChange={(e) =>
                        setPackLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, pcs: Number(e.target.value) } : x)),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setPackLines((p) => [...p, { itemCode: 0, cases: 1, pcs: 0 }])}
                className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
              >
                <Save className="h-3.5 w-3.5" /> Post Packing
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
              Packing Register ({packs.length})
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Pack #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Finished Goods Item</th>
                    <th className="px-3 py-2 text-right">Cases</th>
                    <th className="px-3 py-2 text-right">Pcs</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {packs.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono">{p.packNo}</td>
                      <td className="px-3 py-2 font-mono">{fmtDateIN(p.packDate)}</td>
                      <td className="px-3 py-2 font-medium">
                        {fgMap.get(p.itemCode)?.itemName ?? `#${p.itemCode}`}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{p.cases}</td>
                      <td className="px-3 py-2 text-right font-mono">{p.pcs}</td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          aria-label={`Reverse Packing #${p.packNo}`}
                          onClick={async () => {
                            if (!confirm(`Reverse Packing #${p.packNo}?`)) return;
                            await fetch(`/api/erp/packing?packNo=${p.packNo}`, { method: 'DELETE' });
                            await Promise.all([loadData(), refresh()]);
                          }}
                          className="text-slate-600 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <form onSubmit={submitConsumption} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 uppercase">Raw Material Issue / Consumption</span>
              <input
                name="con-date"
                aria-label="Consumption Date"
                type="date"
                value={conDate}
                onChange={(e) => setConDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-mono"
              />
            </div>
            <div className="space-y-2.5">
              {conLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end rounded-lg border border-slate-100 bg-slate-50 p-2">
                  <div className="col-span-6">
                    <SearchSelect
                      label={idx === 0 ? 'Raw Material' : undefined}
                      lookupKind="materials"
                      value={l.itemCode}
                      onChange={(c) =>
                        setConLines((prev) => prev.map((x, i) => (i === idx ? { ...x, itemCode: c } : x)))
                      }
                      options={rmOptions}
                    />
                  </div>
                  <div className="col-span-3">
                    <label htmlFor={`con-qty-${idx}`} className="text-[11px] font-medium text-slate-600">Qty</label>
                    <input
                      id={`con-qty-${idx}`}
                      type="number"
                      step="0.001"
                      value={l.qty}
                      onChange={(e) =>
                        setConLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                    />
                  </div>
                  <div className="col-span-3">
                    <label htmlFor={`con-rate-${idx}`} className="text-[11px] font-medium text-slate-600">Rate</label>
                    <input
                      id={`con-rate-${idx}`}
                      type="number"
                      step="0.01"
                      value={l.rate}
                      onChange={(e) =>
                        setConLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) } : x)),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setConLines((p) => [...p, { itemCode: 0, qty: 1, rate: 0 }])}
                className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add Material
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
              >
                <Save className="h-3.5 w-3.5" /> Post Consumption
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
              Consumption Log ({consumptions.length})
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Con #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Material</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {consumptions.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono">{c.conNo}</td>
                      <td className="px-3 py-2 font-mono">{fmtDateIN(c.conDate)}</td>
                      <td className="px-3 py-2 font-medium">
                        {rmMap.get(c.itemCode)?.itemName ?? `#${c.itemCode}`}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{toNum(c.qty).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono">{toNum(c.rate).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
