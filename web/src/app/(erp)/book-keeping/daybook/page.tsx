'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Printer, Save } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney, toNum } from '@/lib/format';
import { formatTabularTextReport } from '@/lib/services/print-format';

interface DayBookRow {
  id: number;
  recNo: number;
  date1: string;
  code: number;
  part: string | null;
  part1: string | null;
  amount: string;
  dc: string;
  vouNo: number;
  type: string;
}

interface DayTotRow {
  id: number;
  tdate: string;
  opCash: string;
  totalDebit: string;
  totalCredit: string;
  clCash: string;
}

export default function DayBookPage() {
  const { data, refresh, openPrint } = useErp();
  const [tab, setTab] = useState<'daybook' | 'cashbook' | 'journal'>('daybook');
  const [fromDateOverride, setFromDateOverride] = useState<string | null>(null);
  const [toDateOverride, setToDateOverride] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('');
  const [rows, setRows] = useState<DayBookRow[]>([]);
  const [cashRows, setCashRows] = useState<DayTotRow[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Journal entry (`PL`) state
  const [jDateOverride, setJDateOverride] = useState<string | null>(null);
  const [jLines, setJLines] = useState([
    { code: 0, dc: 'D' as 'D' | 'C', amount: 0, part: '' },
    { code: 0, dc: 'C' as 'D' | 'C', amount: 0, part: '' },
  ]);

  const fromDate = fromDateOverride ?? data?.ctx.fiscalFromDate ?? '';
  const toDate = toDateOverride ?? data?.ctx.fiscalToDate ?? '';
  const jDate = jDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setFromDate = setFromDateOverride;
  const setToDate = setToDateOverride;
  const setJDate = setJDateOverride;

  const loadBooks = useCallback(async () => {
    if (!fromDate || !toDate) return;
    const [dbRes, cbRes] = await Promise.all([
      fetch(
        `/api/erp/bookkeeping?view=daybook&fromDate=${fromDate}&toDate=${toDate}${
          typeFilter ? `&type=${typeFilter}` : ''
        }`,
      ),
      fetch(`/api/erp/bookkeeping?view=cashbook&fromDate=${fromDate}&toDate=${toDate}`),
    ]);
    if (dbRes.ok) setRows((await dbRes.json()).rows ?? []);
    if (cbRes.ok) setCashRows((await cbRes.json()).rows ?? []);
  }, [fromDate, toDate, typeFilter]);

  useEffect(() => {
    if (!fromDate || !toDate) return;
    let cancelled = false;
    Promise.all([
      fetch(
        `/api/erp/bookkeeping?view=daybook&fromDate=${fromDate}&toDate=${toDate}${
          typeFilter ? `&type=${typeFilter}` : ''
        }`,
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/erp/bookkeeping?view=cashbook&fromDate=${fromDate}&toDate=${toDate}`).then((r) =>
        r.ok ? r.json() : null,
      ),
    ]).then(([dbJson, cbJson]) => {
      if (cancelled) return;
      if (dbJson?.rows) setRows(dbJson.rows);
      if (cbJson?.rows) setCashRows(cbJson.rows);
    });
    return () => {
      cancelled = true;
    };
  }, [fromDate, toDate, typeFilter]);

  const accountOptions = useMemo(
    () => (data?.masters ?? []).map((m) => ({ value: m.code, label: m.name, meta: m.city ?? '' })),
    [data?.masters],
  );

  if (!data) return null;
  const masterMap = new Map(data.masters.map((m) => [m.code, m]));

  const drTotal = rows
    .filter((r) => r.dc === 'D')
    .reduce((s, r) => s + toNum(r.amount), 0);
  const crTotal = rows
    .filter((r) => r.dc === 'C')
    .reduce((s, r) => s + toNum(r.amount), 0);

  const handlePrintDayBook = () => {
    const doc = formatTabularTextReport({
      companyName: data.ctx.companyName,
      title: `DAY BOOK REGISTER (${typeFilter || 'ALL TYPES'})`,
      subtitle: `${fmtDateIN(fromDate)} to ${fmtDateIN(toDate)}`,
      columns: [
        { key: 'date', label: 'Date', width: 10 },
        { key: 'type', label: 'Typ', width: 4 },
        { key: 'account', label: 'Account Head', width: 28 },
        { key: 'part', label: 'Narration', width: 24 },
        { key: 'debit', label: 'Debit', width: 12, align: 'right' },
        { key: 'credit', label: 'Credit', width: 12, align: 'right' },
      ],
      rows: rows.slice(0, 300).map((r) => ({
        date: fmtDateIN(r.date1),
        type: r.type,
        account: masterMap.get(r.code)?.name ?? `#${r.code}`,
        part: r.part ?? '',
        debit: r.dc === 'D' ? toNum(r.amount) : '',
        credit: r.dc === 'C' ? toNum(r.amount) : '',
      })),
      summaryLines: [
        { label: 'Total Debits', value: fmtMoney(drTotal) },
        { label: 'Total Credits', value: fmtMoney(crTotal) },
      ],
    });
    openPrint(doc);
  };

  const submitJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const valid = jLines.filter((l) => l.code > 0 && l.amount > 0);
    if (valid.length < 2) {
      setFeedback('Journal entry needs at least two balanced rows.');
      return;
    }
    const res = await fetch('/api/erp/bookkeeping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'journal', date1: jDate, type: 'PL', lines: valid }),
    });
    const json = await res.json();
    if (!res.ok) {
      setFeedback(json.error);
      return;
    }
    setFeedback(`Posted Journal Voucher #${json.vouNo} (₹${fmtMoney(json.amount)} balanced).`);
    setJLines([
      { code: 0, dc: 'D', amount: 0, part: '' },
      { code: 0, dc: 'C', amount: 0, part: '' },
    ]);
    await Promise.all([loadBooks(), refresh()]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Day Book, Cash Book &amp; Journal Vouchers</h1>
          <p className="text-xs text-slate-500">
            Double-entry `DayBook` register, `day_tot` running Cash Balance (`clcash = opcash - dr + cr`), &amp; `PL` Journal
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['daybook', `Day Book (${rows.length})`],
                ['cashbook', `Cash Book (${cashRows.length})`],
                ['journal', 'New Journal (PL)'],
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
          <button
            type="button"
            onClick={handlePrintDayBook}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
        <div>
          <label htmlFor="db-from-date" className="font-semibold text-slate-700">From Date</label>
          <input
            id="db-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
        </div>
        <div>
          <label htmlFor="db-to-date" className="font-semibold text-slate-700">To Date</label>
          <input
            id="db-to-date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
        </div>
        <div>
          <label htmlFor="db-type-filter" className="font-semibold text-slate-700">Voucher Type</label>
          <select
            id="db-type-filter"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2.5 py-1.5"
          >
            <option value="">All Types</option>
            <option value="SAL">SAL — Sales</option>
            <option value="PUR">PUR — Raw Purchase</option>
            <option value="PFG">PFG — FG Purchase</option>
            <option value="REC">REC — Receipts</option>
            <option value="PAY">PAY — Payments</option>
            <option value="PL">PL — Journal / Notes</option>
          </select>
        </div>
        <div className="ml-auto flex gap-4 font-mono">
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Shown Debit</div>
            <div className="font-bold text-slate-900">₹{fmtMoney(drTotal)}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Shown Credit</div>
            <div className="font-bold text-emerald-700">₹{fmtMoney(crTotal)}</div>
          </div>
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      {tab === 'daybook' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Vou #</th>
                  <th className="px-3 py-2">Account Head</th>
                  <th className="px-3 py-2">Particulars</th>
                  <th className="px-3 py-2 text-right">Debit (Dr)</th>
                  <th className="px-3 py-2 text-right">Credit (Cr)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{fmtDateIN(r.date1)}</td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                        {r.type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-500">{r.vouNo || '-'}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {masterMap.get(r.code)?.name ?? `Code #${r.code}`}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {[r.part, r.part1].filter((x) => x && x.trim()).join(' • ')}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {r.dc === 'D' ? `₹${fmtMoney(r.amount)}` : ''}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                      {r.dc === 'C' ? `₹${fmtMoney(r.amount)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'cashbook' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5 text-right">Opening Cash</th>
                <th className="px-4 py-2.5 text-right">Day Debits (-)</th>
                <th className="px-4 py-2.5 text-right">Day Credits (+)</th>
                <th className="px-4 py-2.5 text-right">Closing Cash Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {cashRows.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">{fmtDateIN(c.tdate)}</td>
                  <td className="px-4 py-2 text-right">₹{fmtMoney(c.opCash)}</td>
                  <td className="px-4 py-2 text-right text-rose-700">₹{fmtMoney(c.totalDebit)}</td>
                  <td className="px-4 py-2 text-right text-emerald-700">₹{fmtMoney(c.totalCredit)}</td>
                  <td className="px-4 py-2 text-right font-bold text-slate-900">₹{fmtMoney(c.clCash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'journal' ? (
        <form onSubmit={submitJournal} className="max-w-3xl space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 uppercase">Balanced Journal Entry (`PL`)</span>
            <input
              name="journal-date"
              aria-label="Journal Voucher Date"
              type="date"
              value={jDate}
              onChange={(e) => setJDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>
          <div className="space-y-2">
            {jLines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <SearchSelect
                    lookupKind="accounts"
                    placeholder={`Select Account Line ${idx + 1}...`}
                    value={l.code}
                    onChange={(c) =>
                      setJLines((p) => p.map((x, i) => (i === idx ? { ...x, code: c } : x)))
                    }
                    options={accountOptions}
                  />
                </div>
                <div className="col-span-2">
                  <select
                    name={`journal-dc-${idx}`}
                    aria-label={`Line ${idx + 1} Dr or Cr`}
                    value={l.dc}
                    onChange={(e) =>
                      setJLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, dc: e.target.value as 'D' | 'C' } : x)),
                      )
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  >
                    <option value="D">Dr</option>
                    <option value="C">Cr</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    name={`journal-amt-${idx}`}
                    aria-label={`Line ${idx + 1} Amount`}
                    type="number"
                    step="0.01"
                    value={l.amount || ''}
                    onChange={(e) =>
                      setJLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, amount: Number(e.target.value) } : x)),
                      )
                    }
                    placeholder="Amt"
                    className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    name={`journal-part-${idx}`}
                    aria-label={`Line ${idx + 1} Narration`}
                    value={l.part}
                    onChange={(e) =>
                      setJLines((p) => p.map((x, i) => (i === idx ? { ...x, part: e.target.value } : x)))
                    }
                    placeholder="Narration"
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setJLines((p) => [...p, { code: 0, dc: 'D', amount: 0, part: '' }])}
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add Row
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Post Journal Voucher
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
