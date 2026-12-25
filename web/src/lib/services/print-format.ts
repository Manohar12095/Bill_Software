import { fmtDateIN, fmtMoney, fmtPlain, toNum } from '@/lib/format';

function padRight(s: string, len: number): string {
  const str = (s ?? '').slice(0, len);
  return str + ' '.repeat(Math.max(0, len - str.length));
}

function padLeft(s: string, len: number): string {
  const str = (s ?? '').slice(0, len);
  return ' '.repeat(Math.max(0, len - str.length)) + str;
}

function center(s: string, width: number): string {
  const str = (s ?? '').slice(0, width);
  const left = Math.floor((width - str.length) / 2);
  return ' '.repeat(Math.max(0, left)) + str;
}

export interface PrintableDocument {
  title: string;
  subtitle?: string;
  companyHeader: {
    name: string;
    address: string;
    taxIds?: string;
    phone?: string;
  };
  columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>;
  rows: Array<Record<string, string | number>>;
  summaryLines?: Array<{ label: string; value: string }>;
  footerNote?: string;
  rawText: string;
}

export function formatSalesBillText(params: {
  companyName: string;
  companyAddr?: string;
  tinNo?: string;
  billNo: number;
  billPrefix?: string;
  billDate: string;
  partyName: string;
  partyAddr?: string;
  partyTin?: string;
  mode: string;
  cstBill: string;
  lines: Array<{
    sNo: number;
    partNo: string;
    itemName: string;
    cp: string;
    qty: number;
    rate: number;
    amount: number;
  }>;
  total: number;
  disr: number;
  disAmt: number;
  packing: number;
  stPer: number;
  stAmt: number;
  scPer: number;
  scAmt: number;
  frgt: number;
  rndo: number;
  billAmt: number;
}): PrintableDocument {
  const W = 78;
  const lineSep = '-'.repeat(W);
  const eqSep = '='.repeat(W);
  const docNo = `${params.billPrefix ?? ''}${params.billNo}`.trim();
  const invLabel =
    params.cstBill === 'Y'
      ? 'CST TAX INVOICE'
      : params.stAmt > 0
        ? 'TAX INVOICE'
        : params.mode === 'C'
          ? 'CASH BILL'
          : 'CREDIT INVOICE / ESTIMATE';

  const txt: string[] = [
    center(params.companyName.toUpperCase(), W),
    params.companyAddr ? center(params.companyAddr, W) : '',
    params.tinNo ? center(`TIN / CST: ${params.tinNo}`, W) : '',
    eqSep,
    center(invLabel, W),
    lineSep,
    `To: ${padRight(params.partyName, 44)} Bill No  : ${docNo}`,
    `    ${padRight(params.partyAddr ?? '', 44)} Date     : ${fmtDateIN(params.billDate)}`,
    `TIN:${padRight(params.partyTin ?? '-', 44)} Mode     : ${params.mode === 'C' ? 'CASH' : 'CREDIT'}`,
    lineSep,
    `${padRight('SNo', 4)} ${padRight('Part', 8)} ${padRight('Particulars', 28)} ${padRight('U', 2)} ${padLeft('Qty', 6)} ${padLeft('Rate', 10)} ${padLeft('Amount', 12)}`,
    lineSep,
    ...params.lines.map(
      (l) =>
        `${padRight(String(l.sNo), 4)} ${padRight(l.partNo, 8)} ${padRight(l.itemName, 28)} ${padRight(l.cp, 2)} ${padLeft(String(l.qty), 6)} ${padLeft(fmtPlain(l.rate), 10)} ${padLeft(fmtPlain(l.amount), 12)}`,
    ),
    lineSep,
    `${padRight('', 48)} ${padRight('Gross Total:', 16)} ${padLeft(fmtPlain(params.total), 12)}`,
  ];

  if (params.disAmt !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight(`Discount (${params.disr}%):`, 16)} ${padLeft(fmtPlain(-params.disAmt), 12)}`,
    );
  }
  if (params.packing !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight('Packing:', 16)} ${padLeft(fmtPlain(params.packing), 12)}`,
    );
  }
  if (params.stAmt !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight(`Tax (${params.stPer}%):`, 16)} ${padLeft(fmtPlain(params.stAmt), 12)}`,
    );
  }
  if (params.scAmt !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight(`Surcharge (${params.scPer}%):`, 16)} ${padLeft(fmtPlain(params.scAmt), 12)}`,
    );
  }
  if (params.frgt !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight('Freight:', 16)} ${padLeft(fmtPlain(params.frgt), 12)}`,
    );
  }
  if (params.rndo !== 0) {
    txt.push(
      `${padRight('', 48)} ${padRight('Round Off:', 16)} ${padLeft(fmtPlain(params.rndo), 12)}`,
    );
  }

  txt.push(eqSep);
  txt.push(
    `${padRight('', 48)} ${padRight('NET BILL AMT:', 16)} ${padLeft(fmtPlain(params.billAmt), 12)}`,
  );
  txt.push(eqSep);
  txt.push('');
  txt.push(`${padRight('Receiver Signature', 45)} For ${params.companyName}`);

  return {
    title: `${invLabel} #${docNo}`,
    subtitle: `Date: ${fmtDateIN(params.billDate)} • ${params.partyName}`,
    companyHeader: {
      name: params.companyName,
      address: params.companyAddr ?? '',
      taxIds: params.tinNo ? `TIN: ${params.tinNo}` : undefined,
    },
    columns: [
      { key: 'sNo', label: 'S.No', align: 'right' },
      { key: 'partNo', label: 'Part No' },
      { key: 'itemName', label: 'Description' },
      { key: 'cp', label: 'C/P' },
      { key: 'qty', label: 'Qty', align: 'right' },
      { key: 'rate', label: 'Rate', align: 'right' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows: params.lines.map((l) => ({
      sNo: l.sNo,
      partNo: l.partNo,
      itemName: l.itemName,
      cp: l.cp,
      qty: l.qty,
      rate: fmtMoney(l.rate),
      amount: fmtMoney(l.amount),
    })),
    summaryLines: [
      { label: 'Gross Total', value: fmtMoney(params.total) },
      ...(params.disAmt ? [{ label: `Discount (${params.disr}%)`, value: `-${fmtMoney(params.disAmt)}` }] : []),
      ...(params.packing ? [{ label: 'Packing', value: fmtMoney(params.packing) }] : []),
      ...(params.stAmt ? [{ label: `VAT / CST (${params.stPer}%)`, value: fmtMoney(params.stAmt) }] : []),
      ...(params.scAmt ? [{ label: `Surcharge (${params.scPer}%)`, value: fmtMoney(params.scAmt) }] : []),
      ...(params.frgt ? [{ label: 'Freight', value: fmtMoney(params.frgt) }] : []),
      ...(params.rndo ? [{ label: 'Round Off', value: fmtMoney(params.rndo) }] : []),
      { label: 'Net Bill Amount', value: fmtMoney(params.billAmt) },
    ],
    footerNote: `For ${params.companyName}`,
    rawText: txt.filter((l) => l !== undefined).join('\n'),
  };
}

export function formatTabularTextReport(params: {
  companyName: string;
  title: string;
  subtitle?: string;
  columns: Array<{ key: string; label: string; width: number; align?: 'left' | 'right' }>;
  rows: Array<Record<string, string | number>>;
  summaryLines?: Array<{ label: string; value: string }>;
}): PrintableDocument {
  const totalWidth = Math.max(
    72,
    params.columns.reduce((s, c) => s + c.width + 1, 0),
  );
  const sep = '-'.repeat(totalWidth);

  const lines: string[] = [
    center(params.companyName.toUpperCase(), totalWidth),
    center(params.title, totalWidth),
    params.subtitle ? center(params.subtitle, totalWidth) : '',
    sep,
    params.columns
      .map((c) => (c.align === 'right' ? padLeft(c.label, c.width) : padRight(c.label, c.width)))
      .join(' '),
    sep,
    ...params.rows.map((row) =>
      params.columns
        .map((c) => {
          const val = String(row[c.key] ?? '');
          return c.align === 'right' ? padLeft(val, c.width) : padRight(val, c.width);
        })
        .join(' '),
    ),
    sep,
  ];

  if (params.summaryLines?.length) {
    for (const s of params.summaryLines) {
      lines.push(`${padRight(s.label, totalWidth - 18)} ${padLeft(s.value, 17)}`);
    }
    lines.push(sep);
  }

  return {
    title: params.title,
    subtitle: params.subtitle,
    companyHeader: { name: params.companyName, address: '' },
    columns: params.columns.map((c) => ({ key: c.key, label: c.label, align: c.align })),
    rows: params.rows.map((r) => {
      const obj: Record<string, string | number> = {};
      for (const c of params.columns) {
        const raw = r[c.key];
        obj[c.key] = typeof raw === 'number' && c.align === 'right' ? fmtMoney(toNum(raw)) : (raw ?? '');
      }
      return obj;
    }),
    summaryLines: params.summaryLines,
    rawText: lines.filter(Boolean).join('\n'),
  };
}
