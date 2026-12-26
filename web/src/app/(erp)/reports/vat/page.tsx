'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Save } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtDateIN, fmtMoney, toNum } from '@/lib/format';

interface VatPayload {
  annexI: Array<{
    sNo: number;
    name: string;
    tinNumber: string;
    invoiceNo: string;
    invoiceDate: string;
    saleValue: number;
    taxRate: number;
    taxPaid: number;
    salesCategory: string;
  }>;
  annexII: Array<{
    sNo: number;
    name: string;
    tinNumber: string;
    invoiceNo: string;
    invoiceDate: string;
    purchaseValue: number;
    taxRate: number;
    vatCstPaid: number;
  }>;
  annexIII: Array<{
    sNo: number;
    name: string;
    turnover: number;
    exempted: number;
  }>;
}

export default function VatReportsPage() {
  const { data } = useErp();
  const [tab, setTab] = useState<'annex1' | 'annex2' | 'annex3' | 'cform' | 'formxx' | 'journal'>('annex1');
  const [fromDateOverride, setFromDateOverride] = useState<string | null>(null);
  const [toDateOverride, setToDateOverride] = useState<string | null>(null);
  const [vatData, setVatData] = useState<VatPayload | null>(null);
  const [cforms, setCforms] = useState<Array<Record<string, unknown>>>([]);
  const [formXxRows, setFormXxRows] = useState<Array<Record<string, unknown>>>([]);
  const [journalRows, setJournalRows] = useState<Array<Record<string, unknown>>>([]);

  const [fxNo, setFxNo] = useState('');
  const [fxBill, setFxBill] = useState('');
  const [fxQty, setFxQty] = useState(0);
  const [fxAmt, setFxAmt] = useState(0);

  const [vjAdj, setVjAdj] = useState('ITC Reversal');
  const [vjIn, setVjIn] = useState(0);
  const [vjOut, setVjOut] = useState(0);

  const fromDate = fromDateOverride ?? data?.ctx.fiscalFromDate ?? '';
  const toDate = toDateOverride ?? data?.ctx.fiscalToDate ?? '';
  const setFromDate = setFromDateOverride;
  const setToDate = setToDateOverride;

  const loadAll = useCallback(() => {
    if (!fromDate || !toDate) return;
    fetch(`/api/erp/reports?type=vat_register&fromDate=${fromDate}&toDate=${toDate}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setVatData);
    fetch(`/api/erp/reports?type=cform&fromDate=${fromDate}&toDate=${toDate}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setCforms(j?.rows ?? []));
    fetch('/api/erp/reports?type=form_xx')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setFormXxRows(j?.rows ?? []));
    fetch('/api/erp/reports?type=vat_journal')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setJournalRows(j?.rows ?? []));
  }, [fromDate, toDate]);

  useEffect(() => {
    if (!fromDate || !toDate) return;
    let cancelled = false;
    Promise.all([
      fetch(`/api/erp/reports?type=vat_register&fromDate=${fromDate}&toDate=${toDate}`).then((r) =>
        r.ok ? r.json() : null,
      ),
      fetch(`/api/erp/reports?type=cform&fromDate=${fromDate}&toDate=${toDate}`).then((r) =>
        r.ok ? r.json() : null,
      ),
      fetch('/api/erp/reports?type=form_xx').then((r) => (r.ok ? r.json() : null)),
      fetch('/api/erp/reports?type=vat_journal').then((r) => (r.ok ? r.json() : null)),
    ]).then(([v, cf, fx, vj]) => {
      if (cancelled) return;
      setVatData(v);
      setCforms(cf?.rows ?? []);
      setFormXxRows(fx?.rows ?? []);
      setJournalRows(vj?.rows ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [fromDate, toDate]);

  if (!data) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">TN-VAT Registers, C-Forms &amp; E-Filing Excel</h1>
          <p className="text-xs text-slate-500">
            Matches `EFILING_New.xls` (10-col Annex I–IV) &amp; `EFILING.xls` (8-col) with per-rate TOTAL rows
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/erp/export?type=efiling_new&fromDate=${fromDate}&toDate=${toDate}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" /> EFILING_New (.xlsx)
          </a>
          <a
            href={`/api/erp/export?type=efiling_old&fromDate=${fromDate}&toDate=${toDate}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> EFILING Legacy 8-Col (.xlsx)
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <div className="flex gap-3">
          <input
            name="vat-from-date"
            aria-label="VAT Report From Date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1 font-mono"
          />
          <input
            name="vat-to-date"
            aria-label="VAT Report To Date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1 font-mono"
          />
        </div>
        <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 font-medium">
          {(
            [
              ['annex1', `Annex I Sales (${vatData?.annexI.length ?? 0})`],
              ['annex2', `Annex II Purchase (${vatData?.annexII.length ?? 0})`],
              ['annex3', `Annex III (${vatData?.annexIII.length ?? 0})`],
              ['cform', `C-Forms (${cforms.length})`],
              ['formxx', `Form XX (${formXxRows.length})`],
              ['journal', `VAT Journal (${journalRows.length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded px-2.5 py-1 ${tab === k ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {tab === 'annex1' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">SNo</th>
                <th className="px-3 py-2">Buyer Name</th>
                <th className="px-3 py-2">TIN</th>
                <th className="px-3 py-2">Invoice #</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Sale Value</th>
                <th className="px-3 py-2 text-right">Rate %</th>
                <th className="px-3 py-2 text-right">Tax Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(vatData?.annexI ?? []).map((r) => (
                <tr key={r.sNo}>
                  <td className="px-3 py-2 font-mono">{r.sNo}</td>
                  <td className="px-3 py-2 font-medium">{r.name}</td>
                  <td className="px-3 py-2 font-mono">{r.tinNumber}</td>
                  <td className="px-3 py-2 font-mono">{r.invoiceNo}</td>
                  <td className="px-3 py-2 font-mono">{r.invoiceDate}</td>
                  <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(r.saleValue)}</td>
                  <td className="px-3 py-2 text-right font-mono">{r.taxRate}%</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">₹{fmtMoney(r.taxPaid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'annex2' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">SNo</th>
                <th className="px-3 py-2">Seller Name</th>
                <th className="px-3 py-2">TIN</th>
                <th className="px-3 py-2">Inv #</th>
                <th className="px-3 py-2 text-right">Purchase Value</th>
                <th className="px-3 py-2 text-right">Rate %</th>
                <th className="px-3 py-2 text-right">VAT Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(vatData?.annexII ?? []).map((r) => (
                <tr key={r.sNo}>
                  <td className="px-3 py-2 font-mono">{r.sNo}</td>
                  <td className="px-3 py-2 font-medium">{r.name}</td>
                  <td className="px-3 py-2 font-mono">{r.tinNumber || '-'}</td>
                  <td className="px-3 py-2 font-mono">{r.invoiceNo}</td>
                  <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(r.purchaseValue)}</td>
                  <td className="px-3 py-2 text-right font-mono">{r.taxRate}%</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">₹{fmtMoney(r.vatCstPaid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'annex3' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-[34rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">SNo</th>
                  <th className="px-3 py-2">Party Name</th>
                  <th className="px-3 py-2 text-right">Turnover</th>
                  <th className="px-3 py-2 text-right">Exempted / Unregistered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(vatData?.annexIII ?? []).slice(0, 250).map((r) => (
                  <tr key={r.sNo}>
                    <td className="px-3 py-2 font-mono">{r.sNo}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(r.turnover)}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(r.exempted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'cform' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
          <div className="font-bold text-slate-800 uppercase mb-2">Interstate CST Bills (`cstbill = Y`)</div>
          {cforms.length === 0 ? (
            <p className="py-6 text-center text-slate-500">No CST interstate sales bills marked in this period.</p>
          ) : (
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50">
                  <th className="px-3 py-2">Bill #</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Form No</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {cforms.map((c, idx) => (
                  <tr key={idx} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono">{String(c.billNo)}</td>
                    <td className="px-3 py-2 font-mono">{fmtDateIN(String(c.billDate))}</td>
                    <td className="px-3 py-2 font-mono">{String(c.formNo || 'Pending')}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{fmtMoney(toNum(String(c.billAmt)))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {tab === 'formxx' ? (
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await fetch('/api/erp/utility', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'add_form_xx',
                  date1: toDate,
                  formNo: fxNo,
                  billNo: fxBill,
                  qty: fxQty,
                  amount: fxAmt,
                }),
              });
              setFxNo('');
              setFxBill('');
              loadAll();
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="font-bold uppercase text-slate-800">Add Form XX / JJ Transit Dispatch</div>
            <input
              required
              name="form-xx-no"
              aria-label="Form XX No"
              value={fxNo}
              onChange={(e) => setFxNo(e.target.value)}
              placeholder="Form XX No"
              className="w-full rounded border border-slate-300 px-3 py-1.5"
            />
            <input
              required
              name="form-xx-billno"
              aria-label="Bill No"
              value={fxBill}
              onChange={(e) => setFxBill(e.target.value)}
              placeholder="Bill No"
              className="w-full rounded border border-slate-300 px-3 py-1.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                name="form-xx-qty"
                aria-label="Form XX Quantity"
                type="number"
                value={fxQty}
                onChange={(e) => setFxQty(Number(e.target.value))}
                placeholder="Qty"
                className="rounded border border-slate-300 px-3 py-1.5 font-mono"
              />
              <input
                name="form-xx-amount"
                aria-label="Form XX Amount"
                type="number"
                step="0.01"
                value={fxAmt}
                onChange={(e) => setFxAmt(Number(e.target.value))}
                placeholder="Amount"
                className="rounded border border-slate-300 px-3 py-1.5 font-mono"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white">
              <Save className="h-3.5 w-3.5" /> Save Form XX
            </button>
          </form>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="font-bold uppercase text-slate-800 mb-2">Form XX Register</div>
            {formXxRows.map((r, i) => (
              <div key={i} className="flex justify-between border-t border-slate-100 py-1.5">
                <span>Form {String(r.formNo)} • Bill {String(r.billNo)}</span>
                <span className="font-mono">₹{fmtMoney(String(r.amount))}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'journal' ? (
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await fetch('/api/erp/utility', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'add_vat_journal',
                  vatDate: toDate,
                  adjType: vjAdj,
                  inAmt: vjIn,
                  outAmt: vjOut,
                }),
              });
              setVjIn(0);
              setVjOut(0);
              loadAll();
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="font-bold uppercase text-slate-800">Add VAT Adjustment Journal</div>
            <input
              name="vat-journal-type"
              aria-label="VAT Adjustment Type"
              value={vjAdj}
              onChange={(e) => setVjAdj(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                name="vat-journal-in"
                aria-label="Input Credit Adjustment"
                type="number"
                step="0.01"
                value={vjIn}
                onChange={(e) => setVjIn(Number(e.target.value))}
                placeholder="Input Credit Adj"
                className="rounded border border-slate-300 px-3 py-1.5 font-mono"
              />
              <input
                name="vat-journal-out"
                aria-label="Output Tax Adjustment"
                type="number"
                step="0.01"
                value={vjOut}
                onChange={(e) => setVjOut(Number(e.target.value))}
                placeholder="Output Tax Adj"
                className="rounded border border-slate-300 px-3 py-1.5 font-mono"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white">
              <Save className="h-3.5 w-3.5" /> Save VAT Journal
            </button>
          </form>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="font-bold uppercase text-slate-800 mb-2">VAT Adjustments</div>
            {journalRows.map((r, i) => (
              <div key={i} className="flex justify-between border-t border-slate-100 py-1.5">
                <span>{String(r.adjType)}</span>
                <span className="font-mono">
                  In: ₹{fmtMoney(String(r.inAmt))} / Out: ₹{fmtMoney(String(r.outAmt))}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
