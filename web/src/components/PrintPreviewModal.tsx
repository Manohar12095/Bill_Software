'use client';

import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, Printer, X } from 'lucide-react';
import type { PrintableDocument } from '@/lib/services/print-format';

interface PrintPreviewModalProps {
  doc: PrintableDocument | null;
  onClose: () => void;
}

export function PrintPreviewModal({ doc, onClose }: PrintPreviewModalProps) {
  const [tab, setTab] = useState<'formatted' | 'raw'>('formatted');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc) return null;

  const handleDownloadTxt = () => {
    const blob = new Blob([doc.rawText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(doc.rawText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={doc.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs print:static print:bg-white print:p-0"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:border-0 print:shadow-none">
        {/* Toolbar (hidden during window.print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 print:hidden">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <span className="font-semibold text-slate-900">{doc.title}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setTab('formatted')}
                className={`rounded-md px-2.5 py-1 ${
                  tab === 'formatted' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Print Layout
              </button>
              <button
                type="button"
                onClick={() => setTab('raw')}
                className={`rounded-md px-2.5 py-1 ${
                  tab === 'raw' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Raw .TXT (Dot-Matrix)
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy TXT'}
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              .TXT
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
              aria-label="Close Print Preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="overflow-auto p-6 print:p-0">
          {tab === 'raw' ? (
            <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {doc.rawText}
            </pre>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5 text-slate-900">
              <div className="border-b-2 border-slate-900 pb-3 text-center">
                <h2 className="text-lg font-bold tracking-wide uppercase">{doc.companyHeader.name}</h2>
                {doc.companyHeader.address ? (
                  <p className="text-xs text-slate-600">{doc.companyHeader.address}</p>
                ) : null}
                {doc.companyHeader.taxIds ? (
                  <p className="text-xs font-medium text-slate-700">{doc.companyHeader.taxIds}</p>
                ) : null}
                <div className="mt-2 inline-block rounded border border-slate-300 bg-slate-50 px-3 py-0.5 text-xs font-semibold">
                  {doc.title}
                </div>
                {doc.subtitle ? <p className="mt-1 text-xs text-slate-600">{doc.subtitle}</p> : null}
              </div>

              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-y border-slate-400 bg-slate-100">
                    {doc.columns.map((c) => (
                      <th
                        key={c.key}
                        className={`px-2 py-1.5 font-semibold text-slate-700 ${
                          c.align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {doc.rows.map((r, idx) => (
                    <tr key={idx} className="border-b border-slate-200">
                      {doc.columns.map((c) => (
                        <td
                          key={c.key}
                          className={`px-2 py-1.5 ${
                            c.align === 'right' ? 'text-right font-mono tabular-nums' : 'text-left'
                          }`}
                        >
                          {String(r[c.key] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              {doc.summaryLines && doc.summaryLines.length > 0 ? (
                <div className="ml-auto max-w-xs space-y-1 border-t border-slate-400 pt-2 text-xs">
                  {doc.summaryLines.map((s, i) => (
                    <div
                      key={i}
                      className={`flex justify-between ${
                        i === doc.summaryLines!.length - 1
                          ? 'border-t border-slate-900 pt-1 text-sm font-bold'
                          : ''
                      }`}
                    >
                      <span>{s.label}</span>
                      <span className="font-mono tabular-nums">{s.value}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {doc.footerNote ? (
                <div className="flex justify-between pt-8 text-xs text-slate-600">
                  <span>Receiver&apos;s Signature</span>
                  <span className="font-semibold text-slate-900">{doc.footerNote}</span>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
