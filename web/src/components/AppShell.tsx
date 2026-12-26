'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  Command,
  Database,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  ShoppingCart,
  Wrench,
  X,
} from 'lucide-react';
import { useErp } from './ErpContext';

interface NavItem {
  label: string;
  href: string;
  legacyName?: string;
}

interface NavGroup {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    icon: LayoutDashboard,
    items: [{ label: 'ERP Dashboard', href: '/', legacyName: 'MdiFrm Home' }],
  },
  {
    title: 'Master (F2)',
    icon: Database,
    items: [
      { label: 'Accounts & Ledgers', href: '/master?tab=accounts', legacyName: 'FrmMas' },
      { label: 'Finished Goods Items', href: '/master?tab=items', legacyName: 'FrmItmMas' },
      { label: 'Raw Materials', href: '/master?tab=materials', legacyName: 'FrmMatMas' },
      { label: 'Tax, Books & Settings', href: '/master?tab=tax', legacyName: 'FrmSalTax / PurTax' },
    ],
  },
  {
    title: 'Transactions',
    icon: ShoppingCart,
    items: [
      { label: 'Sales Billing', href: '/transactions/sales', legacyName: 'FrmSalBill / FrmEstBill' },
      { label: 'Purchase (Raw & FG)', href: '/transactions/purchases', legacyName: 'FrmPur / FrmPurEnt' },
      { label: 'Receipts & Payments', href: '/transactions/vouchers', legacyName: 'FrmRec / FrmPay' },
      { label: 'Packing & Consumption', href: '/transactions/production', legacyName: 'FrmPack / FrmCon' },
      { label: 'Notes & Returns', href: '/transactions/notes', legacyName: 'FrmCrNote / FrmDrNote' },
    ],
  },
  {
    title: 'Book Keeping',
    icon: BookOpen,
    items: [
      { label: 'Day Book & Cash Book', href: '/book-keeping/daybook', legacyName: 'FrmDayBook / daytot' },
      { label: 'Party Ledger & Breakup', href: '/book-keeping/ledger', legacyName: 'FrmLedPri / Breakup' },
    ],
  },
  {
    title: 'Reports & Statutory',
    icon: BarChart3,
    items: [
      { label: 'Stock Summary & Ledger', href: '/reports/stock', legacyName: 'FrmStk / FrmItemLed' },
      { label: 'Outstanding & Ageing', href: '/reports/outstanding', legacyName: 'FrmOut / FrmAgewise' },
      { label: 'Final Accounts (TB / P&L / BS)', href: '/reports/final-accounts', legacyName: 'FrmTB / FrmPL / FrmBalSheet' },
      { label: 'TN-VAT, CST & E-Filing Excel', href: '/reports/vat', legacyName: 'EFILING_New.xls / C-Form' },
      { label: 'Business Analysis (8 Matrices)', href: '/reports/analysis', legacyName: 'Analysis Registers' },
    ],
  },
  {
    title: 'Utility & Admin',
    icon: Wrench,
    items: [
      { label: 'Year Rollover & FG Delete', href: '/utility', legacyName: 'FrmUpd / FrmFGDel' },
      { label: 'Switch Company / Fiscal Year', href: '/login?step=company', legacyName: 'FrmCompany' },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data, loading, error, refresh, openLookup } = useErp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteQuery('');
        setPaletteOpen((v) => !v);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const allRoutes = useMemo(() => {
    return NAV_GROUPS.flatMap((g) =>
      g.items.map((item) => ({ ...item, group: g.title })),
    ).filter(
      (i) =>
        !paletteQuery.trim() ||
        i.label.toLowerCase().includes(paletteQuery.toLowerCase()) ||
        (i.legacyName ?? '').toLowerCase().includes(paletteQuery.toLowerCase()) ||
        i.group.toLowerCase().includes(paletteQuery.toLowerCase()),
    );
  }, [paletteQuery]);

  const ctx = data?.ctx;

  const toggleGroup = (title: string) =>
    setCollapsedGroups((prev) => ({ ...prev, [title]: !prev[title] }));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-3 sm:px-5 print:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Toggle Menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold tracking-tight text-white shadow-xs">
              SS
            </div>
            <div className="hidden sm:block">
              <div className="text-sm font-bold leading-none text-slate-900">SparkSoft ERP</div>
              <div className="mt-0.5 text-[11px] text-slate-500">Cloud Accounting & Inventory</div>
            </div>
          </Link>

          {ctx ? (
            <Link
              href="/login?step=company"
              className="ml-2 hidden md:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs hover:border-indigo-300 hover:bg-indigo-50/50"
            >
              <Building2 className="h-3.5 w-3.5 text-indigo-600" />
              <span className="font-semibold text-slate-800">{ctx.companyName}</span>
              <span className="text-slate-400">|</span>
              <span className="font-mono text-slate-700">FY {ctx.fiscalYearLabel}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  ctx.estFlag === 'Y'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {ctx.estFlag === 'Y' ? 'EST + TAX' : 'TAX ONLY'}
              </span>
            </Link>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPaletteQuery('');
              setPaletteOpen(true);
            }}
            className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Quick Jump</span>
            <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => openLookup('accounts', () => {})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Quick Lookup (F2)"
          >
            <Command className="h-3.5 w-3.5 text-indigo-600" />
            <span className="hidden md:inline">Lookup</span>
            <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">F2</kbd>
          </button>

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
            title="Keyboard Shortcuts (Alt+H)"
            aria-label="Keyboard Shortcuts"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </button>

          <form action="/auth/signout" method="post">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              title={ctx?.userEmail || 'Sign out'}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </form>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Sidebar Navigation */}
        <aside
          className={`fixed inset-y-14 left-0 z-20 w-64 transform border-r border-slate-200 bg-white transition-transform duration-150 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:translate-x-0 print:hidden ${
            sidebarOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'
          }`}
        >
          <div className="flex h-full flex-col justify-between overflow-y-auto p-3">
            <nav className="space-y-4">
              {NAV_GROUPS.map((group) => {
                const Icon = group.icon;
                const isCollapsed = collapsedGroups[group.title];
                return (
                  <div key={group.title}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.title)}
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-semibold tracking-wider text-slate-600 uppercase hover:text-slate-900"
                    >
                      <span className="flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5" />
                        {group.title}
                      </span>
                      {isCollapsed ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                    {!isCollapsed ? (
                      <div className="mt-1 space-y-0.5">
                        {group.items.map((item) => {
                          const baseHref = item.href.split('?')[0];
                          const active =
                            baseHref === '/' ? pathname === '/' : pathname.startsWith(baseHref);
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setSidebarOpen(false)}
                              className={`block rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                active
                                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {item.label}
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </nav>

            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-500">
              <div className="flex items-center justify-between font-semibold text-slate-700">
                <span>Operator Session</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-700">
                  {ctx?.role ?? 'auth'}
                </span>
              </div>
              <div className="mt-1 truncate text-slate-600">{ctx?.userEmail ?? 'Loading...'}</div>
            </div>
          </div>
        </aside>

        {/* Main Content Canvas */}
        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {loading && !data ? (
            <div className="flex h-64 items-center justify-center" role="status" aria-live="polite">
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-xs">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                <span className="text-sm font-medium text-slate-700">
                  Loading SparkSoft workspace...
                </span>
              </div>
            </div>
          ) : error && !data ? (
            <div className="flex h-64 items-center justify-center" role="alert">
              <div className="max-w-md rounded-xl border border-rose-200 bg-white p-5 shadow-xs space-y-3">
                <div className="text-sm font-semibold text-rose-700">
                  Could not load SparkSoft workspace
                </div>
                <p className="text-xs text-slate-600">{error}</p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void refresh()}
                    className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Retry
                  </button>
                  <Link
                    href="/login?step=company"
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Switch Company / Sign In
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Ctrl+K Command Palette */}
      {paletteOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Jump Command Palette"
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 pt-20 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5">
              <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <input
                autoFocus
                name="quick-jump-query"
                aria-label="Jump to module or legacy VB form name"
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && allRoutes[0]) {
                    router.push(allRoutes[0].href);
                    setPaletteOpen(false);
                  }
                }}
                placeholder="Jump to module or legacy VB form name (e.g. Sales, FrmTB, EFILING, FrmUpd)..."
                className="flex-1 text-sm outline-none"
              />
              <button
                type="button"
                aria-label="Close Command Palette"
                onClick={() => setPaletteOpen(false)}
                className="rounded p-1 text-slate-600 hover:text-slate-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {allRoutes.map((r) => (
                <button
                  key={r.href}
                  type="button"
                  onClick={() => {
                    router.push(r.href);
                    setPaletteOpen(false);
                  }}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-indigo-50"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">{r.label}</div>
                    <div className="text-xs text-slate-500">{r.group}</div>
                  </div>
                  {r.legacyName ? (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {r.legacyName}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Keyboard Shortcuts Reference */}
      {shortcutsOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="SparkSoft Rapid Keyboard Shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Keyboard className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                SparkSoft Rapid Keyboard Shortcuts
              </h2>
              <button
                type="button"
                aria-label="Close Keyboard Shortcuts"
                onClick={() => setShortcutsOpen(false)}
                className="text-slate-600 hover:text-slate-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {[
                ['F2', 'Open Quick Account / Item Lookup Modal'],
                ['Ctrl + K', 'Jump to any ERP screen or legacy form'],
                ['Alt + N', 'Clear / New entry on active form'],
                ['Alt + S', 'Save / Post active form or voucher'],
                ['Alt + E', 'Focus Search / Edit mode'],
                ['Alt + D', 'Delete selected entry (with confirmation)'],
                ['Alt + L', 'Switch to List / Register view'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between py-1">
                  <span className="text-slate-700">{desc}</span>
                  <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700">
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
