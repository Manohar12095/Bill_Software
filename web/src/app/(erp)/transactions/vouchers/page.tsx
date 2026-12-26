'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney, toNum } from '@/lib/format';

interface ReceiptRow {
  id: number;
  recNo: number;
  recDate: string;
  recMode: string;
  partyCode: number;
  amount: string;
  part: string | null;
  cancel: string;
}

interface PaymentRow {
  id: number;
  payNo: string;
  payDate: string;
  payMode: string;
  partyCode: number;
  amount: string;
  part: string | null;
}

interface OpenBill {
  source: 'opening' | 'sales';
  id: number;
  billNo: number;
  billDate: string;
  billAmt: number;
  recAmt: number;
  balanceAmt: number;
}

export default function VouchersPage() {
  const { data, refresh } = useErp();
  const [tab, setTab] = useState<'receipt' | 'payment'>('receipt');
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [openBillsState, setOpenBillsState] = useState<{ party: number; bills: OpenBill[] }>({
    party: 0,
    bills: [],
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Receipt state
  const [recDateOverride, setRecDateOverride] = useState<string | null>(null);
  const recDate = recDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setRecDate = setRecDateOverride;
  const [recMode, setRecMode] = useState<'C' | 'B' | 'Q'>('C');
  const [recPartyCode, setRecPartyCode] = useState(0);
  const [debitCode, setDebitCode] = useState(1);
  const [recAmount, setRecAmount] = useState(0);
  const [recPart, setRecPart] = useState('');

  // Payment state
  const [payDateOverride, setPayDateOverride] = useState<string | null>(null);
  const payDate = payDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setPayDate = setPayDateOverride;
  const [payMode, setPayMode] = useState<'C' | 'B' | 'Q'>('C');
  const [payPartyCode, setPayPartyCode] = useState(0);
  const [bankCode, setBankCode] = useState(1);
  const [payAmount, setPayAmount] = useState(0);
  const [payPart, setPayPart] = useState('');

  const openBills = openBillsState.party === recPartyCode ? openBillsState.bills : [];

  const loadVouchers = useCallback(async () => {
    const [rRes, pRes] = await Promise.all([
      fetch('/api/erp/receipts', { cache: 'no-store' }),
      fetch('/api/erp/payments', { cache: 'no-store' }),
    ]);
    if (rRes.ok) setReceipts((await rRes.json()).rows ?? []);
    if (pRes.ok) setPayments((await pRes.json()).rows ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/erp/receipts', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/erp/payments', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([rJson, pJson]) => {
      if (cancelled) return;
      if (rJson?.rows) setReceipts(rJson.rows);
      if (pJson?.rows) setPayments(pJson.rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!recPartyCode) return;
    let cancelled = false;
    fetch(`/api/erp/receipts?partyCode=${recPartyCode}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled) {
          setOpenBillsState({ party: recPartyCode, bills: json?.openBills ?? [] });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [recPartyCode]);

  const partyOptions = useMemo(
    () =>
      (data?.masters ?? []).map((m) => ({
        value: m.code,
        label: m.name,
        meta: `₹${toNum(m.tbAmount).toFixed(0)}`,
      })),
    [data?.masters],
  );

  const cashBankAccounts = useMemo(
    () =>
      (data?.masters ?? []).filter(
        (m) => (m.subGroupCode === 4 || m.subGroupCode === 5) && m.code !== 1,
      ),
    [data?.masters],
  );

  if (!data) return null;
  const masterMap = new Map(data.masters.map((m) => [m.code, m]));

  const submitReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recPartyCode || recAmount <= 0) {
      setFeedback('Select party and enter positive receipt amount.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recDate,
          recMode,
          partyCode: recPartyCode,
          debitCode,
          part: recPart,
          amount: recAmount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(
        `Posted Receipt #${json.receipt.recNo} for ₹${fmtMoney(recAmount)} (FIFO BillBreakup & DayBook updated).`,
      );
      setRecAmount(0);
      setRecPart('');
      await Promise.all([loadVouchers(), refresh()]);
      const openRes = await fetch(`/api/erp/receipts?partyCode=${recPartyCode}`);
      if (openRes.ok) {
        setOpenBillsState({ party: recPartyCode, bills: (await openRes.json()).openBills ?? [] });
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Receipt failed');
    } finally {
      setBusy(false);
    }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPartyCode || payAmount <= 0) {
      setFeedback('Select account and enter positive payment amount.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payDate,
          payMode,
          partyCode: payPartyCode,
          bankCode,
          part: payPart,
          amount: payAmount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Posted Payment #${json.payment.payNo} for ₹${fmtMoney(payAmount)}.`);
      setPayAmount(0);
      setPayPart('');
      await Promise.all([loadVouchers(), refresh()]);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Receipts &amp; Payments Vouchers</h1>
          <p className="text-xs text-slate-500">
            Receipt Voucher (`FrmRec` + automatic FIFO `Billbreakup_Sales`) &amp; Payment Voucher (`FrmPay`)
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('receipt')}
            className={`rounded-md px-3 py-1.5 ${tab === 'receipt' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Cash / Bank Receipt
          </button>
          <button
            type="button"
            onClick={() => setTab('payment')}
            className={`rounded-md px-3 py-1.5 ${tab === 'payment' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Cash / Bank Payment
          </button>
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      {tab === 'receipt' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <form onSubmit={submitReceipt} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
            <div className="text-xs font-bold text-slate-800 uppercase">New Receipt Entry</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rec-date" className="font-semibold text-slate-700">Receipt Date</label>
                <input
                  id="rec-date"
                  type="date"
                  value={recDate}
                  onChange={(e) => setRecDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="rec-mode" className="font-semibold text-slate-700">Mode</label>
                <select
                  id="rec-mode"
                  value={recMode}
                  onChange={(e) => setRecMode(e.target.value as 'C' | 'B' | 'Q')}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="C">Cash (C)</option>
                  <option value="B">Bank / NEFT (B)</option>
                  <option value="Q">Cheque (Q)</option>
                </select>
              </div>
              <div className="col-span-2">
                <SearchSelect
                  label="Customer / Credit Account"
                  lookupKind="accounts"
                  value={recPartyCode}
                  onChange={setRecPartyCode}
                  options={partyOptions}
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="rec-debit-acct" className="font-semibold text-slate-700">Debit Cash / Bank Account</label>
                <select
                  id="rec-debit-acct"
                  value={debitCode}
                  onChange={(e) => setDebitCode(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value={1}>1 — CASH IN HAND A/C</option>
                  {cashBankAccounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rec-amt" className="font-semibold text-slate-700">Amount (₹) *</label>
                <input
                  id="rec-amt"
                  type="number"
                  step="0.01"
                  required
                  value={recAmount || ''}
                  onChange={(e) => setRecAmount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm font-semibold"
                />
              </div>
              <div>
                <label htmlFor="rec-part" className="font-semibold text-slate-700">Narration / Ref</label>
                <input
                  id="rec-part"
                  value={recPart}
                  onChange={(e) => setRecPart(e.target.value)}
                  placeholder="Optional ref..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            {openBills.length > 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="mb-1.5 font-semibold text-slate-700">
                  Pending FIFO Bills ({openBills.length}) — Auto-cleared oldest first:
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {openBills.slice(0, 20).map((b) => (
                    <div key={`${b.source}:${b.id}`} className="flex justify-between text-[11px]">
                      <span>
                        #{b.billNo} ({fmtDateIN(b.billDate)})
                      </span>
                      <span className="font-mono font-semibold text-rose-700">
                        Due ₹{fmtMoney(b.balanceAmt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Post Receipt &amp; Allocate FIFO
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
              Recent Receipts (`Receipt` Table)
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Rec #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Party</th>
                    <th className="px-3 py-2">Remarks</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono">{r.recNo}</td>
                      <td className="px-3 py-2 font-mono">{fmtDateIN(r.recDate)}</td>
                      <td className="px-3 py-2 font-medium">
                        {masterMap.get(r.partyCode)?.name ?? `#${r.partyCode}`}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{r.part}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
                        ₹{fmtMoney(r.amount)}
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
          <form onSubmit={submitPayment} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
            <div className="text-xs font-bold text-slate-800 uppercase">New Payment Voucher</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pay-date" className="font-semibold text-slate-700">Payment Date</label>
                <input
                  id="pay-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="pay-mode" className="font-semibold text-slate-700">Mode</label>
                <select
                  id="pay-mode"
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as 'C' | 'B' | 'Q')}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="C">Cash (C)</option>
                  <option value="B">Bank (B)</option>
                  <option value="Q">Cheque (Q)</option>
                </select>
              </div>
              <div className="col-span-2">
                <SearchSelect
                  label="Paid To / Debit Account"
                  lookupKind="accounts"
                  value={payPartyCode}
                  onChange={setPayPartyCode}
                  options={partyOptions}
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="pay-bank-acct" className="font-semibold text-slate-700">Source Cash / Bank Account</label>
                <select
                  id="pay-bank-acct"
                  value={bankCode}
                  onChange={(e) => setBankCode(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value={1}>1 — CASH IN HAND A/C</option>
                  {cashBankAccounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pay-amt" className="font-semibold text-slate-700">Amount (₹) *</label>
                <input
                  id="pay-amt"
                  type="number"
                  step="0.01"
                  required
                  value={payAmount || ''}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm font-semibold"
                />
              </div>
              <div>
                <label htmlFor="pay-part" className="font-semibold text-slate-700">Remarks</label>
                <input
                  id="pay-part"
                  value={payPart}
                  onChange={(e) => setPayPart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Post Payment Voucher
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-800 uppercase">
              Recent Payments (`Payment` Table)
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Pay #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Narration</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono">{p.payNo}</td>
                      <td className="px-3 py-2 font-mono">{fmtDateIN(p.payDate)}</td>
                      <td className="px-3 py-2 font-medium">
                        {masterMap.get(p.partyCode)?.name ?? `#${p.partyCode}`}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{p.part}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-rose-700">
                        ₹{fmtMoney(p.amount)}
                      </td>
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
