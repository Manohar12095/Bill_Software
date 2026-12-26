'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Printer, Save } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtMoney } from '@/lib/format';
import { formatTabularTextReport } from '@/lib/services/print-format';

interface FinalAccountsPayload {
  fromDate: string;
  toDate: string;
  accounts: Array<{
    code: number;
    name: string;
    groupName: string;
    subGroupName: string;
    debit: number;
    credit: number;
  }>;
  trialBalance: { debitTotal: number; creditTotal: number; difference: number };
  trading: {
    debitItems: Array<{ code: number; name: string; closingSigned: number }>;
    creditItems: Array<{ code: number; name: string; closingSigned: number }>;
    closingStock: number;
    debitTotal: number;
    creditTotal: number;
    grossProfit: number;
  };
  profitAndLoss: {
    incomeItems: Array<{ code: number; name: string; closingSigned: number }>;
    expenseItems: Array<{ code: number; name: string; closingSigned: number }>;
    grossProfit: number;
    creditTotal: number;
    debitTotal: number;
    netProfit: number;
  };
  balanceSheet: {
    liabilities: Array<{ groupName: string; amount: number }>;
    assets: Array<{ groupName: string; amount: number }>;
    closingStock: number;
    netProfit: number;
    totalLiabilities: number;
    totalAssets: number;
    difference: number;
  };
}

export default function FinalAccountsPage() {
  const { data, openPrint } = useErp();
  const [tab, setTab] = useState<'tb' | 'pl_t' | 'pl_plain' | 'bs'>('tb');
  const [clStkInput, setClStkInput] = useState<string>('');
  const [payload, setPayload] = useState<FinalAccountsPayload | null>(null);
  const [savingStk, setSavingStk] = useState(false);

  const loadStatements = useCallback(() => {
    const qs = clStkInput ? `&closingStock=${clStkInput}` : '';
    fetch(`/api/erp/reports?type=final_accounts${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) {
          setPayload(j);
          if (!clStkInput && j.trading?.closingStock !== undefined) {
            setClStkInput(String(j.trading.closingStock));
          }
        }
      });
  }, [clStkInput]);

  useEffect(() => {
    if (data) loadStatements();
  }, [data, loadStatements]);

  if (!data || !payload) return null;

  const saveClosingStock = async () => {
    setSavingStk(true);
    await fetch('/api/erp/utility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_cl_stk',
        amount: Number(clStkInput || 0),
        date: data.ctx.fiscalToDate,
      }),
    });
    setSavingStk(false);
    loadStatements();
  };

  const printTb = () => {
    openPrint(
      formatTabularTextReport({
        companyName: data.ctx.companyName,
        title: `TRIAL BALANCE (${payload.fromDate} TO ${payload.toDate})`,
        columns: [
          { key: 'code', label: 'Code', width: 6 },
          { key: 'name', label: 'Account Name', width: 32 },
          { key: 'group', label: 'Sub-Group', width: 20 },
          { key: 'debit', label: 'Debit', width: 14, align: 'right' },
          { key: 'credit', label: 'Credit', width: 14, align: 'right' },
        ],
        rows: payload.accounts
          .filter((a) => a.debit > 0 || a.credit > 0)
          .map((a) => ({
            code: a.code,
            name: a.name,
            group: a.subGroupName,
            debit: a.debit || '',
            credit: a.credit || '',
          })),
        summaryLines: [
          { label: 'Total Debits', value: fmtMoney(payload.trialBalance.debitTotal) },
          { label: 'Total Credits', value: fmtMoney(payload.trialBalance.creditTotal) },
          { label: 'Difference', value: fmtMoney(payload.trialBalance.difference) },
        ],
      }),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Final Accounts (TB, Trading, P&amp;L &amp; Balance Sheet)</h1>
          <p className="text-xs text-slate-500">
            Exact `SubGroupOrder` (`1..8`) classification (`FrmTB`, `FrmPL`, `FrmBalSheet`)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['tb', 'Trial Balance'],
                ['pl_t', 'Trading & P&L (T-Format)'],
                ['pl_plain', 'P&L (Plain Vertical)'],
                ['bs', 'Balance Sheet'],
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
            onClick={printTb}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Printer className="h-3.5 w-3.5" /> Print Statement
          </button>
        </div>
      </div>

      {/* Closing Stock Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
        <div className="flex items-center gap-2">
          <label htmlFor="clstk-val" className="font-semibold text-slate-700">
            Closing Stock Valuation (`ClStk`): ₹
          </label>
          <input
            id="clstk-val"
            type="number"
            step="0.01"
            value={clStkInput}
            onChange={(e) => setClStkInput(e.target.value)}
            className="w-36 rounded-lg border border-slate-300 px-2.5 py-1 font-mono"
          />
          <button
            type="button"
            onClick={saveClosingStock}
            disabled={savingStk}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700"
          >
            <Save className="h-3 w-3" /> Save ClStk
          </button>
        </div>
        <div className="flex gap-5 font-mono">
          <span>
            Gross Profit:{' '}
            <strong className="text-emerald-700">₹{fmtMoney(payload.trading.grossProfit)}</strong>
          </span>
          <span>
            Net Profit:{' '}
            <strong className="text-indigo-700">₹{fmtMoney(payload.profitAndLoss.netProfit)}</strong>
          </span>
        </div>
      </div>

      {tab === 'tb' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-xs font-bold">
            <span>TB Debit: ₹{fmtMoney(payload.trialBalance.debitTotal)}</span>
            <span>TB Credit: ₹{fmtMoney(payload.trialBalance.creditTotal)}</span>
            <span
              className={
                Math.abs(payload.trialBalance.difference) < 0.05
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }
            >
              Diff: ₹{fmtMoney(payload.trialBalance.difference)}
            </span>
          </div>
          <div className="max-h-[34rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account Name</th>
                  <th className="px-3 py-2">Group / Sub-Group</th>
                  <th className="px-3 py-2 text-right">Debit (₹)</th>
                  <th className="px-3 py-2 text-right">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payload.accounts
                  .filter((a) => a.debit > 0 || a.credit > 0)
                  .map((a) => (
                    <tr key={a.code} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono text-slate-500">{a.code}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{a.name}</td>
                      <td className="px-3 py-2 text-slate-500">
                        {a.groupName} → {a.subGroupName}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {a.debit > 0 ? `₹${fmtMoney(a.debit)}` : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">
                        {a.credit > 0 ? `₹${fmtMoney(a.credit)}` : ''}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'pl_t' ? (
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="border-b border-slate-200 pb-2 font-bold text-slate-900 uppercase">
              Dr — Trading &amp; P&amp;L Expenses
            </h2>
            <div className="mt-2 space-y-1.5">
              {payload.trading.debitItems.map((i) => (
                <div key={i.code} className="flex justify-between">
                  <span>{i.name}</span>
                  <span className="font-mono">₹{fmtMoney(i.closingSigned)}</span>
                </div>
              ))}
              {payload.profitAndLoss.expenseItems.map((i) => (
                <div key={i.code} className="flex justify-between">
                  <span>{i.name}</span>
                  <span className="font-mono">₹{fmtMoney(i.closingSigned)}</span>
                </div>
              ))}
              {payload.profitAndLoss.netProfit >= 0 ? (
                <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-emerald-700">
                  <span>To Net Profit transferred to Capital</span>
                  <span className="font-mono">₹{fmtMoney(payload.profitAndLoss.netProfit)}</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="border-b border-slate-200 pb-2 font-bold text-slate-900 uppercase">
              Cr — Trading &amp; P&amp;L Income
            </h2>
            <div className="mt-2 space-y-1.5">
              {payload.trading.creditItems.map((i) => (
                <div key={i.code} className="flex justify-between">
                  <span>{i.name}</span>
                  <span className="font-mono">₹{fmtMoney(Math.abs(i.closingSigned))}</span>
                </div>
              ))}
              <div className="flex justify-between">
                <span>By Closing Stock</span>
                <span className="font-mono">₹{fmtMoney(payload.trading.closingStock)}</span>
              </div>
              {payload.profitAndLoss.incomeItems.map((i) => (
                <div key={i.code} className="flex justify-between">
                  <span>{i.name}</span>
                  <span className="font-mono">₹{fmtMoney(Math.abs(i.closingSigned))}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'pl_plain' ? (
        <div className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5 text-xs space-y-3">
          <h2 className="font-bold text-slate-900 uppercase">Plain Statement of Profit &amp; Loss</h2>
          <div className="space-y-1.5 border-b border-slate-200 pb-3">
            <div className="flex justify-between font-semibold">
              <span>Sales &amp; Direct Revenue + Closing Stock</span>
              <span className="font-mono">₹{fmtMoney(payload.trading.creditTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Less: Cost of Goods (Opening Stock + Purchases + Direct Exp)</span>
              <span className="font-mono">₹{fmtMoney(payload.trading.debitTotal)}</span>
            </div>
            <div className="flex justify-between font-bold text-emerald-700 pt-1">
              <span>Gross Profit</span>
              <span className="font-mono">₹{fmtMoney(payload.trading.grossProfit)}</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span>Add: Indirect Incomes</span>
              <span className="font-mono">
                ₹{fmtMoney(payload.profitAndLoss.creditTotal - Math.max(0, payload.trading.grossProfit))}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Less: Indirect &amp; Administrative Expenses</span>
              <span className="font-mono">₹{fmtMoney(payload.profitAndLoss.debitTotal)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-indigo-700">
              <span>Net Profit / (Loss)</span>
              <span className="font-mono">₹{fmtMoney(payload.profitAndLoss.netProfit)}</span>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'bs' ? (
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="border-b border-slate-200 pb-2 font-bold text-slate-900 uppercase">
              Liabilities &amp; Capital
            </h2>
            <div className="mt-2 space-y-2">
              {payload.balanceSheet.liabilities.map((g) => (
                <div key={g.groupName} className="flex justify-between">
                  <span>{g.groupName}</span>
                  <span className="font-mono">₹{fmtMoney(g.amount)}</span>
                </div>
              ))}
              {payload.balanceSheet.netProfit >= 0 ? (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Add: Net Profit</span>
                  <span className="font-mono">₹{fmtMoney(payload.balanceSheet.netProfit)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-slate-300 pt-2 font-bold text-sm">
                <span>Total Liabilities</span>
                <span className="font-mono">₹{fmtMoney(payload.balanceSheet.totalLiabilities)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="border-b border-slate-200 pb-2 font-bold text-slate-900 uppercase">
              Assets &amp; Receivables
            </h2>
            <div className="mt-2 space-y-2">
              {payload.balanceSheet.assets.map((g) => (
                <div key={g.groupName} className="flex justify-between">
                  <span>{g.groupName}</span>
                  <span className="font-mono">₹{fmtMoney(g.amount)}</span>
                </div>
              ))}
              {payload.balanceSheet.closingStock > 0 ? (
                <div className="flex justify-between">
                  <span>Closing Stock</span>
                  <span className="font-mono">₹{fmtMoney(payload.balanceSheet.closingStock)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-slate-300 pt-2 font-bold text-sm">
                <span>Total Assets</span>
                <span className="font-mono">₹{fmtMoney(payload.balanceSheet.totalAssets)}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
