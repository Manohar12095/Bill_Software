'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Save, Search, Trash2 } from 'lucide-react';
import { useErp } from '@/components/ErpContext';
import { fmtMoney, toNum } from '@/lib/format';

type MasterTab = 'accounts' | 'items' | 'materials' | 'tax' | 'company';

function MasterPageInner() {
  const { data, refresh } = useErp();
  const params = useSearchParams();
  const tabParam = (params.get('tab') as MasterTab) || 'accounts';
  const [tabSelection, setTabSelection] = useState<{ param: MasterTab; value: MasterTab } | null>(
    null,
  );
  const tab = tabSelection?.param === tabParam ? tabSelection.value : tabParam;
  const setTab = (next: MasterTab) => setTabSelection({ param: tabParam, value: next });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Account Form state
  const [accForm, setAccForm] = useState({
    code: '',
    name: '',
    address1: '',
    address2: '',
    city: '',
    state: 'TAMIL NADU',
    pin: '',
    groupCode: 2,
    subGroupCode: 10,
    areaCode: 0,
    tinNo: '',
    cstNo: '',
    phoneOff: '',
    email: '',
    opBal: 0,
    opBalDc: 'D' as 'D' | 'C',
  });

  // FG Item Form state
  const [itemForm, setItemForm] = useState({
    itemCode: '',
    partNo: '',
    itemName: '',
    unit: 12,
    unitName: 'DOZ',
    catCode: 0,
    salRate: 0,
    xrate: 0,
    opqty: 0,
    opqty1: 0,
    purQty: 0,
  });

  // Raw Material Form state
  const [matForm, setMatForm] = useState({
    itemCode: '',
    itemName: '',
    catCode: 0,
    opqty: 0,
    opqty1: 0,
  });

  // Tax / Dictionary quick add
  const [dictKind, setDictKind] = useState<'areas' | 'categories' | 'commodities' | 'narrations' | 'sales_books' | 'sales_taxes' | 'purchase_taxes'>('areas');
  const [dictName, setDictName] = useState('');
  const [dictExtra, setDictExtra] = useState('');
  const [dictTaxPer, setDictTaxPer] = useState('5');
  const [dictLedgerCode, setDictLedgerCode] = useState('13');

  // Company edit (initialize lazily via null override over data.company)
  const [compDraft, setCompDraft] = useState<{
    companyName: string;
    address1: string;
    address2: string;
    city: string;
    rcNo: string;
    cstNo: string;
    itNo: string;
    phone: string;
    email: string;
  } | null>(null);

  const c = data?.company;
  const compForm = compDraft ?? {
    companyName: String(c?.companyName ?? ''),
    address1: String(c?.address1 ?? ''),
    address2: String(c?.address2 ?? ''),
    city: String(c?.city ?? ''),
    rcNo: String(c?.rcNo ?? ''),
    cstNo: String(c?.cstNo ?? ''),
    itNo: String(c?.itNo ?? ''),
    phone: String(c?.phone ?? ''),
    email: String(c?.email ?? ''),
  };
  const setCompForm = (next: typeof compForm) => setCompDraft(next);

  const resetForms = () => {
    setAccForm({
      code: '',
      name: '',
      address1: '',
      address2: '',
      city: '',
      state: 'TAMIL NADU',
      pin: '',
      groupCode: 2,
      subGroupCode: 10,
      areaCode: 0,
      tinNo: '',
      cstNo: '',
      phoneOff: '',
      email: '',
      opBal: 0,
      opBalDc: 'D',
    });
    setItemForm({
      itemCode: '',
      partNo: '',
      itemName: '',
      unit: 12,
      unitName: 'DOZ',
      catCode: 0,
      salRate: 0,
      xrate: 0,
      opqty: 0,
      opqty1: 0,
      purQty: 0,
    });
    setMatForm({ itemCode: '', itemName: '', catCode: 0, opqty: 0, opqty1: 0 });
  };

  useEffect(() => {
    const onHotKey = (e: Event) => {
      const action = (e as CustomEvent<string>).detail;
      if (action === 'new') resetForms();
    };
    window.addEventListener('sparksoft:hotkey', onHotKey);
    return () => window.removeEventListener('sparksoft:hotkey', onHotKey);
  }, []);

  const filteredMasters = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.masters.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        String(m.code).includes(q) ||
        (m.city ?? '').toLowerCase().includes(q) ||
        (m.tinNo ?? '').toLowerCase().includes(q),
    );
  }, [data, search]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter(
      (i) =>
        !q ||
        i.itemName.toLowerCase().includes(q) ||
        (i.partNo ?? '').toLowerCase().includes(q) ||
        String(i.itemCode).includes(q),
    );
  }, [data, search]);

  const filteredMaterials = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.materials.filter(
      (m) => !q || m.itemName.toLowerCase().includes(q) || String(m.itemCode).includes(q),
    );
  }, [data, search]);

  if (!data) return null;

  const subMap = new Map(data.subGroups.map((s) => [s.subGroupCode, s]));

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const sub = subMap.get(accForm.subGroupCode);
      const res = await fetch('/api/erp/masters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: 'accounts',
          data: {
            ...accForm,
            code: accForm.code ? Number(accForm.code) : undefined,
            groupCode: sub?.groupCode ?? accForm.groupCode,
            opBal: Number(accForm.opBal || 0),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved Account #${json.row.code} — ${json.row.name}`);
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const saveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/masters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: 'items',
          data: {
            ...itemForm,
            itemCode: itemForm.itemCode ? Number(itemForm.itemCode) : undefined,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved FG Item #${json.row.itemCode} — ${json.row.itemName}`);
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const saveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/erp/masters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: 'materials',
          data: {
            ...matForm,
            itemCode: matForm.itemCode ? Number(matForm.itemCode) : undefined,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFeedback(`Saved Raw Material #${json.row.itemCode} — ${json.row.itemName}`);
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const saveDictItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const payloadMap: Record<typeof dictKind, Record<string, unknown>> = {
        areas: { areaName: dictName },
        categories: { catName: dictName, kind: dictExtra || 'general' },
        commodities: { comName: dictName, taxCode: Number(dictExtra || 0) },
        narrations: { narrName: dictName },
        sales_books: { salBookName: dictName, prefix: dictExtra },
        sales_taxes: { taxType: dictName, taxPer: Number(dictTaxPer || 0), salesCode: Number(dictLedgerCode || 13) },
        purchase_taxes: { taxType: dictName, taxPer: Number(dictTaxPer || 0), purCode: Number(dictLedgerCode || 12) },
      };
      const res = await fetch('/api/erp/masters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: dictKind, data: payloadMap[dictKind] }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDictName('');
      setFeedback('Dictionary entry saved.');
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const saveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/erp/masters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: 'company', data: compForm }),
      });
      if (!res.ok) throw new Error('Update failed');
      setFeedback('Company profile updated.');
      await refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entity: 'accounts' | 'items' | 'materials', code: number) => {
    if (!confirm(`Delete ${entity} #${code}?`)) return;
    await fetch(`/api/erp/masters?entity=${entity}&code=${code}`, { method: 'DELETE' });
    setFeedback(`Deleted #${code}`);
    await refresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Master Directory</h1>
          <p className="text-xs text-slate-500">
            Accounts (`FrmMas`), Finished Goods (`FrmItmMas`), Raw Materials (`FrmMatMas`), Taxes &amp; Company Setup (`Alt+N` New)
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
          {(
            [
              ['accounts', `Accounts (${data.masters.length})`],
              ['items', `FG Items (${data.items.length})`],
              ['materials', `Raw Materials (${data.materials.length})`],
              ['tax', 'Tax, Books & Dict'],
              ['company', 'Company Profile'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1.5 ${
                tab === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      {tab === 'accounts' ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <form onSubmit={saveAccount} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-800 uppercase">
                {accForm.code ? `Edit Account #${accForm.code}` : 'New Ledger / Party'}
              </span>
              <button
                type="button"
                onClick={resetForms}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                <Plus className="h-3 w-3" /> New (Alt+N)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <label htmlFor="mas-acc-name" className="font-semibold text-slate-700">Account Name *</label>
                <input
                  id="mas-acc-name"
                  required
                  value={accForm.name}
                  onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="mas-acc-sub" className="font-semibold text-slate-700">Sub-Group</label>
                <select
                  id="mas-acc-sub"
                  value={accForm.subGroupCode}
                  onChange={(e) => setAccForm({ ...accForm, subGroupCode: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  {data.subGroups.map((s) => (
                    <option key={s.subGroupCode} value={s.subGroupCode}>
                      {s.subGroupName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mas-acc-addr1" className="font-semibold text-slate-700">Address Line 1</label>
                <input
                  id="mas-acc-addr1"
                  value={accForm.address1}
                  onChange={(e) => setAccForm({ ...accForm, address1: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-acc-city" className="font-semibold text-slate-700">City</label>
                <input
                  id="mas-acc-city"
                  value={accForm.city}
                  onChange={(e) => setAccForm({ ...accForm, city: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-acc-area" className="font-semibold text-slate-700">Area</label>
                <select
                  id="mas-acc-area"
                  value={accForm.areaCode}
                  onChange={(e) => setAccForm({ ...accForm, areaCode: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value={0}>None</option>
                  {data.areas.map((a) => (
                    <option key={a.areaCode} value={a.areaCode}>
                      {a.areaName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mas-acc-tin" className="font-semibold text-slate-700">TIN / GSTIN</label>
                <input
                  id="mas-acc-tin"
                  value={accForm.tinNo}
                  onChange={(e) => setAccForm({ ...accForm, tinNo: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-acc-opbal" className="font-semibold text-slate-700">Opening Balance</label>
                <input
                  id="mas-acc-opbal"
                  type="number"
                  step="0.01"
                  value={accForm.opBal}
                  onChange={(e) => setAccForm({ ...accForm, opBal: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mas-acc-dc" className="font-semibold text-slate-700">Dr / Cr</label>
                <select
                  id="mas-acc-dc"
                  value={accForm.opBalDc}
                  onChange={(e) => setAccForm({ ...accForm, opBalDc: e.target.value as 'D' | 'C' })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="D">Debit (Dr)</option>
                  <option value="C">Credit (Cr)</option>
                </select>
              </div>
              <div>
                <label htmlFor="mas-acc-phone" className="font-semibold text-slate-700">Phone</label>
                <input
                  id="mas-acc-phone"
                  value={accForm.phoneOff}
                  onChange={(e) => setAccForm({ ...accForm, phoneOff: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-acc-email" className="font-semibold text-slate-700">Email</label>
                <input
                  id="mas-acc-email"
                  value={accForm.email}
                  onChange={(e) => setAccForm({ ...accForm, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Account
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-3">
            <div className="flex items-center gap-2 border-b border-slate-200 p-3">
              <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <input
                name="master-account-search"
                aria-label="Filter accounts by code, name, city, or TIN"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter 799+ accounts by code, name, city, or TIN..."
                className="flex-1 text-xs outline-none"
              />
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Account Name</th>
                    <th className="px-3 py-2">City</th>
                    <th className="px-3 py-2 text-right">TB Balance</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMasters.slice(0, 150).map((m) => (
                    <tr
                      key={m.code}
                      onClick={() =>
                        setAccForm({
                          code: String(m.code),
                          name: m.name,
                          address1: m.address1 ?? '',
                          address2: m.address2 ?? '',
                          city: m.city ?? '',
                          state: 'TAMIL NADU',
                          pin: '',
                          groupCode: m.groupCode ?? 2,
                          subGroupCode: m.subGroupCode ?? 10,
                          areaCode: m.areaCode ?? 0,
                          tinNo: m.tinNo ?? '',
                          cstNo: '',
                          phoneOff: m.phoneOff ?? '',
                          email: m.email ?? '',
                          opBal: toNum(m.opBal),
                          opBalDc: m.opBalDc === 'C' ? 'C' : 'D',
                        })
                      }
                      className="cursor-pointer hover:bg-indigo-50/50"
                    >
                      <td className="px-3 py-2 font-mono text-slate-500">{m.code}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {m.name}
                        <div className="text-[10px] text-slate-500">
                          {subMap.get(m.subGroupCode ?? 0)?.subGroupName || 'General'}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{m.city || '-'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {fmtMoney(Math.abs(toNum(m.tbAmount)))}{' '}
                        <span className="text-[10px] text-slate-500">
                          {toNum(m.tbAmount) < 0 ? 'Cr' : 'Dr'}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          aria-label={`Delete account ${m.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete('accounts', m.code);
                          }}
                          className="rounded p-1 text-slate-600 hover:bg-rose-50 hover:text-rose-600"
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
      ) : null}

      {tab === 'items' ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <form onSubmit={saveItem} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-800 uppercase">
                {itemForm.itemCode ? `Edit FG Item #${itemForm.itemCode}` : 'New Finished Goods Item'}
              </span>
              <button type="button" onClick={resetForms} className="text-xs text-indigo-600 hover:underline">
                New
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <label htmlFor="mas-itm-name" className="font-semibold text-slate-700">Item Name *</label>
                <input
                  id="mas-itm-name"
                  required
                  value={itemForm.itemName}
                  onChange={(e) => setItemForm({ ...itemForm, itemName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-partno" className="font-semibold text-slate-700">Part No</label>
                <input
                  id="mas-itm-partno"
                  value={itemForm.partNo}
                  onChange={(e) => setItemForm({ ...itemForm, partNo: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-cat" className="font-semibold text-slate-700">Category</label>
                <select
                  id="mas-itm-cat"
                  value={itemForm.catCode}
                  onChange={(e) => setItemForm({ ...itemForm, catCode: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value={0}>General</option>
                  {data.categories.map((c) => (
                    <option key={c.catCode} value={c.catCode}>
                      {c.catName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mas-itm-unit" className="font-semibold text-slate-700">Case Unit Multiplier</label>
                <input
                  id="mas-itm-unit"
                  type="number"
                  min={1}
                  value={itemForm.unit}
                  onChange={(e) => setItemForm({ ...itemForm, unit: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-unitname" className="font-semibold text-slate-700">Unit Name</label>
                <input
                  id="mas-itm-unitname"
                  value={itemForm.unitName}
                  onChange={(e) => setItemForm({ ...itemForm, unitName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-salrate" className="font-semibold text-slate-700">Sales Rate (₹)</label>
                <input
                  id="mas-itm-salrate"
                  type="number"
                  step="0.01"
                  value={itemForm.salRate}
                  onChange={(e) => setItemForm({ ...itemForm, salRate: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-xrate" className="font-semibold text-slate-700">Valuation Rate (`Xrate`)</label>
                <input
                  id="mas-itm-xrate"
                  type="number"
                  step="0.01"
                  value={itemForm.xrate}
                  onChange={(e) => setItemForm({ ...itemForm, xrate: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-opqty" className="font-semibold text-slate-700">Opening Pieces</label>
                <input
                  id="mas-itm-opqty"
                  type="number"
                  value={itemForm.opqty}
                  onChange={(e) => setItemForm({ ...itemForm, opqty: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mas-itm-purqty" className="font-semibold text-slate-700">Reorder Level (`PurQty`)</label>
                <input
                  id="mas-itm-purqty"
                  type="number"
                  value={itemForm.purQty}
                  onChange={(e) => setItemForm({ ...itemForm, purQty: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Save FG Item
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-3">
            <div className="flex items-center gap-2 border-b border-slate-200 p-3">
              <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <input
                name="master-item-search"
                aria-label="Search FG items by code, part no, or name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search 400+ FG items by code, part no, or name..."
                className="flex-1 text-xs outline-none"
              />
            </div>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Part No</th>
                    <th className="px-3 py-2">Item Name</th>
                    <th className="px-3 py-2 text-right">Unit</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.slice(0, 150).map((i) => {
                    const stock = i.opqty + i.opqty1 + i.prqty - i.slqty + i.slrqty;
                    return (
                      <tr
                        key={i.itemCode}
                        onClick={() =>
                          setItemForm({
                            itemCode: String(i.itemCode),
                            partNo: i.partNo ?? '',
                            itemName: i.itemName,
                            unit: i.unit,
                            unitName: i.unitName ?? 'DOZ',
                            catCode: i.catCode,
                            salRate: toNum(i.salRate),
                            xrate: toNum(i.xrate),
                            opqty: i.opqty,
                            opqty1: i.opqty1,
                            purQty: i.purQty,
                          })
                        }
                        className="cursor-pointer hover:bg-indigo-50/50"
                      >
                        <td className="px-3 py-2 font-mono text-slate-500">{i.itemCode}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">{i.partNo || '-'}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{i.itemName}</td>
                        <td className="px-3 py-2 text-right font-mono">
                          {i.unit} {i.unitName}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {fmtMoney(i.salRate)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{stock}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'materials' ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <form onSubmit={saveMaterial} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
            <div className="text-xs font-bold text-slate-800 uppercase">
              {matForm.itemCode ? `Edit Raw Material #${matForm.itemCode}` : 'New Raw Material'}
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <label htmlFor="mas-mat-name" className="font-semibold text-slate-700">Material Name *</label>
                <input
                  id="mas-mat-name"
                  required
                  value={matForm.itemName}
                  onChange={(e) => setMatForm({ ...matForm, itemName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="mas-mat-op1" className="font-semibold text-slate-700">Opening Qty</label>
                  <input
                    id="mas-mat-op1"
                    type="number"
                    step="0.001"
                    value={matForm.opqty}
                    onChange={(e) => setMatForm({ ...matForm, opqty: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="mas-mat-op2" className="font-semibold text-slate-700">Opening Alt Qty</label>
                  <input
                    id="mas-mat-op2"
                    type="number"
                    step="0.001"
                    value={matForm.opqty1}
                    onChange={(e) => setMatForm({ ...matForm, opqty1: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Raw Material
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-3">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Material Name</th>
                  <th className="px-3 py-2 text-right">Opening</th>
                  <th className="px-3 py-2 text-right">Purchased</th>
                  <th className="px-3 py-2 text-right">Consumed</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMaterials.map((m) => {
                  const op = toNum(m.opqty) + toNum(m.opqty1);
                  const bal = op + toNum(m.prqty) - toNum(m.prrqty) - toNum(m.slqty);
                  return (
                    <tr
                      key={m.itemCode}
                      onClick={() =>
                        setMatForm({
                          itemCode: String(m.itemCode),
                          itemName: m.itemName,
                          catCode: m.catCode,
                          opqty: toNum(m.opqty),
                          opqty1: toNum(m.opqty1),
                        })
                      }
                      className="cursor-pointer hover:bg-indigo-50/50"
                    >
                      <td className="px-3 py-2 font-mono">{m.itemCode}</td>
                      <td className="px-3 py-2 font-medium">{m.itemName}</td>
                      <td className="px-3 py-2 text-right font-mono">{op.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono">{toNum(m.prqty).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono">{toNum(m.slqty).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{bal.toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'tax' ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={saveDictItem} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-bold text-slate-800 uppercase">
              Add Configuration / Tax / Sales Book
            </h2>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div>
                <label htmlFor="mas-dict-kind" className="font-semibold text-slate-700">Master Type</label>
                <select
                  id="mas-dict-kind"
                  value={dictKind}
                  onChange={(e) => setDictKind(e.target.value as typeof dictKind)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="areas">Area Master (`FrmArea`)</option>
                  <option value="categories">Item / Material Category (`FrmCat`)</option>
                  <option value="commodities">VAT Commodity Code (`FrmComm`)</option>
                  <option value="narrations">Standard Narration (`FrmNarr`)</option>
                  <option value="sales_books">Sales Book Series (`FrmSalBook`)</option>
                  <option value="sales_taxes">Sales Tax Slab (`FrmSalTax`)</option>
                  <option value="purchase_taxes">Purchase Tax Slab (`FrmPurTax`)</option>
                </select>
              </div>
              <div>
                <label htmlFor="mas-dict-name" className="font-semibold text-slate-700">Name / Label *</label>
                <input
                  id="mas-dict-name"
                  required
                  value={dictName}
                  onChange={(e) => setDictName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              {dictKind === 'sales_taxes' || dictKind === 'purchase_taxes' ? (
                <>
                  <div>
                    <label htmlFor="mas-dict-taxper" className="font-semibold text-slate-700">Tax %</label>
                    <input
                      id="mas-dict-taxper"
                      value={dictTaxPer}
                      onChange={(e) => setDictTaxPer(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="mas-dict-ledger" className="font-semibold text-slate-700">Posting Account Code</label>
                    <input
                      id="mas-dict-ledger"
                      value={dictLedgerCode}
                      onChange={(e) => setDictLedgerCode(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                </>
              ) : (
                <div className="sm:col-span-2">
                  <label htmlFor="mas-dict-extra" className="font-semibold text-slate-700">Prefix / Kind / Code (optional)</label>
                  <input
                    id="mas-dict-extra"
                    value={dictExtra}
                    onChange={(e) => setDictExtra(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Save Dictionary Entry
            </button>
          </form>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div>
              <div className="font-bold text-slate-800">Sales Tax Slabs ({data.salesTaxes.length})</div>
              <div className="mt-1.5 space-y-1">
                {data.salesTaxes.map((t) => (
                  <div key={t.code} className="flex justify-between rounded bg-slate-50 px-2.5 py-1">
                    <span>#{t.code} — {t.taxType}</span>
                    <span className="font-mono">{toNum(t.taxPer)}% (A/C {t.salesCode})</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-bold text-slate-800">Purchase Tax Slabs ({data.purchaseTaxes.length})</div>
              <div className="mt-1.5 space-y-1">
                {data.purchaseTaxes.map((t) => (
                  <div key={t.code} className="flex justify-between rounded bg-slate-50 px-2.5 py-1">
                    <span>#{t.code} — {t.taxType}</span>
                    <span className="font-mono">{toNum(t.taxPer)}% (A/C {t.purCode})</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-bold text-slate-800">Categories ({data.categories.length}) &amp; Areas ({data.areas.length})</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {data.categories.map((c) => (
                  <span key={c.catCode} className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-700">
                    {c.catName}
                  </span>
                ))}
                {data.areas.map((a) => (
                  <span key={a.areaCode} className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                    {a.areaName}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'company' ? (
        <form onSubmit={saveCompany} className="max-w-2xl space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs">
          <h2 className="text-sm font-bold text-slate-900">Company Master (`FrmComMas`)</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="mas-comp-name" className="font-semibold text-slate-700">Company Name</label>
              <input
                id="mas-comp-name"
                value={compForm.companyName}
                onChange={(e) => setCompForm({ ...compForm, companyName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-addr1" className="font-semibold text-slate-700">Address 1</label>
              <input
                id="mas-comp-addr1"
                value={compForm.address1}
                onChange={(e) => setCompForm({ ...compForm, address1: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-city" className="font-semibold text-slate-700">City</label>
              <input
                id="mas-comp-city"
                value={compForm.city}
                onChange={(e) => setCompForm({ ...compForm, city: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-rc" className="font-semibold text-slate-700">RC / TIN No</label>
              <input
                id="mas-comp-rc"
                value={compForm.rcNo}
                onChange={(e) => setCompForm({ ...compForm, rcNo: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-cst" className="font-semibold text-slate-700">CST No</label>
              <input
                id="mas-comp-cst"
                value={compForm.cstNo}
                onChange={(e) => setCompForm({ ...compForm, cstNo: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-phone" className="font-semibold text-slate-700">Phone</label>
              <input
                id="mas-comp-phone"
                value={compForm.phone}
                onChange={(e) => setCompForm({ ...compForm, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="mas-comp-email" className="font-semibold text-slate-700">Email</label>
              <input
                id="mas-comp-email"
                value={compForm.email}
                onChange={(e) => setCompForm({ ...compForm, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
          >
            Update Company Profile
          </button>
        </form>
      ) : null}
    </div>
  );
}

export default function MasterPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading masters...</div>}>
      <MasterPageInner />
    </Suspense>
  );
}
