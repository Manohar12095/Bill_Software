'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { SearchSelect } from '@/components/SearchSelect';
import { fmtDateIN, fmtMoney } from '@/lib/format';

interface NoteRecord {
  cnNo?: number;
  dnNo?: number;
  cnDate?: string;
  dnDate?: string;
  partyCode: number;
  part?: string | null;
  amount: string;
}

export default function NotesAndReturnsPage() {
  const { data, refresh } = useErp();
  const [noteType, setNoteType] = useState<'credit' | 'debit'>('credit');
  const [noteDateOverride, setNoteDateOverride] = useState<string | null>(null);
  const noteDate = noteDateOverride ?? data?.ctx.fiscalToDate ?? '2022-11-01';
  const setNoteDate = setNoteDateOverride;
  const [partyCode, setPartyCode] = useState(0);
  const [contraCode, setContraCode] = useState(13);
  const [amount, setAmount] = useState(0);
  const [part, setPart] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [creditNotes, setCreditNotes] = useState<NoteRecord[]>([]);
  const [debitNotes, setDebitNotes] = useState<NoteRecord[]>([]);
  const [salesReturns, setSalesReturns] = useState<Array<Record<string, unknown>>>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<Array<Record<string, unknown>>>([]);

  const loadAll = useCallback(async () => {
    const [nRes, rRes] = await Promise.all([
      fetch('/api/erp/bookkeeping?view=notes', { cache: 'no-store' }),
      fetch('/api/erp/bookkeeping?view=returns', { cache: 'no-store' }),
    ]);
    if (nRes.ok) {
      const nj = await nRes.json();
      setCreditNotes(nj.creditNotes ?? []);
      setDebitNotes(nj.debitNotes ?? []);
    }
    if (rRes.ok) {
      const rj = await rRes.json();
      setSalesReturns(rj.salesReturns ?? []);
      setPurchaseReturns(rj.purchaseReturns ?? []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/erp/bookkeeping?view=notes', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/erp/bookkeeping?view=returns', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : null,
      ),
    ]).then(([nj, rj]) => {
      if (cancelled) return;
      if (nj) {
        setCreditNotes(nj.creditNotes ?? []);
        setDebitNotes(nj.debitNotes ?? []);
      }
      if (rj) {
        setSalesReturns(rj.salesReturns ?? []);
        setPurchaseReturns(rj.purchaseReturns ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const partyOptions = useMemo(
    () => (data?.masters ?? []).map((m) => ({ value: m.code, label: m.name, meta: m.city ?? '' })),
    [data?.masters],
  );

  if (!data) return null;
  const masterMap = new Map(data.masters.map((m) => [m.code, m]));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyCode || !contraCode || amount <= 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/bookkeeping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'note',
          noteType,
          noteDate,
          partyCode,
          contraCode,
          amount,
          part,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Posted ${noteType.toUpperCase()} Note #${json.noteNo} to DayBook.`);
      setAmount(0);
      setPart('');
      await Promise.all([loadAll(), refresh()]);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Credit Notes, Debit Notes &amp; Returns</h1>
        <p className="text-xs text-slate-500">
          `CreditNote` (`FrmCrNote`), `DebitNote` (`FrmDrNote`), `SalesReturn` &amp; `PurchaseReturn` registers
        </p>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <form onSubmit={handleSave} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1 font-medium">
            <button
              type="button"
              onClick={() => {
                setNoteType('credit');
                setContraCode(13);
              }}
              className={`flex-1 rounded py-1.5 ${noteType === 'credit' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
            >
              Credit Note (`CnNo`)
            </button>
            <button
              type="button"
              onClick={() => {
                setNoteType('debit');
                setContraCode(12);
              }}
              className={`flex-1 rounded py-1.5 ${noteType === 'debit' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
            >
              Debit Note (`DnNo`)
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="note-date" className="font-semibold text-slate-700">Note Date</label>
              <input
                id="note-date"
                type="date"
                value={noteDate}
                onChange={(e) => setNoteDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <SearchSelect
              label={noteType === 'credit' ? 'Party Account (Credited)' : 'Party Account (Debited)'}
              lookupKind="accounts"
              value={partyCode}
              onChange={setPartyCode}
              options={partyOptions}
            />
            <SearchSelect
              label={noteType === 'credit' ? 'Contra Account (Debited)' : 'Contra Account (Credited)'}
              lookupKind="accounts"
              value={contraCode}
              onChange={setContraCode}
              options={partyOptions}
            />
            <div>
              <label htmlFor="note-amt" className="font-semibold text-slate-700">Amount (₹)</label>
              <input
                id="note-amt"
                type="number"
                step="0.01"
                required
                value={amount || ''}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono font-semibold"
              />
            </div>
            <div>
              <label htmlFor="note-part" className="font-semibold text-slate-700">Particulars / Reason</label>
              <input
                id="note-part"
                value={part}
                onChange={(e) => setPart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 font-semibold text-white hover:bg-indigo-700"
          >
            <Save className="h-3.5 w-3.5" /> Post {noteType === 'credit' ? 'Credit Note' : 'Debit Note'}
          </button>
        </form>

        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div className="font-bold text-slate-800 uppercase">
              Credit Notes ({creditNotes.length}) &amp; Debit Notes ({debitNotes.length})
            </div>
            <div className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto">
              {[...creditNotes.map((c) => ({ ...c, kind: 'CN' })), ...debitNotes.map((d) => ({ ...d, kind: 'DN' }))].map(
                (n, idx) => (
                  <div key={idx} className="flex justify-between py-2">
                    <div>
                      <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                        {n.kind} #{String(n.cnNo ?? n.dnNo ?? '')}
                      </span>
                      <span className="font-medium">
                        {masterMap.get(Number(n.partyCode))?.name ?? `#${n.partyCode}`}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {fmtDateIN(n.cnDate ?? n.dnDate ?? '')} • {n.part ?? ''}
                      </div>
                    </div>
                    <span className="font-mono font-semibold">₹{fmtMoney(n.amount)}</span>
                  </div>
                ),
              )}
              {creditNotes.length === 0 && debitNotes.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No credit or debit notes posted yet.</p>
              ) : null}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div className="font-bold text-slate-800 uppercase">
              Sales Returns ({salesReturns.length}) &amp; Purchase Returns ({purchaseReturns.length})
            </div>
            <div className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto text-slate-600">
              {salesReturns.length === 0 && purchaseReturns.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No return vouchers recorded in active fiscal year.</p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
