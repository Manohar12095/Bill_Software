'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney } from '@/lib/format';
import { formatTabularTextReport } from '@/lib/services/print-format';

interface LedgerPayload {
  master: { code: number; name: string; city: string | null; tinNo: string | null };
  fromDate: string;
  toDate: string;
  openingBalance: number;
  openingDc: 'Dr' | 'Cr';
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  closingDc: 'Dr' | 'Cr';
  entries: Array<{
    id: number;
    recNo: number;
    date1: string;
    type: string;
    vouNo: number;
    part: string;
    part1: string;
    debit: number;
    credit: number;
    runningBalance: number;
    dc: 'Dr' | 'Cr';
  }>;
}

export default function PartyLedgerPage() {
  const { data, openPrint } = useErp();
  const [partyCodeOverride, setPartyCodeOverride] = useState<number | null>(null);
  const [fromDateOverride, setFromDateOverride] = useState<string | null>(null);
  const [toDateOverride, setToDateOverride] = useState<string | null>(null);
  const [ledgerState, setLedgerState] = useState<{ key: string; data: LedgerPayload | null } | null>(
    null,
  );

  const defaultPartyCode =
    data?.masters.find((m) => m.subGroupCode === 10 && Number(m.tbAmount) !== 0)?.code ??
    data?.masters[0]?.code ??
    0;
  const partyCode = partyCodeOverride ?? defaultPartyCode;
  const fromDate = fromDateOverride ?? data?.ctx.fiscalFromDate ?? '';
  const toDate = toDateOverride ?? data?.ctx.fiscalToDate ?? '';
  const setPartyCode = setPartyCodeOverride;
  const setFromDate = setFromDateOverride;
  const setToDate = setToDateOverride;

  const activeKey = `${partyCode}:${fromDate}:${toDate}`;
  const loading = Boolean(partyCode && fromDate && toDate && ledgerState?.key !== activeKey);
  const ledger = ledgerState?.key === activeKey ? ledgerState.data : null;

  useEffect(() => {
    if (!partyCode || !fromDate || !toDate) return;
    let cancelled = false;
    const key = `${partyCode}:${fromDate}:${toDate}`;
    fetch(`/api/erp/bookkeeping?view=ledger&partyCode=${partyCode}&fromDate=${fromDate}&toDate=${toDate}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled) setLedgerState({ key, data: json });
      });
    return () => {
      cancelled = true;
    };
  }, [partyCode, fromDate, toDate]);

  const partyOptions = useMemo(
    () => (data?.masters ?? []).map((m) => ({ value: m.code, label: m.name, meta: m.city ?? '' })),
    [data?.masters],
  );

  if (!data) return null;

  const handlePrint = () => {
    if (!ledger) return;
    const doc = formatTabularTextReport({
      companyName: data.ctx.companyName,
      title: `ACCOUNT LEDGER: ${ledger.master.name}`,
      subtitle: `${fmtDateIN(ledger.fromDate)} to ${fmtDateIN(ledger.toDate)} • Code #${ledger.master.code}`,
      columns: [
        { key: 'date', label: 'Date', width: 10 },
        { key: 'type', label: 'Typ', width: 4 },
        { key: 'part', label: 'Particulars', width: 28 },
        { key: 'debit', label: 'Debit', width: 12, align: 'right' },
        { key: 'credit', label: 'Credit', width: 12, align: 'right' },
        { key: 'bal', label: 'Balance', width: 14, align: 'right' },
      ],
      rows: [
        {
          date: fmtDateIN(ledger.fromDate),
          type: 'OP',
          part: 'Opening Balance b/f',
          debit: ledger.openingDc === 'Dr' ? ledger.openingBalance : '',
          credit: ledger.openingDc === 'Cr' ? ledger.openingBalance : '',
          bal: `${fmtMoney(ledger.openingBalance)} ${ledger.openingDc}`,
        },
        ...ledger.entries.map((e) => ({
          date: fmtDateIN(e.date1),
          type: e.type,
          part: [e.part, e.part1].filter(Boolean).join(' '),
          debit: e.debit || '',
          credit: e.credit || '',
          bal: `${fmtMoney(e.runningBalance)} ${e.dc}`,
        })),
      ],
      summaryLines: [
        { label: 'Period Total Debits', value: fmtMoney(ledger.totalDebit) },
        { label: 'Period Total Credits', value: fmtMoney(ledger.totalCredit) },
        {
          label: 'Closing Balance',
          value: `${fmtMoney(ledger.closingBalance)} ${ledger.closingDc}`,
        },
      ],
    });
    openPrint(doc);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Account Ledger Statement (`FrmLedPri`)</h1>
          <p className="text-xs text-slate-500">
            Running Dr/Cr balance across Opening Balance + DayBook transactions
          </p>
        </div>
        <button
          type="button"
          onClick={handlePrint}
          disabled={!ledger}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Printer className="h-3.5 w-3.5" /> Print / Export .TXT
        </button>
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-4">
        <div className="sm:col-span-2">
          <SearchSelect
            label="Select Account / Party (F2)"
            lookupKind="accounts"
            value={partyCode}
            onChange={setPartyCode}
            options={partyOptions}
          />
        </div>
        <div>
          <label htmlFor="led-from-date" className="font-semibold text-slate-700">From Date</label>
          <input
            id="led-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
        </div>
        <div>
          <label htmlFor="led-to-date" className="font-semibold text-slate-700">To Date</label>
          <input
            id="led-to-date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Computing running statement...</div>
      ) : ledger ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Opening Balance</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                ₹{fmtMoney(ledger.openingBalance)} {ledger.openingDc}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Total Debits</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                ₹{fmtMoney(ledger.totalDebit)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Total Credits</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
                ₹{fmtMoney(ledger.totalCredit)}
              </div>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5">
              <div className="text-[11px] font-medium text-indigo-700">Closing Balance</div>
              <div className="mt-1 font-mono text-lg font-bold text-indigo-900">
                ₹{fmtMoney(ledger.closingBalance)} {ledger.closingDc}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Vou #</th>
                  <th className="px-3 py-2">Particulars</th>
                  <th className="px-3 py-2 text-right">Debit</th>
                  <th className="px-3 py-2 text-right">Credit</th>
                  <th className="px-3 py-2 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50/70 font-semibold">
                  <td className="px-3 py-2 font-mono">{fmtDateIN(ledger.fromDate)}</td>
                  <td className="px-3 py-2">OP</td>
                  <td className="px-3 py-2">-</td>
                  <td className="px-3 py-2">Opening Balance b/f</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {ledger.openingDc === 'Dr' ? `₹${fmtMoney(ledger.openingBalance)}` : ''}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {ledger.openingDc === 'Cr' ? `₹${fmtMoney(ledger.openingBalance)}` : ''}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    ₹{fmtMoney(ledger.openingBalance)} {ledger.openingDc}
                  </td>
                </tr>
                {ledger.entries.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{fmtDateIN(e.date1)}</td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                        {e.type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-500">{e.vouNo || '-'}</td>
                    <td className="px-3 py-2">{[e.part, e.part1].filter(Boolean).join(' • ')}</td>
                    <td className="px-3 py-2 text-right font-mono">
                      {e.debit > 0 ? `₹${fmtMoney(e.debit)}` : ''}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      {e.credit > 0 ? `₹${fmtMoney(e.credit)}` : ''}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      ₹{fmtMoney(e.runningBalance)} {e.dc}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
