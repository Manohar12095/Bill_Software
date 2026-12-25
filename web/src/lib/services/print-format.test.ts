import { describe, expect, it } from 'vitest';
import { formatSalesBillText, formatTabularTextReport } from './print-format';

describe('SparkSoft print formatting', () => {
  it('generates 78-column legacy Sales Invoice .TXT & structured rows', () => {
    const doc = formatSalesBillText({
      companyName: 'ASHOKA PLASTICS',
      companyAddr: 'MADURAI',
      billNo: 2186,
      billDate: '2022-10-28',
      partyName: 'BHARATHI STORES',
      mode: 'H',
      cstBill: 'N',
      lines: [
        {
          sNo: 1,
          partNo: 'A101',
          itemName: 'PLASTIC BOX',
          cp: 'C',
          qty: 10,
          rate: 699,
          amount: 6990,
        },
      ],
      total: 6990,
      disr: 5,
      disAmt: 349.5,
      packing: 0,
      stPer: 0,
      stAmt: 0,
      scPer: 0,
      scAmt: 0,
      frgt: 0,
      rndo: 0.5,
      billAmt: 6641,
    });

    expect(doc.rawText).toContain('ASHOKA PLASTICS');
    expect(doc.rawText).toContain('2186');
    expect(doc.rawText).toContain('6641.00');
    expect(doc.summaryLines?.at(-1)?.value).toBe('6,641.00');
  });

  it('generates aligned tabular text reports', () => {
    const rep = formatTabularTextReport({
      companyName: 'ASHOKA PLASTICS',
      title: 'TRIAL BALANCE',
      columns: [
        { key: 'code', label: 'Code', width: 6 },
        { key: 'name', label: 'Account', width: 20 },
        { key: 'amt', label: 'Amount', width: 12, align: 'right' },
      ],
      rows: [{ code: 1, name: 'CASH IN HAND', amt: 15000 }],
    });
    expect(rep.rawText).toContain('TRIAL BALANCE');
    expect(rep.rawText).toContain('15000');
  });
});
