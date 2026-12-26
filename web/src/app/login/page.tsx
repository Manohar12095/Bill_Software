'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, KeyRound, Lock, Mail, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

interface CompanyMembershipItem {
  companyId: number;
  companyName: string;
  city: string;
  accountYear: string;
  estFlag: 'Y' | 'N';
  role: string;
  fiscalYears: Array<{ id: number; label: string; isActive: boolean }>;
}

interface ClaimableCompanyItem {
  id: number;
  companyName: string;
  city: string;
  accountYear: string;
  hasPassword: boolean;
}

function LoginWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next') || '/';
  const errorParam = searchParams.get('error');

  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'magic'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    errorParam ? `Authentication issue: ${errorParam}` : null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [signedInUser, setSignedInUser] = useState<{ userId: string; email: string } | null>(null);
  const [companies, setCompanies] = useState<CompanyMembershipItem[]>([]);
  const [claimable, setClaimable] = useState<ClaimableCompanyItem[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(0);
  const [selectedFyId, setSelectedFyId] = useState<number>(0);
  const [estFlag, setEstFlag] = useState<'Y' | 'N'>('Y');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimTargetId, setClaimTargetId] = useState<number>(0);
  const [showCreate, setShowCreate] = useState(false);
  const [newCompName, setNewCompName] = useState('');
  const [newCompCity, setNewCompCity] = useState('');
  const [newCompYear, setNewCompYear] = useState('2025-2026');

  const loadCompanyContext = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/company-context', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      setSignedInUser(json.user);
      setCompanies(json.companies ?? []);
      setClaimable(json.claimableCompanies ?? []);

      if (json.active) {
        setSelectedCompanyId(json.active.companyId);
        setSelectedFyId(json.active.fiscalYearId);
        setEstFlag(json.active.estFlag);
      } else if (json.companies?.length > 0) {
        const first = json.companies[0] as CompanyMembershipItem;
        setSelectedCompanyId(first.companyId);
        setSelectedFyId(first.fiscalYears.find((f) => f.isActive)?.id ?? first.fiscalYears[0]?.id ?? 0);
        setEstFlag(first.estFlag);
      } else if (json.claimableCompanies?.length > 0) {
        setClaimTargetId(json.claimableCompanies[0].id);
      }
    } catch {
      // Ignore while unauthenticated
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        void loadCompanyContext();
      }
    });
  }, [loadCompanyContext]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setMessage(null);
    const supabase = createClient();

    try {
      if (authMode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await loadCompanyContext();
      } else if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw error;
        if (data.session) {
          await loadCompanyContext();
        } else {
          setMessage('Verification link sent to your email. Please confirm, then sign in.');
        }
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw error;
        setMessage('Magic sign-in link sent! Check your inbox.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/company-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'select',
          companyId: selectedCompanyId,
          fiscalYearId: selectedFyId,
          estFlag,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to launch workspace');
      router.push(nextPath === '/login' ? '/' : nextPath);
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Selection failed');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/company-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'claim',
          companyId: claimTargetId,
          password: claimPassword,
          estFlag,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to claim company');
      router.push('/');
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Claim failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const yearStart = Number(newCompYear.slice(0, 4)) || 2025;
      const res = await fetch('/api/auth/company-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          companyName: newCompName,
          city: newCompCity,
          accountYear: newCompYear,
          fromDate: `${yearStart}-04-01`,
          toDate: `${yearStart + 1}-03-31`,
          estFlag,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create company');
      router.push('/');
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const currentCompany = companies.find((c) => c.companyId === selectedCompanyId);

  return (
    <main className="min-h-screen bg-linear-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-4 sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-800 bg-white shadow-2xl md:grid-cols-5">
        {/* Left Feature Column */}
        <div className="flex flex-col justify-between bg-slate-900 p-7 text-slate-100 md:col-span-2">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" />
              SparkSoft Cloud ERP
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-white">
              Accounting, Billing &amp; Inventory Suite
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Upgraded modern web workspace built on your proven SparkSoft accounting engine — double-entry DayBook, dual stock ledgers, FIFO bill breakup, Final Accounts, and TN-VAT E-Filing.
            </p>
            <div className="mt-6 space-y-3 text-xs text-slate-300">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>Protected by Supabase Auth, Edge Proxy Verification &amp; PostgreSQL RLS</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                <span>Multi-company &amp; multi-year fiscal isolation with full FY rollover</span>
              </div>
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>Preserves desktop hotkeys: F2 Lookup, Alt+N/E/D/S/L &amp; Ctrl+K</span>
              </div>
            </div>
          </div>
          <div className="mt-8 border-t border-slate-800 pt-4 text-[11px] text-slate-300">
            Legacy Parity Guaranteed • Deployed on Vercel &amp; Supabase
          </div>
        </div>

        {/* Right Auth / Company Selection Form */}
        <div className="p-6 sm:p-8 md:col-span-3">
          {errorMsg ? (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          ) : null}
          {message ? (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {message}
            </div>
          ) : null}

          {!signedInUser ? (
            <div>
              <h2 className="text-lg font-bold text-slate-900">Sign in to SparkSoft ERP</h2>
              <p className="mt-1 text-xs text-slate-500">
                Authenticate with your Supabase operator account before opening company books.
              </p>

              <div className="mt-5 flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-medium">
                {(['signin', 'signup', 'magic'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setAuthMode(m);
                      setErrorMsg(null);
                      setMessage(null);
                    }}
                    className={`flex-1 rounded-md py-1.5 capitalize ${
                      authMode === m
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m === 'signin' ? 'Password Sign In' : m === 'signup' ? 'Create Account' : 'Magic Link'}
                  </button>
                ))}
              </div>

              <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">Email Address</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                      <input
                        id="login-email"
                        name="email"
                        autoComplete="email"
                        type="email"
                        required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="operator@company.com"
                      className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    />
                  </div>
                </div>

                {authMode !== 'magic' ? (
                  <div>
                    <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">Password</label>
                    <div className="relative mt-1">
                      <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                        <input
                          id="login-password"
                          name="password"
                          autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                          type="password"
                          required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                      />
                    </div>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {busy
                    ? 'Please wait...'
                    : authMode === 'signin'
                      ? 'Sign In & Select Company'
                      : authMode === 'signup'
                        ? 'Register Operator Account'
                        : 'Send Magic Login Link'}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Company &amp; Accounting Year (`FrmCompany`)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Signed in as <span className="font-semibold text-slate-700">{signedInUser?.email}</span>
                  </p>
                </div>
                <form action="/auth/signout" method="post">
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Sign Out
                  </button>
                </form>
              </div>

              {companies.length > 0 ? (
                <form onSubmit={handleSelectCompany} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                    Authorized Workspaces
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="select-company" className="block text-xs font-medium text-slate-700">Select Company</label>
                      <select
                        id="select-company"
                        value={selectedCompanyId}
                        onChange={(e) => {
                          const cid = Number(e.target.value);
                          setSelectedCompanyId(cid);
                          const c = companies.find((item) => item.companyId === cid);
                          if (c) {
                            setSelectedFyId(
                              c.fiscalYears.find((f) => f.isActive)?.id ?? c.fiscalYears[0]?.id ?? 0,
                            );
                            setEstFlag(c.estFlag);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {companies.map((c) => (
                          <option key={c.companyId} value={c.companyId}>
                            #{c.companyId} — {c.companyName} ({c.role})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="select-fy" className="block text-xs font-medium text-slate-700">Accounting Year</label>
                      <select
                        id="select-fy"
                        value={selectedFyId}
                        onChange={(e) => setSelectedFyId(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {(currentCompany?.fiscalYears ?? []).map((fy) => (
                          <option key={fy.id} value={fy.id}>
                            FY {fy.label} {fy.isActive ? '(Active)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label htmlFor="est-flag-toggle" className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        id="est-flag-toggle"
                        name="estFlag"
                        type="checkbox"
                        checked={estFlag === 'Y'}
                        onChange={(e) => setEstFlag(e.target.checked ? 'Y' : 'N')}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      Enable Estimate / Combined Ledger Mode (`EstFlag = Y`)
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !selectedCompanyId || !selectedFyId}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      Open Books →
                    </button>
                  </div>
                </form>
              ) : null}

              {claimable.length > 0 ? (
                <form onSubmit={handleClaimCompany} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <div className="text-xs font-bold tracking-wide text-amber-900 uppercase">
                    Claim Migrated Legacy Company
                  </div>
                  <p className="text-xs text-amber-800">
                    Found unlinked migrated company data. Enter the legacy Company Lock Password from `Company.mdb` to claim ownership.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select
                      id="claim-company-select"
                      name="claimCompanyId"
                      aria-label="Select unlinked legacy company to claim"
                      value={claimTargetId}
                      onChange={(e) => setClaimTargetId(Number(e.target.value))}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
                    >
                      {claimable.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.id} — {c.companyName}
                        </option>
                      ))}
                    </select>
                    <input
                      id="claim-company-password"
                      name="claimPassword"
                      autoComplete="off"
                      aria-label="Legacy Company Lock Password"
                      type="password"
                      value={claimPassword}
                      onChange={(e) => setClaimPassword(e.target.value)}
                      placeholder="Legacy Company Password"
                      className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !claimTargetId}
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    Verify Password &amp; Claim Workspace
                  </button>
                </form>
              ) : null}

              <div>
                <button
                  type="button"
                  onClick={() => setShowCreate((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Brand-New Company
                </button>
                {showCreate ? (
                  <form onSubmit={handleCreateCompany} className="mt-3 grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-3">
                    <input
                      required
                      id="new-company-name"
                      name="newCompanyName"
                      aria-label="New Company Name"
                      value={newCompName}
                      onChange={(e) => setNewCompName(e.target.value)}
                      placeholder="Company Name"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                    />
                    <input
                      id="new-company-city"
                      name="newCompanyCity"
                      aria-label="City"
                      value={newCompCity}
                      onChange={(e) => setNewCompCity(e.target.value)}
                      placeholder="City"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      id="new-company-year"
                      name="newCompanyYear"
                      aria-label="Account Year"
                      value={newCompYear}
                      onChange={(e) => setNewCompYear(e.target.value)}
                      placeholder="Account Year (2025-2026)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 sm:col-span-2"
                    >
                      Create Company &amp; Default Chart of Accounts
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading SparkSoft Authentication...
        </div>
      }
    >
      <LoginWorkspaceInner />
    </Suspense>
  );
}
