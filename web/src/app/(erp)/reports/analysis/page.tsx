'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtMoney } from '@/lib/format';

const REPORTS = [
  ['customer_sales', '1. Customer-wise Sales Matrix'],
  ['area_sales', '2. Area-wise Turnover Summary'],
  ['product_sales', '3. Product-wise FG Sales'],
  ['category_stock', '4. Category Stock Valuation'],
  ['monthly_turnover', '5. Monthly Apr–Mar Trend'],
  ['party_collection', '6. Customer Sales vs Collections'],
  ['material_consumption', '7. Raw Material Consumption'],
  ['bill_register', '8. Detailed Bill Register'],
] as const;

export default function AnalysisReportsPage() {
  const { data } = useErp();
  const [selected, setSelected] = useState<string>('customer_sales');
  const [result, setResult] = useState<{
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } | null>(null);

  useEffect(() => {
    if (!data) return;
    fetch(`/api/erp/reports?type=analysis&report=${selected}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setResult);
  }, [data, selected]);

  if (!data) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Business Analysis Registers (8 Matrices)</h1>
          <p className="text-xs text-slate-500">
            Cross-tabulated management reports with direct `.xlsx` Excel export
          </p>
        </div>

        <a
          href={`/api/erp/export?type=analysis&report=${selected}`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Download className="h-3.5 w-3.5" /> Export Matrix (.xlsx)
        </a>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2 text-xs font-medium">
        {REPORTS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSelected(key)}
            className={`rounded-lg px-3 py-1.5 ${
              selected === key ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {result ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800 uppercase">
            {result.title} ({result.rows.length} rows)
          </div>
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  {result.headers.map((h) => (
                    <th key={h} className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.slice(0, 400).map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`px-3 py-2 ${
                          typeof cell === 'number' && ci >= 2
                            ? 'font-mono tabular-nums'
                            : 'text-slate-800'
                        }`}
                      >
                        {typeof cell === 'number' && ci >= 2 && !Number.isInteger(cell)
                          ? fmtMoney(cell)
                          : String(cell)}
                      </td>
                    ))}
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
