'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  FileSpreadsheet,
  Package,
  ReceiptIndianRupee,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtMoney } from '@/lib/format';

export default function DashboardPage() {
  const { data } = useErp();
  const [monthlyRows, setMonthlyRows] = useState<Array<Array<string | number>>>([]);

  useEffect(() => {
    if (!data) return;
    fetch('/api/erp/reports?type=analysis&report=monthly_turnover')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.rows) setMonthlyRows(json.rows);
      })
      .catch(() => {});
  }, [data]);

  if (!data) return null;

  const { kpis, ctx, items } = data;
  const reorderAlerts = items
    .filter((i) => {
      const bal = i.opqty + i.opqty1 + i.prqty - i.slqty + i.slrqty;
      return i.purQty > 0 && bal <= i.purQty;
    })
    .slice(0, 8);

  const maxMonthlySales = Math.max(
    1,
    ...monthlyRows.map((r) => Number(r[2] ?? 0)),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {ctx.companyName} — ERP Overview
          </h1>
          <p className="text-xs text-slate-500">
            Fiscal Year {ctx.fiscalYearLabel} ({ctx.fiscalFromDate} to {ctx.fiscalToDate}) •{' '}
            {ctx.estFlag === 'Y' ? 'Estimate + Tax Mode' : 'Tax Statutory Mode'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/transactions/sales"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            New Sales Bill
          </Link>
          <Link
            href="/transactions/vouchers"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ReceiptIndianRupee className="h-3.5 w-3.5 text-emerald-600" />
            Receipt / Payment
          </Link>
          <Link
            href="/reports/vat"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-indigo-600" />
            TN-VAT E-Filing
          </Link>
        </div>
      </div>

      {/* Primary Financial KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>FY Sales Turnover</span>
            <ShoppingCart className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            ₹{fmtMoney(kpis.salesTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{kpis.salesBillCount} Sales Bills posted</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Receipts Collected</span>
            <ReceiptIndianRupee className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            ₹{fmtMoney(kpis.receiptsTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.receiptCount} receipts • Payments: ₹{fmtMoney(kpis.paymentsTotal)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cash In Hand (`daytot`)</span>
            <Wallet className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            ₹{fmtMoney(kpis.cashInHand)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Debtors Ledger Dr: ₹{fmtMoney(kpis.debtorOutstanding)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Master Catalog</span>
            <Package className="h-4 w-4 text-slate-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {kpis.partyCount} Accts
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.itemCount} FG Items • {kpis.materialCount} Raw Materials
          </div>
        </div>
      </div>

      {/* Monthly Turnover Chart & Quick Links */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BarChart3 className="h-4 w-4 text-indigo-600" />
                Monthly Sales vs Collections (Apr – Mar)
              </h2>
              <p className="text-xs text-slate-500">Live aggregation across FY {ctx.fiscalYearLabel}</p>
            </div>
            <Link
              href="/reports/analysis"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Full Analysis <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-5 grid grid-cols-12 items-end gap-2 h-48 border-b border-slate-200 pb-2">
            {(monthlyRows.length > 0
              ? monthlyRows
              : ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'].map(
                  (m) => [m, 0, 0, 0, 0],
                )
            ).map((row) => {
              const label = String(row[0]);
              const sales = Number(row[2] ?? 0);
              const pct = Math.max(4, Math.round((sales / maxMonthlySales) * 100));
              return (
                <div key={label} className="flex flex-col items-center justify-end h-full gap-1.5 group">
                  <div className="relative flex w-full flex-1 items-end justify-center">
                    <div
                      style={{ height: `${sales > 0 ? pct : 3}%` }}
                      className={`w-full max-w-6 rounded-t transition-all ${
                        sales > 0 ? 'bg-indigo-600 group-hover:bg-indigo-500' : 'bg-slate-200'
                      }`}
                      title={`${label}: Sales ₹${fmtMoney(sales)} | Rec ₹${fmtMoney(Number(row[3] ?? 0))}`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-600">{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Navigation Cards & Low Stock */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <h2 className="text-sm font-bold text-slate-900">Quick Module Access</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              {[
                ['Day Book', '/book-keeping/daybook'],
                ['Party Ledger', '/book-keeping/ledger'],
                ['Outstanding', '/reports/outstanding'],
                ['Final Accounts', '/reports/final-accounts'],
                ['Stock Valuation', '/reports/stock'],
                ['Year Rollover', '/utility'],
              ].map(([name, href]) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50"
                >
                  <span>{name}</span>
                  <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Reorder Alerts (`PurQty`)
            </h2>
            {reorderAlerts.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">All FG items with reorder levels are stocked.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100 text-xs">
                {reorderAlerts.map((item) => {
                  const bal = item.opqty + item.opqty1 + item.prqty - item.slqty + item.slrqty;
                  return (
                    <div key={item.itemCode} className="flex items-center justify-between py-1.5">
                      <span className="truncate font-medium text-slate-700">{item.itemName}</span>
                      <span className="ml-2 shrink-0 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">
                        {bal} / {item.purQty}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
