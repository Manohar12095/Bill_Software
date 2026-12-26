'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { type LookupKind, useErp } from './ErpContext';

export interface SelectOption {
  value: number;
  label: string;
  meta?: string;
}

interface SearchSelectProps {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  options: SelectOption[];
  placeholder?: string;
  lookupKind?: LookupKind;
}

export function SearchSelect({
  label,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  lookupKind,
}: SearchSelectProps) {
  const { openLookup } = useErp();
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const triggerId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return options
      .filter(
        (o) =>
          !q ||
          o.label.toLowerCase().includes(q) ||
          String(o.value).includes(q) ||
          (o.meta ?? '').toLowerCase().includes(q),
      )
      .slice(0, 60);
  }, [options, filter]);

  return (
    <div ref={containerRef} className="relative">
      {label ? (
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor={triggerId} className="text-xs font-semibold text-slate-700">
            {label}
          </label>
          {lookupKind ? (
            <button
              type="button"
              onClick={() => openLookup(lookupKind, (code) => onChange(code))}
              className="text-[10px] font-semibold text-indigo-600 hover:underline"
            >
              F2 Lookup
            </button>
          ) : null}
        </div>
      ) : null}

      <button
        id={triggerId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label || placeholder}
        onClick={() => {
          setFilter('');
          setOpen((v) => !v);
        }}
        className="flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-left text-xs text-slate-900 hover:border-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
      >
        <span className="truncate">
          {selected ? `#${selected.value} — ${selected.label}` : placeholder}
        </span>
        <Search className="ml-2 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 p-2">
            <input
              autoFocus
              name={`${triggerId}-filter`}
              aria-label={label ? `Search ${label}` : 'Search options'}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter' && filtered[0]) {
                  e.preventDefault();
                  onChange(filtered[0].value);
                  setOpen(false);
                }
              }}
              placeholder="Search code or name..."
              className="w-full rounded border border-slate-200 px-2.5 py-1 text-xs outline-none focus:border-indigo-500"
            />
          </div>
          <div role="listbox" aria-label={label || placeholder} className="max-h-56 divide-y divide-slate-100 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-3 text-center text-xs text-slate-500">No matches</div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-indigo-50 ${
                    opt.value === value ? 'bg-indigo-50 font-semibold text-indigo-700' : ''
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] text-slate-600">
                    #{opt.value}
                    {opt.meta ? ` • ${opt.meta}` : ''}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
