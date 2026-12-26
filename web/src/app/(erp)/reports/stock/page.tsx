'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Search } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney, toNum } from '@/lib/format';
import { formatTabularTextReport } from '@/lib/services/print-format';

interface FgStockRow {
  itemCode: number;
  partNo: string;
  itemName: string;
  catCode: number;
  unit: number;
  unitName: string;
  opPieces: number;
  prPieces: number;
  slPieces: number;
  slrPieces: number;
  closingPieces: number;
  closingCases: number;
  closingLoosePcs: number;
  salRate: number;
  xrate: number;
  stockValue: number;
  reorderLevel: number;
  belowReorder: boolean;
}

interface RmStockRow {
  itemCode: number;
  itemName: string;
  opQty: number;
  prQty: number;
  prrQty: number;
  conQty: number;
  salEntQty: number;
  closingQty: number;
}

interface MovementPayload {
  openingQty: number;
  closingQty: number;
  movements: Array<{
    date: string;
    type: string;
    refNo: string;
    partyOrDesc: string;
    inQty: number;
    outQty: number;
    rate: number;
    runningQty: number;
  }>;
}

export default function StockReportsPage() {
  const { data, openPrint } = useErp();
  const [tab, setTab] = useState<'fg' | 'raw' | 'ledger'>('fg');
  const [q, setQ] = useState('');
  const [catCode, setCatCode] = useState('');
  const [fgRows, setFgRows] = useState<FgStockRow[]>([]);
  const [rmRows, setRmRows] = useState<RmStockRow[]>([]);

  const [ledgerKind, setLedgerKind] = useState<'fg' | 'raw'>('fg');
  const [ledgerItemOverride, setLedgerItemOverride] = useState<number | null>(null);
  const [ledgerData, setLedgerData] = useState<MovementPayload | null>(null);

  const ledgerItemCode =
    ledgerItemOverride ??
    (ledgerKind === 'fg' ? data?.items[0]?.itemCode ?? 0 : data?.materials[0]?.itemCode ?? 0);
  const setLedgerItemCode = setLedgerItemOverride;

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    fetch(`/api/erp/reports?type=stock_fg${catCode ? `&catCode=${catCode}` : ''}&q=${encodeURIComponent(q)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setFgRows(j?.rows ?? []);
      });
    fetch(`/api/erp/reports?type=stock_raw&q=${encodeURIComponent(q)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setRmRows(j?.rows ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [data, q, catCode]);

  useEffect(() => {
    if (!ledgerItemCode) return;
    let cancelled = false;
    fetch(`/api/erp/reports?type=stock_ledger&itemKind=${ledgerKind}&itemCode=${ledgerItemCode}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setLedgerData(j);
      });
    return () => {
      cancelled = true;
    };
  }, [ledgerKind, ledgerItemCode]);

  const itemOptions = useMemo(() => {
    if (!data) return [];
    if (ledgerKind === 'fg') {
      return data.items.map((i) => ({ value: i.itemCode, label: i.itemName, meta: i.partNo ?? '' }));
    }
    return data.materials.map((m) => ({ value: m.itemCode, label: m.itemName }));
  }, [data, ledgerKind]);

  if (!data) return null;

  const totalFgVal = fgRows.reduce((s, r) => s + r.stockValue, 0);

  const printStock = () => {
    if (tab === 'fg') {
      openPrint(
        formatTabularTextReport({
          companyName: data.ctx.companyName,
          title: 'FINISHED GOODS STOCK STATEMENT',
          subtitle: `FY ${data.ctx.fiscalYearLabel}`,
          columns: [
            { key: 'code', label: 'Code', width: 6 },
            { key: 'name', label: 'Item Name', width: 28 },
            { key: 'op', label: 'OpPcs', width: 8, align: 'right' },
            { key: 'in', label: 'InPcs', width: 8, align: 'right' },
            { key: 'out', label: 'OutPcs', width: 8, align: 'right' },
            { key: 'cl', label: 'Close', width: 12, align: 'right' },
            { key: 'val', label: 'Value', width: 12, align: 'right' },
          ],
          rows: fgRows.slice(0, 300).map((r) => ({
            code: r.itemCode,
            name: r.itemName,
            op: r.opPieces,
            in: r.prPieces + r.slrPieces,
            out: r.slPieces,
            cl: `${r.closingCases}C ${r.closingLoosePcs}P`,
            val: r.stockValue,
          })),
          summaryLines: [{ label: 'Total Estimated FG Stock Value', value: fmtMoney(totalFgVal) }],
        }),
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Inventory &amp; Dual Stock Reports</h1>
          <p className="text-xs text-slate-500">
            Finished Goods (`ItemMaster` Case+Pcs), Raw Materials (`MaterialMaster`), &amp; `ItemLedger` movement history
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['fg', `Finished Goods (${fgRows.length})`],
                ['raw', `Raw Materials (${rmRows.length})`],
                ['ledger', 'Item Stock Ledger'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-md px-3 py-1.5 ${tab === k ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {tab === 'fg' ? (
            <button
              type="button"
              onClick={printStock}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Printer className="h-3.5 w-3.5" /> Print Stock
            </button>
          ) : null}
        </div>
      </div>

      {tab !== 'ledger' ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <div className="flex flex-1 items-center gap-2">
            <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <input
              name="stock-filter-query"
              aria-label="Filter items by code, part no, or name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter items by code, part no, or name..."
              className="flex-1 outline-none"
            />
          </div>
          {tab === 'fg' ? (
            <>
              <select
                name="stock-filter-cat"
                aria-label="Filter by stock category"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="">All Categories</option>
                {data.categories.map((c) => (
                  <option key={c.catCode} value={c.catCode}>
                    {c.catName}
                  </option>
                ))}
              </select>
              <div className="rounded-lg bg-indigo-50 px-3 py-1.5 font-mono font-bold text-indigo-800">
                Valuation: ₹{fmtMoney(totalFgVal)}
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {tab === 'fg' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Part No</th>
                  <th className="px-3 py-2">Item Name</th>
                  <th className="px-3 py-2 text-right">Opening Pcs</th>
                  <th className="px-3 py-2 text-right">Packed / Pur</th>
                  <th className="px-3 py-2 text-right">Sold Pcs</th>
                  <th className="px-3 py-2 text-right">Closing (C / P)</th>
                  <th className="px-3 py-2 text-right">Value (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fgRows.map((r) => (
                  <tr key={r.itemCode} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-500">{r.itemCode}</td>
                    <td className="px-3 py-2 font-mono">{r.partNo || '-'}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {r.itemName}
                      {r.belowReorder ? (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                          Low
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{r.opPieces}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      {r.prPieces + r.slrPieces}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-rose-700">{r.slPieces}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {r.closingCases}C {r.closingLoosePcs}P ({r.closingPieces})
                    </td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(r.stockValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'raw' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Material Name</th>
                <th className="px-3 py-2 text-right">Opening</th>
                <th className="px-3 py-2 text-right">Purchased</th>
                <th className="px-3 py-2 text-right">Pur Ret</th>
                <th className="px-3 py-2 text-right">Consumed</th>
                <th className="px-3 py-2 text-right">Closing Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {rmRows.map((r) => (
                <tr key={r.itemCode} className="hover:bg-slate-50">
                  <td className="px-3 py-2 text-slate-500">{r.itemCode}</td>
                  <td className="px-3 py-2 font-sans font-medium text-slate-900">{r.itemName}</td>
                  <td className="px-3 py-2 text-right">{r.opQty.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right text-emerald-700">{r.prQty.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right">{r.prrQty.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right text-rose-700">{r.conQty.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right font-bold">{r.closingQty.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'ledger' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-4">
            <div>
              <label htmlFor="stk-kind" className="font-semibold text-slate-700">Stock Type</label>
              <select
                id="stk-kind"
                value={ledgerKind}
                onChange={(e) => {
                  const next = e.target.value as 'fg' | 'raw';
                  setLedgerKind(next);
                  setLedgerItemCode(
                    next === 'fg'
                      ? data.items[0]?.itemCode ?? 0
                      : data.materials[0]?.itemCode ?? 0,
                  );
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="fg">Finished Goods</option>
                <option value="raw">Raw Materials</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <SearchSelect
                label="Select Item (F2)"
                lookupKind={ledgerKind === 'fg' ? 'items' : 'materials'}
                value={ledgerItemCode}
                onChange={setLedgerItemCode}
                options={itemOptions}
              />
            </div>
          </div>

          {ledgerData ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold">
                <span>Opening Balance: {toNum(ledgerData.openingQty)}</span>
                <span>Closing Stock: {toNum(ledgerData.closingQty)}</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Ref #</th>
                    <th className="px-3 py-2">Particulars</th>
                    <th className="px-3 py-2 text-right">In Qty</th>
                    <th className="px-3 py-2 text-right">Out Qty</th>
                    <th className="px-3 py-2 text-right">Running Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerData.movements.map((m, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono">{fmtDateIN(m.date)}</td>
                      <td className="px-3 py-2 font-mono">{m.type}</td>
                      <td className="px-3 py-2 font-mono">{m.refNo}</td>
                      <td className="px-3 py-2">{m.partyOrDesc}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">
                        {m.inQty || ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-rose-700">
                        {m.outQty || ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">
                        {m.runningQty}
                      </td>
                    </tr>
                  ))}
                  {ledgerData.movements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        No movement transactions recorded for this item.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
