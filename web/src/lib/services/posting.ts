import { metric } from '@vercel/functions';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { round2, round4, toNum } from '@/lib/format';
import {
  allocateFifoReceipts,
  computeInvoiceTotals,
  computePhysicalPieces,
  computeSalesLineAmount,
  splitPiecesToCasePcs,
} from '@/lib/services/calculations';
import type {
  consumptionInputSchema,
  dayBookEntrySchema,
  noteInputSchema,
  packingInputSchema,
  paymentInputSchema,
  purchaseBillInputSchema,
  receiptInputSchema,
  salesBillInputSchema,
} from '@/lib/validators';
import type { z } from 'zod';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

async function nextDayBookRecNo(
  tx: Tx,
  companyId: number,
  fiscalYearId: number,
): Promise<number> {
  const [row] = await tx
    .select({ maxRec: sql<number>`COALESCE(MAX(${schema.dayBook.recNo}), 0)::bigint` })
    .from(schema.dayBook)
    .where(
      and(
        eq(schema.dayBook.companyId, companyId),
        eq(schema.dayBook.fiscalYearId, fiscalYearId),
      ),
    );
  return Number(row?.maxRec ?? 0) + 1;
}

/**
 * Recalculate `masters.debit`, `masters.credit`, `masters.tb_amount`, and `masters.cl_amount`
 * for the specified account codes from opening balance + day_book rows.
 */
export async function syncMasterLedgerBalances(
  tx: Tx,
  companyId: number,
  fiscalYearId: number,
  codes: number[],
) {
  const uniqueCodes = [...new Set(codes.filter((c) => Number.isFinite(c) && c > 0))];
  if (uniqueCodes.length === 0) return;

  const masterRows = await tx
    .select()
    .from(schema.masters)
    .where(
      and(
        eq(schema.masters.companyId, companyId),
        eq(schema.masters.fiscalYearId, fiscalYearId),
        inArray(schema.masters.code, uniqueCodes),
      ),
    );

  const ledgerAggs = await tx
    .select({
      code: schema.dayBook.code,
      debitSum: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'D' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
      creditSum: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'C' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
    })
    .from(schema.dayBook)
    .where(
      and(
        eq(schema.dayBook.companyId, companyId),
        eq(schema.dayBook.fiscalYearId, fiscalYearId),
        inArray(schema.dayBook.code, uniqueCodes),
      ),
    )
    .groupBy(schema.dayBook.code);

  const aggMap = new Map(
    ledgerAggs.map((a) => [a.code, { dr: toNum(a.debitSum), cr: toNum(a.creditSum) }]),
  );

  for (const m of masterRows) {
    const agg = aggMap.get(m.code) ?? { dr: 0, cr: 0 };
    const opSigned = (m.opBalDc === 'C' ? -1 : 1) * toNum(m.opBal);
    const closingSigned = round2(opSigned + agg.dr - agg.cr);
    await tx
      .update(schema.masters)
      .set({
        debit: String(round2(agg.dr)),
        credit: String(round2(agg.cr)),
        tbAmount: String(closingSigned),
        clAmount: String(closingSigned),
        balAmount: String(closingSigned),
      })
      .where(eq(schema.masters.id, m.id));
  }
}

/**
 * Recalculate `day_tot` cash running chain from `fromDate` onward and sync Cash A/C (Code=1).
 * Legacy SparkSoft invariant: `cl_cash = op_cash - total_debit + total_credit`.
 */
export async function recalcDayTotFromDate(
  tx: Tx,
  companyId: number,
  fiscalYearId: number,
  fromDate: string,
) {
  const dailySums = await tx
    .select({
      tdate: schema.dayBook.date1,
      totalDebit: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'D' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
      totalCredit: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'C' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
    })
    .from(schema.dayBook)
    .where(
      and(
        eq(schema.dayBook.companyId, companyId),
        eq(schema.dayBook.fiscalYearId, fiscalYearId),
        gte(schema.dayBook.date1, fromDate),
      ),
    )
    .groupBy(schema.dayBook.date1)
    .orderBy(asc(schema.dayBook.date1));

  // Find opening cash immediately before `fromDate`
  const [prevTot] = await tx
    .select()
    .from(schema.dayTot)
    .where(
      and(
        eq(schema.dayTot.companyId, companyId),
        eq(schema.dayTot.fiscalYearId, fiscalYearId),
        sql`${schema.dayTot.tdate} < ${fromDate}`,
      ),
    )
    .orderBy(desc(schema.dayTot.tdate))
    .limit(1);

  let runningCash = 0;
  if (prevTot) {
    runningCash = toNum(prevTot.clCash);
  } else {
    const [firstExisting] = await tx
      .select()
      .from(schema.dayTot)
      .where(
        and(
          eq(schema.dayTot.companyId, companyId),
          eq(schema.dayTot.fiscalYearId, fiscalYearId),
          gte(schema.dayTot.tdate, fromDate),
        ),
      )
      .orderBy(asc(schema.dayTot.tdate))
      .limit(1);

    if (firstExisting) {
      runningCash = toNum(firstExisting.opCash);
    } else {
      const [cashMaster] = await tx
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, companyId),
            eq(schema.masters.fiscalYearId, fiscalYearId),
            eq(schema.masters.code, 1),
          ),
        )
        .limit(1);
      runningCash = cashMaster
        ? (cashMaster.opBalDc === 'C' ? -1 : 1) * toNum(cashMaster.opBal)
        : 0;
    }
  }

  // Delete & rebuild `day_tot` from `fromDate` cleanly
  await tx
    .delete(schema.dayTot)
    .where(
      and(
        eq(schema.dayTot.companyId, companyId),
        eq(schema.dayTot.fiscalYearId, fiscalYearId),
        gte(schema.dayTot.tdate, fromDate),
      ),
    );

  for (const row of dailySums) {
    const dr = round2(toNum(row.totalDebit));
    const cr = round2(toNum(row.totalCredit));
    const opCash = round2(runningCash);
    const clCash = round2(opCash - dr + cr);
    runningCash = clCash;

    await tx.insert(schema.dayTot).values({
      companyId,
      fiscalYearId,
      tdate: row.tdate,
      opCash: String(opCash),
      totalDebit: String(dr),
      totalCredit: String(cr),
      clCash: String(clCash),
    });
  }

  // Keep Cash A/C (code = 1) summary current
  const [latestTot] = await tx
    .select()
    .from(schema.dayTot)
    .where(
      and(
        eq(schema.dayTot.companyId, companyId),
        eq(schema.dayTot.fiscalYearId, fiscalYearId),
      ),
    )
    .orderBy(desc(schema.dayTot.tdate))
    .limit(1);

  if (latestTot) {
    await tx
      .update(schema.masters)
      .set({
        tbAmount: latestTot.clCash,
        clAmount: latestTot.clCash,
        balAmount: latestTot.clCash,
      })
      .where(
        and(
          eq(schema.masters.companyId, companyId),
          eq(schema.masters.fiscalYearId, fiscalYearId),
          eq(schema.masters.code, 1),
        ),
      );
  }
}

/**
 * Create or update a Sales Bill (`SalesBill` + `SalesItem` + `DayBook` + `Billbreakup_Sales` + `ItemMaster.slqty`).
 */
export async function saveSalesBill(
  ctx: ActiveErpContext,
  input: z.infer<typeof salesBillInputSchema>,
) {
  const startedAt = performance.now();
  const db = getDb();

  try {
    const result = await db.transaction(async (tx) => {
      const salBookCode = input.salBookCode ?? 1;
      let billNo = input.billNo;
      if (!billNo) {
        const [maxRow] = await tx
          .select({ maxBill: sql<number>`COALESCE(MAX(${schema.salesBills.billNo}), 0)::bigint` })
          .from(schema.salesBills)
          .where(
            and(
              eq(schema.salesBills.companyId, ctx.companyId),
              eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
              eq(schema.salesBills.salBookCode, salBookCode),
            ),
          );
        billNo = Number(maxRow?.maxBill ?? 0) + 1;
      }

      // Check existing bill for edit reversal
      const [existingBill] = await tx
        .select()
        .from(schema.salesBills)
        .where(
          and(
            eq(schema.salesBills.companyId, ctx.companyId),
            eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
            eq(schema.salesBills.salBookCode, salBookCode),
            eq(schema.salesBills.billNo, billNo),
          ),
        )
        .limit(1);

      const affectedCodes = new Set<number>([input.partyCode, input.salesCode]);

      if (existingBill) {
        affectedCodes.add(existingBill.partyCode);
        affectedCodes.add(existingBill.salesCode);

        const oldItems = await tx
          .select()
          .from(schema.salesItems)
          .where(
            and(
              eq(schema.salesItems.companyId, ctx.companyId),
              eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
              eq(schema.salesItems.salBookCode, salBookCode),
              eq(schema.salesItems.billNo, billNo),
            ),
          );

        for (const oldLine of oldItems) {
          const [im] = await tx
            .select()
            .from(schema.itemMasters)
            .where(
              and(
                eq(schema.itemMasters.companyId, ctx.companyId),
                eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
                eq(schema.itemMasters.itemCode, oldLine.itemCode),
              ),
            )
            .limit(1);
          if (im) {
            const pcs = computePhysicalPieces(oldLine.qty, oldLine.cp === 'P' ? 'P' : 'C', im.unit);
            await tx
              .update(schema.itemMasters)
              .set({ slqty: Math.max(0, im.slqty - pcs) })
              .where(eq(schema.itemMasters.id, im.id));
          }
        }

        await tx
          .delete(schema.salesItems)
          .where(
            and(
              eq(schema.salesItems.companyId, ctx.companyId),
              eq(schema.salesItems.fiscalYearId, ctx.fiscalYearId),
              eq(schema.salesItems.salBookCode, salBookCode),
              eq(schema.salesItems.billNo, billNo),
            ),
          );

        await tx
          .delete(schema.dayBook)
          .where(
            and(
              eq(schema.dayBook.companyId, ctx.companyId),
              eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
              eq(schema.dayBook.type, 'SAL'),
              eq(schema.dayBook.vouNo, billNo),
            ),
          );

        await tx
          .delete(schema.billBreakupSales)
          .where(
            and(
              eq(schema.billBreakupSales.companyId, ctx.companyId),
              eq(schema.billBreakupSales.fiscalYearId, ctx.fiscalYearId),
              eq(schema.billBreakupSales.billNo, billNo),
            ),
          );

        await tx.delete(schema.salesBills).where(eq(schema.salesBills.id, existingBill.id));
      }

      // Fetch item masters for all lines
      const itemCodes = [...new Set(input.items.map((l) => l.itemCode))];
      const itemRows = await tx
        .select()
        .from(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            inArray(schema.itemMasters.itemCode, itemCodes),
          ),
        );
      const itemMap = new Map(itemRows.map((i) => [i.itemCode, i]));

      const preparedLines = input.items.map((line, idx) => {
        const im = itemMap.get(line.itemCode);
        const amount = computeSalesLineAmount(line.qty, line.rate);
        return {
          recNo: idx + 1,
          itemCode: line.itemCode,
          partNo: line.partNo || im?.partNo || '',
          cp: line.cp,
          rate: line.rate,
          qty: line.qty,
          amount,
          unitMultiplier: im?.unit ?? 1,
          itemMasterDbId: im?.id,
          currentSlqty: im?.slqty ?? 0,
        };
      });

      const grossTotal = preparedLines.reduce((s, l) => s + l.amount, 0);
      const totals = computeInvoiceTotals({
        grossTotal,
        disr: input.disr,
        packing: input.packing,
        stPer: input.stPer,
        scPer: input.scPer,
        frgt: input.frgt,
        roundoff: input.roundoff !== 'N',
      });

      const [party] = await tx
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.masters.code, input.partyCode),
          ),
        )
        .limit(1);

      const [savedBill] = await tx
        .insert(schema.salesBills)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          salBookCode,
          billPrefix: input.billPrefix ?? '',
          billNo,
          billDate: input.billDate,
          partyCode: input.partyCode,
          salesCode: input.salesCode,
          total: String(totals.total),
          disprt: input.disprt ?? '',
          disr: String(input.disr),
          disAmt: String(totals.disAmt),
          packing: String(totals.packing),
          stPer: String(input.stPer),
          stAmt: String(totals.stAmt),
          scPer: String(input.scPer),
          scAmt: String(totals.scAmt),
          frgt: String(totals.frgt),
          rndo: String(totals.rndo),
          billAmt: String(totals.billAmt),
          mode: input.mode,
          cstBill: input.cstBill,
          formNo: input.formNo ?? '',
          formDate: input.formDate ?? null,
          charity: 'N',
          cashParty: input.cashParty ?? '',
          roundoff: input.roundoff ?? 'Y',
          name: input.name || party?.name || '',
          tinNo: input.tinNo || party?.tinNo || '',
          issueDate: input.issueDate ?? null,
        })
        .returning();

      for (const line of preparedLines) {
        await tx.insert(schema.salesItems).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: line.recNo,
          salBookCode,
          billNo,
          itemCode: line.itemCode,
          cp: line.cp,
          rate: String(line.rate),
          qty: line.qty,
          amount: String(line.amount),
          partNo: line.partNo,
        });

        if (line.itemMasterDbId) {
          const pcs = computePhysicalPieces(line.qty, line.cp, line.unitMultiplier);
          await tx
            .update(schema.itemMasters)
            .set({ slqty: line.currentSlqty + pcs })
            .where(eq(schema.itemMasters.id, line.itemMasterDbId));
        }
      }

      // Bill Breakup for Credit Sales ('H')
      if (input.mode === 'H') {
        await tx.insert(schema.billBreakupSales).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          billNo,
          billDate: input.billDate,
          partyCode: input.partyCode,
          part: `Bill No.${billNo}`,
          billAmt: String(totals.billAmt),
          recAmt: '0',
          tempAmt: '0',
          recDate: null,
        });
      }

      // DayBook Posting (`SAL`):
      // Credit bills post individual party Debit (`vouNo = billNo`) + daily aggregated Sales Register Credit (`vouNo = 0`).
      let recNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
      if (input.mode === 'H') {
        await tx.insert(schema.dayBook).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: recNo++,
          date1: input.billDate,
          code: input.partyCode,
          part: `As Per Bill No. ${billNo}`,
          part1: '',
          part2: '',
          part3: '',
          part4: '',
          part5: '',
          amount: String(totals.billAmt),
          dc: 'D',
          ledRecNo: '0',
          vouNo: billNo,
          type: 'SAL',
          slNo: 0,
        });
      }

      // Rebuild the daily Sales Register Credit line for `billDate` + `salesCode` cleanly
      const salesDatesToRefresh = new Set<string>([input.billDate]);
      if (existingBill && existingBill.billDate !== input.billDate) {
        salesDatesToRefresh.add(existingBill.billDate);
      }

      for (const dt of salesDatesToRefresh) {
        await tx
          .delete(schema.dayBook)
          .where(
            and(
              eq(schema.dayBook.companyId, ctx.companyId),
              eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
              eq(schema.dayBook.type, 'SAL'),
              eq(schema.dayBook.dc, 'C'),
              eq(schema.dayBook.vouNo, 0),
              eq(schema.dayBook.date1, dt),
              eq(schema.dayBook.code, input.salesCode),
            ),
          );

        const [daySum] = await tx
          .select({
            sumAmt: sql<string>`COALESCE(SUM(${schema.salesBills.billAmt}), 0)`,
          })
          .from(schema.salesBills)
          .where(
            and(
              eq(schema.salesBills.companyId, ctx.companyId),
              eq(schema.salesBills.fiscalYearId, ctx.fiscalYearId),
              eq(schema.salesBills.billDate, dt),
              eq(schema.salesBills.salesCode, input.salesCode),
            ),
          );

        const totalSalesForDay = round2(toNum(daySum?.sumAmt));
        if (totalSalesForDay > 0) {
          await tx.insert(schema.dayBook).values({
            companyId: ctx.companyId,
            fiscalYearId: ctx.fiscalYearId,
            recNo: recNo++,
            date1: dt,
            code: input.salesCode,
            part: 'As Per Sales Register',
            part1: '',
            part2: '',
            part3: '',
            part4: '',
            part5: '',
            amount: String(totalSalesForDay),
            dc: 'C',
            ledRecNo: '0',
            vouNo: 0,
            type: 'SAL',
            slNo: 0,
          });
        }
      }

      const earliestDate =
        existingBill && existingBill.billDate < input.billDate
          ? existingBill.billDate
          : input.billDate;
      await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [...affectedCodes]);
      await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, earliestDate);

      return { bill: savedBill, totals, linesCount: preparedLines.length };
    });

    metric('sparksoft.sales_bill.saved', 1, { outcome: 'success', mode: input.mode });
    metric('sparksoft.sales_bill.duration_ms', Math.round(performance.now() - startedAt));
    return result;
  } catch (err) {
    metric('sparksoft.sales_bill.saved', 1, { outcome: 'error', mode: input.mode });
    throw err;
  }
}

/**
 * Post a Raw Material Purchase (`Purchase` + `PurchaseItem` + `PurchaseBook` + `MaterialMaster.prqty` + `DayBook` `PUR`)
 * or a Finished Goods Purchase (`PurchaseEnt` + `PurchaseEntItem` + `ItemMaster.prqty` + `DayBook` `PFG`).
 */
export async function savePurchaseVoucher(
  ctx: ActiveErpContext,
  input: z.infer<typeof purchaseBillInputSchema>,
) {
  const startedAt = performance.now();
  const db = getDb();

  try {
    const result = await db.transaction(async (tx) => {
      const isFg = input.kind === 'fg';
      let vouNo = input.vouNo;

      if (!vouNo) {
        const table = isFg ? schema.purchaseEnt : schema.purchases;
        const [maxRow] = await tx
          .select({ maxVou: sql<number>`COALESCE(MAX(${table.vouNo}), 0)::bigint` })
          .from(table)
          .where(
            and(eq(table.companyId, ctx.companyId), eq(table.fiscalYearId, ctx.fiscalYearId)),
          );
        vouNo = Number(maxRow?.maxVou ?? 0) + 1;
      }

      const lineSum = input.items.reduce((s, i) => s + round2(i.qty * i.rate), 0);
      const totals = computeInvoiceTotals({
        grossTotal: lineSum,
        disr: input.disr,
        packing: 0,
        stPer: input.stPer,
        scPer: input.scPer,
        frgt: input.frgt,
        roundoff: input.roundoff === 'Y',
      });

      const [party] = await tx
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.masters.code, input.partyCode),
          ),
        )
        .limit(1);

      const partyName = input.partyName || party?.name || '';
      const partyAddr = input.partyAddr || party?.city || '';
      const partyTin = input.partyTin || party?.tinNo || '';

      if (isFg) {
        await tx.insert(schema.purchaseEnt).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          vouNo,
          vouDate: input.vouDate,
          billDate: input.billDate ?? input.vouDate,
          billNo: input.billNo ?? String(vouNo),
          partyCode: input.partyCode,
          partyName,
          partyAddr,
          partyTin,
          purchaseCode: input.purchaseCode,
          total: String(totals.total),
          disr: String(input.disr),
          disAmt: String(totals.disAmt),
          stPer: String(input.stPer),
          stAmt: String(totals.stAmt),
          scPer: String(input.scPer),
          scAmt: String(totals.scAmt),
          frgt: String(totals.frgt),
          rndo: String(totals.rndo),
          billAmt: String(totals.billAmt),
          mode: input.mode,
          lorryFreight: String(input.lorryFreight ?? 0),
          enteredBy: ctx.userEmail,
          uname: ctx.userEmail,
          godown: input.godown ?? '1',
        });

        for (let idx = 0; idx < input.items.length; idx++) {
          const l = input.items[idx];
          const amt = round2(l.qty * l.rate);
          const [im] = await tx
            .select()
            .from(schema.itemMasters)
            .where(
              and(
                eq(schema.itemMasters.companyId, ctx.companyId),
                eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
                eq(schema.itemMasters.itemCode, l.itemCode),
              ),
            )
            .limit(1);

          await tx.insert(schema.purchaseEntItems).values({
            companyId: ctx.companyId,
            fiscalYearId: ctx.fiscalYearId,
            recNo: idx + 1,
            vouNo,
            partNo: l.partNo || im?.partNo || '',
            itemName: l.itemName || im?.itemName || '',
            itemCode: l.itemCode,
            rate: String(l.rate),
            units: l.units,
            qty: String(l.qty),
            free: l.free ?? '',
            ret: l.ret ?? '',
            amount: String(amt),
            nettAmount: String(round2(amt + l.taxAmount)),
            taxAmount: String(l.taxAmount),
          });

          if (im) {
            const pcs = computePhysicalPieces(
              Math.trunc(l.qty),
              l.units.toUpperCase().startsWith('C') ? 'C' : 'P',
              im.unit,
            );
            await tx
              .update(schema.itemMasters)
              .set({ prqty: im.prqty + pcs })
              .where(eq(schema.itemMasters.id, im.id));
          }
        }
      } else {
        await tx.insert(schema.purchases).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          vouNo,
          vouDate: input.vouDate,
          billDate: input.billDate ?? input.vouDate,
          billNo: input.billNo ?? String(vouNo),
          partyCode: input.partyCode,
          partyName,
          partyAddr,
          partyTin,
          purchaseCode: input.purchaseCode,
          total: String(totals.total),
          disr: String(input.disr),
          disAmt: String(totals.disAmt),
          stPer: String(input.stPer),
          stAmt: String(totals.stAmt),
          scPer: String(input.scPer),
          scAmt: String(totals.scAmt),
          frgt: String(totals.frgt),
          rndo: String(totals.rndo),
          billAmt: String(totals.billAmt),
          mode: input.mode,
          lorryFreight: String(input.lorryFreight ?? 0),
          enteredBy: ctx.userEmail,
          uname: ctx.userEmail,
          godown: input.godown ?? '1',
        });

        for (let idx = 0; idx < input.items.length; idx++) {
          const l = input.items[idx];
          const amt = round2(l.qty * l.rate);
          const [mm] = await tx
            .select()
            .from(schema.materialMasters)
            .where(
              and(
                eq(schema.materialMasters.companyId, ctx.companyId),
                eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
                eq(schema.materialMasters.itemCode, l.itemCode),
              ),
            )
            .limit(1);

          await tx.insert(schema.purchaseItems).values({
            companyId: ctx.companyId,
            fiscalYearId: ctx.fiscalYearId,
            recNo: idx + 1,
            vouNo,
            partNo: l.partNo || '',
            itemName: l.itemName || mm?.itemName || '',
            itemCode: l.itemCode,
            rate: String(l.rate),
            units: l.units,
            qty: String(l.qty),
            free: l.free ?? '',
            ret: l.ret ?? '',
            amount: String(amt),
            nettAmount: String(round2(amt + l.taxAmount)),
            taxAmount: String(l.taxAmount),
          });

          if (mm) {
            await tx
              .update(schema.materialMasters)
              .set({ prqty: String(round4(toNum(mm.prqty) + l.qty)) })
              .where(eq(schema.materialMasters.id, mm.id));
          }
        }

        await tx.insert(schema.purchaseBook).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: vouNo,
          date1: input.vouDate,
          billNo: input.billNo || String(vouNo),
          billDate: input.billDate ?? input.vouDate,
          purchaseCode: input.purchaseCode,
          partyCode: input.partyCode,
          name: partyName,
          tinNo: partyTin,
          part: `As Per Pur.Bill No.${input.billNo || vouNo}`,
          part1: '',
          amount: String(totals.taxableAmount),
          freight: String(totals.frgt),
          dc: 'C',
          frCode: 0,
          taxPer: String(input.stPer),
          taxAmt: String(totals.stAmt),
          cess: String(totals.scAmt),
          billAmt: String(totals.billAmt),
          comCode: 0,
          billPrefix: '',
          formNo: '',
          disAmt: String(totals.disAmt),
          formDate: null,
          issueDate: null,
        });
      }

      // Post DayBook double entry (matches `data2022` `PFG` pattern)
      const narrationDate = input.vouDate.split('-').reverse().join('-');
      const billRef = `As Per Pur.Bill No.${input.billNo || vouNo} Dt.${narrationDate}`;
      let recNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
      const dbType = isFg ? 'PFG' : 'PUR';

      if (input.mode === 'H') {
        await tx.insert(schema.dayBook).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: recNo++,
          date1: input.vouDate,
          code: input.partyCode,
          part: billRef,
          part1: '',
          part2: '',
          part3: '',
          part4: '',
          part5: '',
          amount: String(totals.billAmt),
          dc: 'C',
          ledRecNo: '0',
          vouNo,
          type: dbType,
          slNo: 1,
        });
      }

      await tx.insert(schema.dayBook).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: recNo++,
        date1: input.vouDate,
        code: input.purchaseCode,
        part: partyName,
        part1: billRef,
        part2: '',
        part3: '',
        part4: '',
        part5: '',
        amount: String(totals.billAmt),
        dc: 'D',
        ledRecNo: '0',
        vouNo,
        type: dbType,
        slNo: 1,
      });

      await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
        input.partyCode,
        input.purchaseCode,
      ]);
      await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, input.vouDate);

      return { vouNo, kind: input.kind, totals };
    });

    metric('sparksoft.purchase.saved', 1, { outcome: 'success', kind: input.kind });
    metric('sparksoft.purchase.duration_ms', Math.round(performance.now() - startedAt));
    return result;
  } catch (err) {
    metric('sparksoft.purchase.saved', 1, { outcome: 'error', kind: input.kind });
    throw err;
  }
}

/**
 * Post Receipt (`Receipt` + `DayBook` `REC` + FIFO/Manual BillBreakup allocation + `day_tot`).
 */
export async function saveReceiptVoucher(
  ctx: ActiveErpContext,
  input: z.infer<typeof receiptInputSchema>,
) {
  const startedAt = performance.now();
  const db = getDb();

  try {
    const result = await db.transaction(async (tx) => {
      let recNo = input.recNo;
      if (!recNo) {
        const [maxRow] = await tx
          .select({ maxNo: sql<number>`COALESCE(MAX(${schema.receipts.recNo}), 0)::bigint` })
          .from(schema.receipts)
          .where(
            and(
              eq(schema.receipts.companyId, ctx.companyId),
              eq(schema.receipts.fiscalYearId, ctx.fiscalYearId),
            ),
          );
        recNo = Number(maxRow?.maxNo ?? 0) + 1;
      }

      const [saved] = await tx
        .insert(schema.receipts)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recMode: input.recMode,
          recNo,
          recDate: input.recDate,
          partyCode: input.partyCode,
          debitCode: input.debitCode,
          part: input.part || `As Per Receipt No.${recNo}`,
          part1: input.part1 ?? '',
          amount: String(round2(input.amount)),
          interest: String(round2(input.interest ?? 0)),
          cancel: input.cancel ?? 'N',
        })
        .returning();

      if (input.cancel !== 'Y') {
        let dbRecNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
        // Party Credit (`REC:C` as observed in data2022)
        await tx.insert(schema.dayBook).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: dbRecNo++,
          date1: input.recDate,
          code: input.partyCode,
          part: input.part || `As Per Receipt No.${recNo}`,
          part1: input.part1 ?? '',
          part2: '',
          part3: '',
          part4: '',
          part5: '',
          amount: String(round2(input.amount)),
          dc: 'C',
          ledRecNo: '0',
          vouNo: recNo,
          type: 'REC',
          slNo: recNo,
        });

        // Bank Debit only if non-Cash account (`debitCode > 1`), since Cash runs via daytot
        if (input.debitCode > 1) {
          await tx.insert(schema.dayBook).values({
            companyId: ctx.companyId,
            fiscalYearId: ctx.fiscalYearId,
            recNo: dbRecNo++,
            date1: input.recDate,
            code: input.debitCode,
            part: input.part || `Receipt No.${recNo}`,
            part1: input.part1 ?? '',
            part2: '',
            part3: '',
            part4: '',
            part5: '',
            amount: String(round2(input.amount)),
            dc: 'D',
            ledRecNo: '0',
            vouNo: recNo,
            type: 'REC',
            slNo: recNo,
          });
        }

        // Apply BillBreakup allocations (explicit or automatic FIFO)
        if (input.billAllocations && input.billAllocations.length > 0) {
          for (const alloc of input.billAllocations) {
            const tbl =
              alloc.source === 'opening'
                ? schema.billBreakupSalesOpening
                : schema.billBreakupSales;
            const [row] = await tx
              .select()
              .from(tbl)
              .where(
                and(
                  eq(tbl.id, alloc.id),
                  eq(tbl.companyId, ctx.companyId),
                  eq(tbl.fiscalYearId, ctx.fiscalYearId),
                ),
              )
              .limit(1);
            if (row) {
              await tx
                .update(tbl)
                .set({
                  recAmt: String(round2(toNum(row.recAmt) + alloc.allocatedAmt)),
                  recDate: input.recDate,
                })
                .where(eq(tbl.id, row.id));
            }
          }
        } else {
          const openingBills = await tx
            .select()
            .from(schema.billBreakupSalesOpening)
            .where(
              and(
                eq(schema.billBreakupSalesOpening.companyId, ctx.companyId),
                eq(schema.billBreakupSalesOpening.fiscalYearId, ctx.fiscalYearId),
                eq(schema.billBreakupSalesOpening.partyCode, input.partyCode),
              ),
            );
          const salesBillsBreakup = await tx
            .select()
            .from(schema.billBreakupSales)
            .where(
              and(
                eq(schema.billBreakupSales.companyId, ctx.companyId),
                eq(schema.billBreakupSales.fiscalYearId, ctx.fiscalYearId),
                eq(schema.billBreakupSales.partyCode, input.partyCode),
              ),
            );

          const slots = [
            ...openingBills.map((b) => ({
              source: 'opening' as const,
              id: b.id,
              billNo: b.billNo,
              billDate: b.billDate ?? '1900-01-01',
              billAmt: toNum(b.billAmt),
              recAmt: toNum(b.recAmt),
            })),
            ...salesBillsBreakup.map((b) => ({
              source: 'sales' as const,
              id: b.id,
              billNo: b.billNo,
              billDate: b.billDate ?? '1900-01-01',
              billAmt: toNum(b.billAmt),
              recAmt: toNum(b.recAmt),
            })),
          ];

          const fifo = allocateFifoReceipts(slots, input.amount);
          for (const alloc of fifo.allocations) {
            const tbl =
              alloc.source === 'opening'
                ? schema.billBreakupSalesOpening
                : schema.billBreakupSales;
            await tx
              .update(tbl)
              .set({ recAmt: String(alloc.newRecAmt), recDate: input.recDate })
              .where(eq(tbl.id, alloc.id));
          }
        }

        await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
          input.partyCode,
          input.debitCode,
        ]);
        await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, input.recDate);
      }

      return saved;
    });

    metric('sparksoft.receipt.saved', 1, { outcome: 'success', mode: input.recMode });
    metric('sparksoft.receipt.duration_ms', Math.round(performance.now() - startedAt));
    return result;
  } catch (err) {
    metric('sparksoft.receipt.saved', 1, { outcome: 'error', mode: input.recMode });
    throw err;
  }
}

/**
 * Post Payment (`Payment` + `DayBook` `PAY` + `day_tot`).
 */
export async function savePaymentVoucher(
  ctx: ActiveErpContext,
  input: z.infer<typeof paymentInputSchema>,
) {
  const startedAt = performance.now();
  const db = getDb();

  try {
    const result = await db.transaction(async (tx) => {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.payments)
        .where(
          and(
            eq(schema.payments.companyId, ctx.companyId),
            eq(schema.payments.fiscalYearId, ctx.fiscalYearId),
          ),
        );
      const payNo = input.payNo && input.payNo.length > 0 ? input.payNo : String(Number(count) + 1);

      const [saved] = await tx
        .insert(schema.payments)
        .values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          payNo,
          payDate: input.payDate,
          payMode: input.payMode,
          partyCode: input.partyCode,
          bankCode: input.bankCode,
          part: input.part ?? '',
          part1: input.part1 ?? '',
          amount: String(round2(input.amount)),
        })
        .returning();

      let dbRecNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
      await tx.insert(schema.dayBook).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: dbRecNo++,
        date1: input.payDate,
        code: input.partyCode,
        part: input.part || `Payment No.${payNo}`,
        part1: input.part1 ?? '',
        part2: '',
        part3: '',
        part4: '',
        part5: '',
        amount: String(round2(input.amount)),
        dc: 'D',
        ledRecNo: '0',
        vouNo: Number(payNo) || 0,
        type: 'PAY',
        slNo: 1,
      });

      if (input.bankCode > 1) {
        await tx.insert(schema.dayBook).values({
          companyId: ctx.companyId,
          fiscalYearId: ctx.fiscalYearId,
          recNo: dbRecNo++,
          date1: input.payDate,
          code: input.bankCode,
          part: input.part || `Payment No.${payNo}`,
          part1: input.part1 ?? '',
          part2: '',
          part3: '',
          part4: '',
          part5: '',
          amount: String(round2(input.amount)),
          dc: 'C',
          ledRecNo: '0',
          vouNo: Number(payNo) || 0,
          type: 'PAY',
          slNo: 1,
        });
      }

      await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
        input.partyCode,
        input.bankCode,
      ]);
      await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, input.payDate);
      return saved;
    });

    metric('sparksoft.payment.saved', 1, { outcome: 'success', mode: input.payMode });
    metric('sparksoft.payment.duration_ms', Math.round(performance.now() - startedAt));
    return result;
  } catch (err) {
    metric('sparksoft.payment.saved', 1, { outcome: 'error', mode: input.payMode });
    throw err;
  }
}

/**
 * Post Finished Goods Packing (`Packing` -> increments `ItemMaster.stqty`/`piece` + balances Case/Pcs).
 */
export async function savePackingEntry(
  ctx: ActiveErpContext,
  input: z.infer<typeof packingInputSchema>,
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    let packNo = input.packNo;
    if (!packNo) {
      const [maxRow] = await tx
        .select({ maxNo: sql<number>`COALESCE(MAX(${schema.packings.packNo}), 0)::bigint` })
        .from(schema.packings)
        .where(
          and(
            eq(schema.packings.companyId, ctx.companyId),
            eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
          ),
        );
      packNo = Number(maxRow?.maxNo ?? 0) + 1;
    }

    const [{ maxRec }] = await tx
      .select({ maxRec: sql<number>`COALESCE(MAX(${schema.packings.recNo}), 0)::bigint` })
      .from(schema.packings)
      .where(
        and(
          eq(schema.packings.companyId, ctx.companyId),
          eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
        ),
      );
    let nextRec = Number(maxRec ?? 0) + 1;

    for (const line of input.lines) {
      const [im] = await tx
        .select()
        .from(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.itemMasters.itemCode, line.itemCode),
          ),
        )
        .limit(1);

      await tx.insert(schema.packings).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: nextRec++,
        packNo,
        packDate: input.packDate,
        itemCode: line.itemCode,
        cases: line.cases,
        pcs: line.pcs,
        partNo: line.partNo || im?.partNo || '',
      });

      if (im) {
        const addedPcs = line.cases * (im.unit > 0 ? im.unit : 1) + line.pcs;
        const currentTotalPcs = im.stqty * (im.unit > 0 ? im.unit : 1) + im.piece;
        const split = splitPiecesToCasePcs(currentTotalPcs + addedPcs, im.unit);
        await tx
          .update(schema.itemMasters)
          .set({
            stqty: split.cases,
            piece: split.pcs,
            prqty: im.prqty + addedPcs,
          })
          .where(eq(schema.itemMasters.id, im.id));
      }
    }

    metric('sparksoft.packing.saved', 1, { outcome: 'success' });
    return { packNo, linesCount: input.lines.length };
  });
}

/**
 * Post Raw Material Consumption (`Consumption` -> increments `MaterialMaster.slqty`).
 */
export async function saveConsumptionEntry(
  ctx: ActiveErpContext,
  input: z.infer<typeof consumptionInputSchema>,
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    let conNo = input.conNo;
    if (!conNo) {
      const [maxRow] = await tx
        .select({ maxNo: sql<number>`COALESCE(MAX(${schema.consumptions.conNo}), 0)::bigint` })
        .from(schema.consumptions)
        .where(
          and(
            eq(schema.consumptions.companyId, ctx.companyId),
            eq(schema.consumptions.fiscalYearId, ctx.fiscalYearId),
          ),
        );
      conNo = Number(maxRow?.maxNo ?? 0) + 1;
    }

    const [{ maxRec }] = await tx
      .select({ maxRec: sql<number>`COALESCE(MAX(${schema.consumptions.recNo}), 0)::bigint` })
      .from(schema.consumptions)
      .where(
        and(
          eq(schema.consumptions.companyId, ctx.companyId),
          eq(schema.consumptions.fiscalYearId, ctx.fiscalYearId),
        ),
      );
    let nextRec = Number(maxRec ?? 0) + 1;

    for (const line of input.lines) {
      await tx.insert(schema.consumptions).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: nextRec++,
        conNo,
        conDate: input.conDate,
        itemCode: line.itemCode,
        qty: String(round4(line.qty)),
        rate: String(round4(line.rate)),
      });

      const [mm] = await tx
        .select()
        .from(schema.materialMasters)
        .where(
          and(
            eq(schema.materialMasters.companyId, ctx.companyId),
            eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.materialMasters.itemCode, line.itemCode),
          ),
        )
        .limit(1);
      if (mm) {
        await tx
          .update(schema.materialMasters)
          .set({ slqty: String(round4(toNum(mm.slqty) + line.qty)) })
          .where(eq(schema.materialMasters.id, mm.id));
      }
    }

    metric('sparksoft.consumption.saved', 1, { outcome: 'success' });
    return { conNo, linesCount: input.lines.length };
  });
}

/**
 * Post balanced Credit Note, Debit Note, or Journal DayBook (`pl_day` + `day_book`).
 */
export async function saveCreditDebitNote(
  ctx: ActiveErpContext,
  input: z.infer<typeof noteInputSchema>,
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const isCredit = input.noteType === 'credit';
    const tbl = isCredit ? schema.creditNotes : schema.debitNotes;
    const colNo = isCredit ? schema.creditNotes.cnNo : schema.debitNotes.dnNo;

    let noteNo = input.noteNo;
    if (!noteNo) {
      const [maxRow] = await tx
        .select({ maxNo: sql<number>`COALESCE(MAX(${colNo}), 0)::bigint` })
        .from(tbl)
        .where(
          and(eq(tbl.companyId, ctx.companyId), eq(tbl.fiscalYearId, ctx.fiscalYearId)),
        );
      noteNo = Number(maxRow?.maxNo ?? 0) + 1;
    }

    if (isCredit) {
      await tx.insert(schema.creditNotes).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        cnNo: noteNo,
        cnDate: input.noteDate,
        partyCode: input.partyCode,
        debitCode: input.contraCode,
        part: input.part ?? '',
        amount: String(round2(input.amount)),
      });
    } else {
      await tx.insert(schema.debitNotes).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        dnNo: noteNo,
        dnDate: input.noteDate,
        partyCode: input.partyCode,
        creditCode: input.contraCode,
        part: input.part ?? '',
        amount: String(round2(input.amount)),
      });
    }

    let dbRecNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
    await tx.insert(schema.dayBook).values({
      companyId: ctx.companyId,
      fiscalYearId: ctx.fiscalYearId,
      recNo: dbRecNo++,
      date1: input.noteDate,
      code: input.partyCode,
      part: input.part || `${isCredit ? 'Credit' : 'Debit'} Note No.${noteNo}`,
      part1: '',
      part2: '',
      part3: '',
      part4: '',
      part5: '',
      amount: String(round2(input.amount)),
      dc: isCredit ? 'C' : 'D',
      ledRecNo: '0',
      vouNo: noteNo,
      type: 'PL',
      slNo: 1,
    });

    await tx.insert(schema.dayBook).values({
      companyId: ctx.companyId,
      fiscalYearId: ctx.fiscalYearId,
      recNo: dbRecNo++,
      date1: input.noteDate,
      code: input.contraCode,
      part: input.part || `${isCredit ? 'Credit' : 'Debit'} Note No.${noteNo}`,
      part1: '',
      part2: '',
      part3: '',
      part4: '',
      part5: '',
      amount: String(round2(input.amount)),
      dc: isCredit ? 'D' : 'C',
      ledRecNo: '0',
      vouNo: noteNo,
      type: 'PL',
      slNo: 1,
    });

    await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
      input.partyCode,
      input.contraCode,
    ]);
    await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, input.noteDate);

    metric('sparksoft.note.saved', 1, { outcome: 'success', type: input.noteType });
    return { noteNo, noteType: input.noteType };
  });
}

/**
 * Post balanced general Journal / `DayBook` (`PL`) voucher lines (`Sum(Dr) == Sum(Cr)`).
 */
export async function saveJournalVoucher(
  ctx: ActiveErpContext,
  input: z.infer<typeof dayBookEntrySchema>,
) {
  const drSum = round2(
    input.lines.filter((l) => l.dc === 'D').reduce((s, l) => s + l.amount, 0),
  );
  const crSum = round2(
    input.lines.filter((l) => l.dc === 'C').reduce((s, l) => s + l.amount, 0),
  );
  if (Math.abs(drSum - crSum) > 0.01) {
    throw new Error(`Journal voucher out of balance: Debit ${drSum} != Credit ${crSum}`);
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const recNo = await nextDayBookRecNo(tx, ctx.companyId, ctx.fiscalYearId);
    const vouNo = input.vouNo ?? recNo;
    const codes: number[] = [];

    for (let i = 0; i < input.lines.length; i++) {
      const l = input.lines[i];
      codes.push(l.code);
      await tx.insert(schema.dayBook).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: recNo + i,
        date1: input.date1,
        code: l.code,
        part: l.part ?? '',
        part1: l.part1 ?? '',
        part2: '',
        part3: '',
        part4: '',
        part5: '',
        amount: String(round2(l.amount)),
        dc: l.dc,
        ledRecNo: '0',
        vouNo,
        type: input.type || 'PL',
        slNo: i + 1,
      });

      await tx.insert(schema.plDay).values({
        companyId: ctx.companyId,
        fiscalYearId: ctx.fiscalYearId,
        recNo: recNo + i,
        date1: input.date1,
        code: l.code,
        part: l.part ?? '',
        part1: l.part1 ?? '',
        part2: '',
        part3: '',
        part4: '',
        part5: '',
        amount: String(round2(l.amount)),
        dc: l.dc,
        ledRecNo: '0',
        vouNo,
        type: input.type || 'PL',
        slNo: i + 1,
      });
    }

    await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, codes);
    await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, input.date1);
    metric('sparksoft.journal.saved', 1, { outcome: 'success' });
    return { vouNo, amount: drSum };
  });
}

/**
 * Legacy `FrmFGDel` utility: safely purge/reverse a Finished Goods Packing or Purchase Ent entry.
 */
export async function deleteFgRecord(
  ctx: ActiveErpContext,
  kind: 'packing' | 'fg_purchase',
  targetNo: number,
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    if (kind === 'packing') {
      const rows = await tx
        .select()
        .from(schema.packings)
        .where(
          and(
            eq(schema.packings.companyId, ctx.companyId),
            eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
            eq(schema.packings.packNo, targetNo),
          ),
        );
      for (const r of rows) {
        const [im] = await tx
          .select()
          .from(schema.itemMasters)
          .where(
            and(
              eq(schema.itemMasters.companyId, ctx.companyId),
              eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
              eq(schema.itemMasters.itemCode, r.itemCode),
            ),
          )
          .limit(1);
        if (im) {
          const pcs = r.cases * (im.unit > 0 ? im.unit : 1) + r.pcs;
          const currentPcs = im.stqty * (im.unit > 0 ? im.unit : 1) + im.piece;
          const split = splitPiecesToCasePcs(Math.max(0, currentPcs - pcs), im.unit);
          await tx
            .update(schema.itemMasters)
            .set({ stqty: split.cases, piece: split.pcs, prqty: Math.max(0, im.prqty - pcs) })
            .where(eq(schema.itemMasters.id, im.id));
        }
      }
      await tx
        .delete(schema.packings)
        .where(
          and(
            eq(schema.packings.companyId, ctx.companyId),
            eq(schema.packings.fiscalYearId, ctx.fiscalYearId),
            eq(schema.packings.packNo, targetNo),
          ),
        );
      return { deleted: rows.length };
    }

    const [pe] = await tx
      .select()
      .from(schema.purchaseEnt)
      .where(
        and(
          eq(schema.purchaseEnt.companyId, ctx.companyId),
          eq(schema.purchaseEnt.fiscalYearId, ctx.fiscalYearId),
          eq(schema.purchaseEnt.vouNo, targetNo),
        ),
      )
      .limit(1);
    if (!pe) return { deleted: 0 };

    const items = await tx
      .select()
      .from(schema.purchaseEntItems)
      .where(
        and(
          eq(schema.purchaseEntItems.companyId, ctx.companyId),
          eq(schema.purchaseEntItems.fiscalYearId, ctx.fiscalYearId),
          eq(schema.purchaseEntItems.vouNo, targetNo),
        ),
      );
    for (const item of items) {
      const [im] = await tx
        .select()
        .from(schema.itemMasters)
        .where(
          and(
            eq(schema.itemMasters.companyId, ctx.companyId),
            eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            eq(schema.itemMasters.itemCode, item.itemCode),
          ),
        )
        .limit(1);
      if (im) {
        const pcs = computePhysicalPieces(
          Math.trunc(toNum(item.qty)),
          item.units?.toUpperCase().startsWith('C') ? 'C' : 'P',
          im.unit,
        );
        await tx
          .update(schema.itemMasters)
          .set({ prqty: Math.max(0, im.prqty - pcs) })
          .where(eq(schema.itemMasters.id, im.id));
      }
    }

    await tx
      .delete(schema.purchaseEntItems)
      .where(
        and(
          eq(schema.purchaseEntItems.companyId, ctx.companyId),
          eq(schema.purchaseEntItems.fiscalYearId, ctx.fiscalYearId),
          eq(schema.purchaseEntItems.vouNo, targetNo),
        ),
      );
    await tx.delete(schema.purchaseEnt).where(eq(schema.purchaseEnt.id, pe.id));
    await tx
      .delete(schema.dayBook)
      .where(
        and(
          eq(schema.dayBook.companyId, ctx.companyId),
          eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
          eq(schema.dayBook.type, 'PFG'),
          eq(schema.dayBook.vouNo, targetNo),
        ),
      );
    await syncMasterLedgerBalances(tx, ctx.companyId, ctx.fiscalYearId, [
      pe.partyCode,
      pe.purchaseCode,
    ]);
    await recalcDayTotFromDate(tx, ctx.companyId, ctx.fiscalYearId, pe.vouDate);

    return { deleted: 1 };
  });
}
