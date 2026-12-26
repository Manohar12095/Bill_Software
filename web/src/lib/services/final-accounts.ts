import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import type { ActiveErpContext } from '@/lib/auth/session-context';
import { round2, toNum } from '@/lib/format';

export interface AccountBalanceRow {
  code: number;
  name: string;
  groupCode: number;
  groupName: string;
  groupType: 'B' | 'P';
  subGroupCode: number;
  subGroupName: string;
  subGroupOrder: number;
  openingSigned: number;
  debit: number;
  credit: number;
  closingSigned: number;
}

/**
 * Computes complete Trial Balance & Group hierarchy directly from Opening Balances + DayBook (`day_tot` Cash A/C).
 * Follows SparkSoft convention: Debit > 0 (+), Credit < 0 (-).
 */
export async function computeFinalAccounts(
  ctx: ActiveErpContext,
  options?: { fromDate?: string; toDate?: string; closingStockOverride?: number },
) {
  const db = getDb();
  const fromDate = options?.fromDate ?? ctx.fiscalFromDate;
  const toDate = options?.toDate ?? ctx.fiscalToDate;

  const [groupsRows, subGroupsRows, mastersRows, dayBookAggs, clStkRows, latestDayTot] =
    await Promise.all([
      db
        .select()
        .from(schema.masterGroups)
        .where(
          and(
            eq(schema.masterGroups.companyId, ctx.companyId),
            eq(schema.masterGroups.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.masterGroups.groupCode)),
      db
        .select()
        .from(schema.subGroups)
        .where(
          and(
            eq(schema.subGroups.companyId, ctx.companyId),
            eq(schema.subGroups.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.subGroups.subGroupOrder), asc(schema.subGroups.subGroupCode)),
      db
        .select()
        .from(schema.masters)
        .where(
          and(
            eq(schema.masters.companyId, ctx.companyId),
            eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
          ),
        )
        .orderBy(asc(schema.masters.name)),
      db
        .select({
          code: schema.dayBook.code,
          dr: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'D' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
          cr: sql<string>`COALESCE(SUM(CASE WHEN ${schema.dayBook.dc} = 'C' THEN ${schema.dayBook.amount} ELSE 0 END), 0)`,
        })
        .from(schema.dayBook)
        .where(
          and(
            eq(schema.dayBook.companyId, ctx.companyId),
            eq(schema.dayBook.fiscalYearId, ctx.fiscalYearId),
            gte(schema.dayBook.date1, fromDate),
            lte(schema.dayBook.date1, toDate),
          ),
        )
        .groupBy(schema.dayBook.code),
      db
        .select()
        .from(schema.clStk)
        .where(
          and(
            eq(schema.clStk.companyId, ctx.companyId),
            eq(schema.clStk.fiscalYearId, ctx.fiscalYearId),
          ),
        ),
      db
        .select()
        .from(schema.dayTot)
        .where(
          and(
            eq(schema.dayTot.companyId, ctx.companyId),
            eq(schema.dayTot.fiscalYearId, ctx.fiscalYearId),
            lte(schema.dayTot.tdate, toDate),
          ),
        )
        .orderBy(sql`${schema.dayTot.tdate} DESC`)
        .limit(1),
    ]);

  const groupMap = new Map(groupsRows.map((g) => [g.groupCode, g]));
  const subMap = new Map(subGroupsRows.map((s) => [s.subGroupCode, s]));
  const aggMap = new Map(
    dayBookAggs.map((a) => [a.code, { dr: round2(toNum(a.dr)), cr: round2(toNum(a.cr)) }]),
  );

  const isFullFiscalYear = fromDate <= ctx.fiscalFromDate && toDate >= ctx.fiscalToDate;

  const accounts: AccountBalanceRow[] = mastersRows.map((m) => {
    const grp = m.groupCode ? groupMap.get(m.groupCode) : undefined;
    const sub = m.subGroupCode ? subMap.get(m.subGroupCode) : undefined;
    const agg = aggMap.get(m.code) ?? { dr: 0, cr: 0 };

    // Full FY uses SparkSoft's persisted Trial Balance summary (`Master.tb_amount`),
    // while custom date sub-ranges aggregate `DayBook` + `day_tot` closing cash.
    let closingSigned: number;
    if (isFullFiscalYear) {
      closingSigned = round2(toNum(m.tbAmount));
    } else if (m.code === 1 && latestDayTot[0]) {
      closingSigned = round2(toNum(latestDayTot[0].clCash));
    } else if (agg.dr > 0 || agg.cr > 0) {
      const op = (m.opBalDc === 'C' ? -1 : 1) * toNum(m.opBal);
      closingSigned = round2(op + agg.dr - agg.cr);
    } else {
      closingSigned = round2((m.opBalDc === 'C' ? -1 : 1) * toNum(m.opBal));
    }

    const opSigned = round2((m.opBalDc === 'C' ? -1 : 1) * toNum(m.opBal));

    return {
      code: m.code,
      name: m.name,
      groupCode: m.groupCode ?? 0,
      groupName: grp?.groupName ?? 'Others',
      groupType: grp?.groupType === 'P' ? 'P' : 'B',
      subGroupCode: m.subGroupCode ?? 0,
      subGroupName: sub?.subGroupName ?? 'General',
      subGroupOrder: sub?.subGroupOrder ?? 0,
      openingSigned: opSigned,
      debit: closingSigned > 0 ? closingSigned : 0,
      credit: closingSigned < 0 ? Math.abs(closingSigned) : 0,
      closingSigned,
    };
  });

  const tbDebitTotal = round2(accounts.reduce((s, a) => s + a.debit, 0));
  const tbCreditTotal = round2(accounts.reduce((s, a) => s + a.credit, 0));

  const storedClosingStock = round2(clStkRows.reduce((s, c) => s + toNum(c.amount), 0));
  const closingStock = round2(options?.closingStockOverride ?? storedClosingStock);

  // Trading Account (SubGroupOrder 1..5):
  // Dr: Order 1 (Opening Stock), Order 2 (Purchases), Order 3 (Production Expenses)
  // Cr: Order 4 (Sales), Order 5 / Closing Stock
  const tradingDrAccounts = accounts.filter(
    (a) => [1, 2, 3].includes(a.subGroupOrder) && a.closingSigned !== 0,
  );
  const tradingCrAccounts = accounts.filter(
    (a) => [4, 5].includes(a.subGroupOrder) && a.closingSigned !== 0,
  );

  const tradingDrTotal = round2(
    tradingDrAccounts.reduce((s, a) => s + a.closingSigned, 0),
  );
  // Sales are Credit (-), so negate to get positive credit figure
  const tradingCrTotal = round2(
    tradingCrAccounts.reduce((s, a) => s + -a.closingSigned, 0) + closingStock,
  );
  const grossProfit = round2(tradingCrTotal - tradingDrTotal);

  // Profit & Loss Account (SubGroupOrder 6 = Income, SubGroupOrder 7 = Indirect Expenses)
  const plIncomeAccounts = accounts.filter(
    (a) => a.subGroupOrder === 6 && a.closingSigned !== 0,
  );
  const plExpenseAccounts = accounts.filter(
    (a) => a.subGroupOrder === 7 && a.closingSigned !== 0,
  );

  const plCreditTotal = round2(
    Math.max(0, grossProfit) +
      plIncomeAccounts.reduce((s, a) => s + -a.closingSigned, 0),
  );
  const plDebitTotal = round2(
    Math.max(0, -grossProfit) +
      plExpenseAccounts.reduce((s, a) => s + a.closingSigned, 0),
  );
  const netProfit = round2(plCreditTotal - plDebitTotal);

  // Balance Sheet (`groupType === 'B'`):
  // Liabilities side = credits (`closingSigned < 0`) + Net Profit (>0 added to Capital / Reserves)
  // Assets side = debits (`closingSigned > 0`) + Closing Stock (if not already booked in SubGroup 9)
  const bsAccounts = accounts.filter((a) => a.groupType === 'B' && a.closingSigned !== 0);
  const liabilitiesMap = new Map<string, { groupName: string; amount: number; items: AccountBalanceRow[] }>();
  const assetsMap = new Map<string, { groupName: string; amount: number; items: AccountBalanceRow[] }>();

  for (const a of bsAccounts) {
    if (a.closingSigned < 0) {
      const entry = liabilitiesMap.get(a.groupName) ?? { groupName: a.groupName, amount: 0, items: [] };
      entry.amount = round2(entry.amount + Math.abs(a.closingSigned));
      entry.items.push(a);
      liabilitiesMap.set(a.groupName, entry);
    } else {
      const entry = assetsMap.get(a.groupName) ?? { groupName: a.groupName, amount: 0, items: [] };
      entry.amount = round2(entry.amount + a.closingSigned);
      entry.items.push(a);
      assetsMap.set(a.groupName, entry);
    }
  }

  const totalLiabilities = round2(
    [...liabilitiesMap.values()].reduce((s, g) => s + g.amount, 0) + Math.max(0, netProfit),
  );
  const totalAssets = round2(
    [...assetsMap.values()].reduce((s, g) => s + g.amount, 0) +
      closingStock +
      Math.max(0, -netProfit),
  );

  return {
    fromDate,
    toDate,
    accounts,
    trialBalance: {
      debitTotal: tbDebitTotal,
      creditTotal: tbCreditTotal,
      difference: round2(tbDebitTotal - tbCreditTotal),
    },
    trading: {
      debitItems: tradingDrAccounts,
      creditItems: tradingCrAccounts,
      closingStock,
      debitTotal: tradingDrTotal,
      creditTotal: tradingCrTotal,
      grossProfit,
    },
    profitAndLoss: {
      incomeItems: plIncomeAccounts,
      expenseItems: plExpenseAccounts,
      grossProfit,
      creditTotal: plCreditTotal,
      debitTotal: plDebitTotal,
      netProfit,
    },
    balanceSheet: {
      liabilities: [...liabilitiesMap.values()],
      assets: [...assetsMap.values()],
      closingStock,
      netProfit,
      totalLiabilities,
      totalAssets,
      difference: round2(totalAssets - totalLiabilities),
    },
  };
}

/**
 * Legacy `FrmUpd` Fiscal Year Rollover:
 * Creates/targets next fiscal year, copies master configuration, carries Balance Sheet
 * closing balances -> next year Opening Balances, carries closing FG & Raw Material stock
 * -> next year `opqty`/`opqty1`, and carries pending sales bills -> `bill_breakup_sales_opening`.
 */
export async function rolloverFiscalYear(
  ctx: ActiveErpContext,
  params: { newLabel: string; newFromDate: string; newToDate: string },
) {
  const db = getDb();
  const finalAcc = await computeFinalAccounts(ctx);

  return db.transaction(async (tx) => {
    const [newFy] = await tx
      .insert(schema.fiscalYears)
      .values({
        companyId: ctx.companyId,
        label: params.newLabel,
        sourceTag: `rollover_${params.newLabel}`,
        fromDate: params.newFromDate,
        toDate: params.newToDate,
        isActive: false,
        isClosed: false,
      })
      .onConflictDoUpdate({
        target: [schema.fiscalYears.companyId, schema.fiscalYears.label],
        set: {
          fromDate: params.newFromDate,
          toDate: params.newToDate,
        },
      })
      .returning();

    const scopeNew = { companyId: ctx.companyId, fiscalYearId: newFy.id };

    // Copy master groups, sub groups, areas, categories, commodity codes, narrations, taxes, sales books
    const [mg, sg, ar, cats, com, narr, st, pt, sb, os, ms, im, mm, openB, salesB] =
      await Promise.all([
        tx
          .select()
          .from(schema.masterGroups)
          .where(
            and(
              eq(schema.masterGroups.companyId, ctx.companyId),
              eq(schema.masterGroups.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.subGroups)
          .where(
            and(
              eq(schema.subGroups.companyId, ctx.companyId),
              eq(schema.subGroups.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.areaMasters)
          .where(
            and(
              eq(schema.areaMasters.companyId, ctx.companyId),
              eq(schema.areaMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.categories)
          .where(
            and(
              eq(schema.categories.companyId, ctx.companyId),
              eq(schema.categories.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.commodityCodes)
          .where(
            and(
              eq(schema.commodityCodes.companyId, ctx.companyId),
              eq(schema.commodityCodes.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.narrations)
          .where(
            and(
              eq(schema.narrations.companyId, ctx.companyId),
              eq(schema.narrations.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.salesTaxes)
          .where(
            and(
              eq(schema.salesTaxes.companyId, ctx.companyId),
              eq(schema.salesTaxes.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.purchaseTaxes)
          .where(
            and(
              eq(schema.purchaseTaxes.companyId, ctx.companyId),
              eq(schema.purchaseTaxes.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.salesBooks)
          .where(
            and(
              eq(schema.salesBooks.companyId, ctx.companyId),
              eq(schema.salesBooks.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.otherSlabs)
          .where(
            and(
              eq(schema.otherSlabs.companyId, ctx.companyId),
              eq(schema.otherSlabs.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.masters)
          .where(
            and(
              eq(schema.masters.companyId, ctx.companyId),
              eq(schema.masters.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.itemMasters)
          .where(
            and(
              eq(schema.itemMasters.companyId, ctx.companyId),
              eq(schema.itemMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.materialMasters)
          .where(
            and(
              eq(schema.materialMasters.companyId, ctx.companyId),
              eq(schema.materialMasters.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.billBreakupSalesOpening)
          .where(
            and(
              eq(schema.billBreakupSalesOpening.companyId, ctx.companyId),
              eq(schema.billBreakupSalesOpening.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
        tx
          .select()
          .from(schema.billBreakupSales)
          .where(
            and(
              eq(schema.billBreakupSales.companyId, ctx.companyId),
              eq(schema.billBreakupSales.fiscalYearId, ctx.fiscalYearId),
            ),
          ),
      ]);

    const clearTarget = [
      schema.billBreakupSalesOpening,
      schema.materialMasters,
      schema.itemMasters,
      schema.masters,
      schema.otherSlabs,
      schema.salesBooks,
      schema.purchaseTaxes,
      schema.salesTaxes,
      schema.narrations,
      schema.commodityCodes,
      schema.categories,
      schema.areaMasters,
      schema.subGroups,
      schema.masterGroups,
    ];
    for (const tbl of clearTarget) {
      await tx
        .delete(tbl)
        .where(and(eq(tbl.companyId, ctx.companyId), eq(tbl.fiscalYearId, newFy.id)));
    }

    const reScope = <T extends { id?: unknown; companyId?: unknown; fiscalYearId?: unknown }>(rows: T[]) =>
      rows.map((row) => {
        const clone: Record<string, unknown> = { ...row };
        delete clone.id;
        return { ...clone, ...scopeNew } as Omit<T, 'id' | 'companyId' | 'fiscalYearId'> & typeof scopeNew;
      });

    if (mg.length) await tx.insert(schema.masterGroups).values(reScope(mg));
    if (sg.length) await tx.insert(schema.subGroups).values(reScope(sg));
    if (ar.length) await tx.insert(schema.areaMasters).values(reScope(ar));
    if (cats.length) await tx.insert(schema.categories).values(reScope(cats));
    if (com.length) await tx.insert(schema.commodityCodes).values(reScope(com));
    if (narr.length) await tx.insert(schema.narrations).values(reScope(narr));
    if (st.length) await tx.insert(schema.salesTaxes).values(reScope(st));
    if (pt.length) await tx.insert(schema.purchaseTaxes).values(reScope(pt));
    if (sb.length) await tx.insert(schema.salesBooks).values(reScope(sb));
    if (os.length) await tx.insert(schema.otherSlabs).values(reScope(os));

    const balMap = new Map(finalAcc.accounts.map((a) => [a.code, a]));
    if (ms.length) {
      await tx.insert(schema.masters).values(
        reScope(ms).map((rest) => {
          const calc = balMap.get(rest.code);
          const carryBal = calc && calc.groupType === 'B' ? calc.closingSigned : 0;
          return {
            ...rest,
            opBal: String(Math.abs(round2(carryBal))),
            opBalDc: carryBal < 0 ? 'C' : 'D',
            debit: '0',
            credit: '0',
            tbAmount: String(round2(carryBal)),
            clAmount: String(round2(carryBal)),
            balAmount: String(round2(carryBal)),
          };
        }),
      );
    }

    if (im.length) {
      await tx.insert(schema.itemMasters).values(
        reScope(im).map((rest) => {
          const closing = rest.opqty + rest.opqty1 + rest.prqty - rest.prrqty - rest.slqty + rest.slrqty;
          return {
            ...rest,
            opqty: closing,
            opqty1: 0,
            prqty: 0,
            prrqty: 0,
            slqty: 0,
            slrqty: 0,
            stqty: 0,
            piece: 0,
          };
        }),
      );
    }

    if (mm.length) {
      await tx.insert(schema.materialMasters).values(
        reScope(mm).map((rest) => {
          const closing = round2(
            toNum(rest.opqty) +
              toNum(rest.opqty1) +
              toNum(rest.prqty) -
              toNum(rest.prrqty) -
              toNum(rest.slqty) -
              toNum(rest.salEntQty) +
              toNum(rest.slrqty),
          );
          return {
            ...rest,
            opqty: String(closing),
            opqty1: '0',
            prqty: '0',
            prrqty: '0',
            slqty: '0',
            slrqty: '0',
            salEntQty: '0',
          };
        }),
      );
    }

    const pendingBills = [...openB, ...salesB].filter(
      (b) => round2(toNum(b.billAmt) - toNum(b.recAmt)) > 0.01,
    );
    if (pendingBills.length) {
      await tx.insert(schema.billBreakupSalesOpening).values(
        reScope(pendingBills).map((rest) => ({
          ...rest,
          tempAmt: '0',
        })),
      );
    }

    return {
      newFiscalYearId: newFy.id,
      newLabel: newFy.label,
      carriedMasters: ms.length,
      carriedItems: im.length,
      carriedMaterials: mm.length,
      carriedPendingBills: pendingBills.length,
    };
  });
}
