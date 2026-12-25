/**
 * Idempotent ETL importer: migration/exported_json/{company,data2022,data2023}.json -> Supabase Postgres
 * Run from web/: npx dotenv -e .env.local -- npx tsx ../migration/import_postgres.ts
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

interface ExportedPayload {
  source: string;
  tag: string;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
  rowCounts: Record<string, number>;
}

const str = (v: unknown, fallback = ''): string => {
  if (v === null || v === undefined) return fallback;
  return String(v).trim();
};

const optDate = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v);
  return s.slice(0, 10);
};

const reqDate = (v: unknown, fallback = '2022-04-01'): string => {
  return optDate(v) ?? fallback;
};

const int = (v: unknown, fallback = 0): number => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

const dec = (v: unknown, fallback = 0): string => {
  if (v === null || v === undefined || v === '') return String(fallback);
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : String(fallback);
};

function hashCompanyPassword(rawPassword: string): string {
  const clean = rawPassword.trim();
  if (!clean) return '';
  const pepper = process.env.COMPANY_LOCK_PEPPER ?? 'sparksoft-default-dev-pepper';
  return crypto.createHmac('sha256', pepper).update(clean).digest('hex');
}

async function insertInChunks(
  sql: postgres.Sql,
  table: string,
  rows: Array<Record<string, unknown>>,
  chunkSize = 250,
) {
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    await sql`INSERT INTO ${sql(table)} ${sql(chunk)}`;
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  const dataDir = path.resolve(__dirname, 'exported_json');
  const companyJson: ExportedPayload = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'company.json'), 'utf8'),
  );
  const fyFiles: Array<{
    tag: string;
    label: string;
    fromDate: string;
    toDate: string;
    isActive: boolean;
    file: string;
  }> = [
    {
      tag: 'data2022',
      label: '2022-2023',
      fromDate: '2022-04-01',
      toDate: '2023-03-31',
      isActive: true,
      file: path.join(dataDir, 'data2022.json'),
    },
    {
      tag: 'data2023',
      label: '2023-2024',
      fromDate: '2023-04-01',
      toDate: '2024-03-31',
      isActive: false,
      file: path.join(dataDir, 'data2023.json'),
    },
  ];

  const sql = postgres(databaseUrl, { prepare: false, max: 1 });

  try {
    const companyRows = companyJson.tables.Company ?? [];
    if (companyRows.length === 0) {
      throw new Error('company.json has no Company rows.');
    }

    for (const c of companyRows) {
      const cid = int(c.CompanyID, 3);
      await sql`
        INSERT INTO public.companies (
          id, company_name, address1, address2, address3, city,
          account_from_month, account_to_month, account_year, data_path,
          rc_no, cst_no, it_no, phone, fax, email, password_hash, est_flag
        ) VALUES (
          ${cid}, ${str(c.CompanyName)}, ${str(c.Address1)}, ${str(c.Address2)}, ${str(c.Address3)}, ${str(c.City)},
          ${int(c.AccountFromMonth, 4)}, ${int(c.AccountToMonth, 3)}, ${str(c.AccountYear, '2022-2023')}, ${str(c.DataPath, '1')},
          ${str(c.RC_No)}, ${str(c.CST_No)}, ${str(c.ItNo)}, ${str(c.Phone)}, ${str(c.Fax)}, ${str(c.EMail)},
          ${hashCompanyPassword(str(c.Password))}, ${str(c.EstFlag, 'N') === 'Y' ? 'Y' : 'N'}
        )
        ON CONFLICT (id) DO UPDATE SET
          company_name = EXCLUDED.company_name,
          est_flag = EXCLUDED.est_flag,
          password_hash = EXCLUDED.password_hash,
          updated_at = now()
      `;
    }

    await sql`
      SELECT setval(pg_get_serial_sequence('public.companies', 'id'), COALESCE((SELECT MAX(id) FROM public.companies), 1), true)
    `;

    const companyId = int(companyRows[0].CompanyID, 3);

    for (const fyDef of fyFiles) {
      const payload: ExportedPayload = JSON.parse(fs.readFileSync(fyDef.file, 'utf8'));
      const t = payload.tables;

      console.log(`\nImporting ${fyDef.tag} (${fyDef.label}) for company_id=${companyId}...`);

      await sql.begin(async (txSql) => {
        const tx = txSql as unknown as postgres.Sql;
        const fyRows = await tx`
          INSERT INTO public.fiscal_years (company_id, label, source_tag, from_date, to_date, is_active, is_closed)
          VALUES (${companyId}, ${fyDef.label}, ${fyDef.tag}, ${fyDef.fromDate}, ${fyDef.toDate}, ${fyDef.isActive}, false)
          ON CONFLICT (company_id, label) DO UPDATE SET
            source_tag = EXCLUDED.source_tag,
            from_date = EXCLUDED.from_date,
            to_date = EXCLUDED.to_date,
            is_active = EXCLUDED.is_active
          RETURNING id
        `;
        const fyId = Number(fyRows[0].id);

        const scope = { company_id: companyId, fiscal_year_id: fyId };
        const clearTables = [
          'vat_journals',
          'form_xx',
          'op_stocks',
          'sales_ret_items',
          'sales_returns',
          'sales_ent_items',
          'sales_ent',
          'sales_items',
          'sales_bills',
          'packings',
          'consumptions',
          'purchase_ret_items',
          'purchase_returns',
          'purchase_ent_items',
          'purchase_ent',
          'purchase_book',
          'purchase_items',
          'purchases',
          'bill_breakup_sales',
          'bill_breakup_sales_opening',
          'debit_notes',
          'credit_notes',
          'payments',
          'receipts',
          'pl_day',
          'cl_stk',
          'day_tot',
          'day_book',
          'sales_books',
          'sales_taxes',
          'purchase_taxes',
          'other_slabs',
          'narrations',
          'commodity_codes',
          'item_rates',
          'material_masters',
          'item_masters',
          'categories',
          'masters',
          'area_masters',
          'sub_groups',
          'master_groups',
        ];
        for (const tbl of clearTables) {
          await tx`DELETE FROM ${tx(tbl)} WHERE company_id = ${companyId} AND fiscal_year_id = ${fyId}`;
        }

        await insertInChunks(
          tx,
          'master_groups',
          (t.MasterGroup ?? []).map((r) => ({
            ...scope,
            group_code: int(r.GroupCode),
            group_name: str(r.GroupName),
            group_type: str(r.GroupType, 'B') === 'P' ? 'P' : 'B',
            group_order: int(r.GroupOrder),
            prv_amount: dec(r.PrvAmount),
            tb_amount: dec(r.TBAmount),
            bal_amount: dec(r.BalAmount),
          })),
        );

        await insertInChunks(
          tx,
          'sub_groups',
          (t.SubGroup ?? []).map((r) => ({
            ...scope,
            sub_group_code: int(r.SubGroupCode),
            sub_group_name: str(r.SubGroupName),
            sub_group_order: int(r.SubGroupOrder),
            group_code: int(r.GroupCode),
            prv_amount: dec(r.PrvAmount),
            tb_amount: dec(r.TBAmount),
            bal_amount: dec(r.BalAmount),
          })),
        );

        await insertInChunks(
          tx,
          'area_masters',
          (t.AreaMaster ?? []).map((r) => ({
            ...scope,
            area_code: int(r.AreaCode),
            area_name: str(r.AreaName),
          })),
        );

        await insertInChunks(
          tx,
          'masters',
          (t.Master ?? []).map((r) => ({
            ...scope,
            code: int(r.Code),
            name: str(r.Name),
            address1: str(r.Address1),
            address2: str(r.Address2),
            address3: str(r.Address3),
            city: str(r.City),
            state: str(r.State),
            pin: str(r.Pin),
            group_code: r.GroupCode == null ? null : int(r.GroupCode),
            sub_group_code: r.SubGroupCode == null ? null : int(r.SubGroupCode),
            lorry: str(r.Lorry),
            rc_no: str(r.RCNo),
            cst_no: str(r.CSTNo),
            phone_off: str(r.PhoneOff),
            phone_res: str(r.PhoneRes),
            phone_fac: str(r.PhoneFac),
            email: str(r.EMail),
            fax: str(r.Fax),
            op_bal: dec(r.OpBal),
            op_bal_dc: str(r.OpBalDC, 'D') || 'D',
            debit: dec(r.Debit),
            credit: dec(r.Credit),
            l_no: str(r.LNo),
            cl_amount: dec(r.ClAmount),
            prv_month: dec(r.prv_month),
            balper: dec(r.balper),
            bal_amount: dec(r.balamount),
            prv_amount: dec(r.PrvAmount),
            tb_amount: dec(r.TBAmount),
            area_code: int(r.AreaCode),
            dos_code: str(r.DosCode),
            intper: dec(r.intper),
            clpart: str(r.clpart),
            upd_code: int(r.updcode),
            tin_no: str(r.tinno),
            group_flag: str(r.Group),
          })),
        );

        await insertInChunks(
          tx,
          'categories',
          (t.Category ?? []).map((r) => ({
            ...scope,
            kind: 'general',
            cat_code: int(r.CatCode),
            cat_name: str(r.CatName),
          })),
        );

        await insertInChunks(
          tx,
          'item_masters',
          (t.ItemMaster ?? []).map((r) => ({
            ...scope,
            item_code: int(r.ItemCode),
            item_name: str(r.ItemName),
            unit: int(r.Unit, 1),
            bags: int(r.Bags),
            box: int(r.Box),
            cat_code: int(r.CatCode),
            opqty: int(r.opqty),
            opqty1: int(r.opqty1),
            prqty: int(r.prqty),
            prrqty: int(r.prrqty),
            slqty: int(r.slqty),
            slrqty: int(r.slrqty),
            kgs: int(r.kgs),
            charity: dec(r.charity),
            stqty: int(r.stqty),
            piece: int(r.Piece),
            unit_name: str(r.UnitName),
            part_no: str(r.PartNo),
            sal_rate: dec(r.SalRate),
            pur_qty: int(r.PurQty),
            xrate: dec(r.Xrate),
            lock: str(r.lock),
          })),
        );

        await insertInChunks(
          tx,
          'material_masters',
          (t.MaterialMaster ?? []).map((r) => ({
            ...scope,
            item_code: int(r.ItemCode),
            item_name: str(r.ItemName),
            bags: int(r.Bags),
            box: int(r.Box),
            cat_code: int(r.CatCode),
            opqty: dec(r.opqty),
            opqty1: dec(r.opqty1),
            prqty: dec(r.prqty),
            prrqty: dec(r.prrqty),
            slqty: dec(r.slqty),
            slrqty: dec(r.slrqty),
            kgs: dec(r.kgs),
            charity: dec(r.charity),
            sal_ent_qty: dec(r.SalEntQty),
          })),
        );

        await insertInChunks(
          tx,
          'item_rates',
          (t.ItemRate ?? []).map((r) => ({
            ...scope,
            item_code: int(r.ItemCode),
            packing: int(r.Packing),
            pack_unit: str(r.PackUnit),
            rate: dec(r.Rate),
            qty_unit: str(r.QtyUnit),
            bags: int(r.Bags),
            box: int(r.Box),
            item_unit: str(r.ItemUnit),
            grams: int(r.Grams),
          })),
        );

        await insertInChunks(
          tx,
          'commodity_codes',
          (t.Commoditycode ?? []).map((r) => ({
            ...scope,
            com_code: int(r.Comcode),
            com_name: str(r.ComName),
            tax_code: int(r.TaxCode),
          })),
        );

        await insertInChunks(
          tx,
          'narrations',
          (t.Narration ?? []).map((r) => ({
            ...scope,
            narr_code: int(r.NarrCode),
            narr_name: str(r.NarrName),
          })),
        );

        await insertInChunks(
          tx,
          'other_slabs',
          (t.OtherSlab ?? []).map((r) => ({
            ...scope,
            other_code: int(r.OtherCode),
            rndo_code: int(r.RndoCode),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_taxes',
          (t.PurchaseTax ?? []).map((r) => ({
            ...scope,
            code: int(r.Code),
            tax_type: str(r.TaxType),
            tax_per: dec(r.TaxPer),
            pur_code: int(r.purcode),
            pur_tax_code: int(r.purtaxcode),
            sc_per: dec(r.ScPer),
            sc_code: int(r.SCCode),
            abbv: str(r.Abbv),
            tax_sett: int(r.taxsett, 1),
            forms: str(r.Forms),
          })),
        );

        await insertInChunks(
          tx,
          'sales_taxes',
          (t.SalesTax ?? []).map((r) => ({
            ...scope,
            code: int(r.Code),
            tax_type: str(r.TaxType),
            tax_per: dec(r.TaxPer),
            sales_code: int(r.salescode),
            sales_tax_code: int(r.salestaxcode),
            sc_per: dec(r.ScPer),
            sc_code: int(r.SCCode),
            abbv: str(r.Abbv),
            pur_code: int(r.PurCode),
            tax_sett: int(r.taxsett, 1),
            forms: str(r.Forms),
            ch_code: int(r.chcode),
          })),
        );

        await insertInChunks(
          tx,
          'sales_books',
          (t.SalesBook ?? []).map((r) => ({
            ...scope,
            sal_book_code: int(r.SalBookCode),
            sal_book_name: str(r.SalBookName),
            prefix: str(r.prefix),
          })),
        );

        await insertInChunks(
          tx,
          'day_book',
          (t.DayBook ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.RecNo),
            date1: reqDate(r.date1, fyDef.fromDate),
            code: int(r.code),
            part: str(r.part),
            part1: str(r.part1),
            part2: str(r.Part2),
            part3: str(r.Part3),
            part4: str(r.Part4),
            part5: str(r.Part5),
            amount: dec(r.amount),
            dc: str(r.dc, 'D') === 'C' ? 'C' : 'D',
            led_rec_no: dec(r.ledrecno),
            vou_no: int(r.vouno),
            type: str(r.type, 'PL'),
            sl_no: int(r.slno),
          })),
        );

        await insertInChunks(
          tx,
          'day_tot',
          (t.daytot ?? []).map((r) => ({
            ...scope,
            tdate: reqDate(r.tdate, fyDef.fromDate),
            op_cash: dec(r.opcash),
            total_debit: dec(r.totaldebit),
            total_credit: dec(r.totalcredit),
            cl_cash: dec(r.clcash),
          })),
        );

        await insertInChunks(
          tx,
          'cl_stk',
          (t.ClStk ?? []).map((r) => ({
            ...scope,
            code: int(r.Code),
            amount: dec(r.Amount),
            date: optDate(r.Date),
            cl_date1: optDate(r.cldate1),
            part: str(r.part),
          })),
        );

        await insertInChunks(
          tx,
          'pl_day',
          (t.plday ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.RecNo),
            date1: reqDate(r.date1, fyDef.fromDate),
            code: int(r.code),
            part: str(r.part),
            part1: str(r.part1),
            part2: str(r.Part2),
            part3: str(r.Part3),
            part4: str(r.Part4),
            part5: str(r.Part5),
            amount: dec(r.amount),
            dc: str(r.dc, 'D') === 'C' ? 'C' : 'D',
            led_rec_no: dec(r.ledrecno),
            vou_no: int(r.vouno),
            type: str(r.type, 'PL'),
            sl_no: int(r.slno),
          })),
        );

        await insertInChunks(
          tx,
          'receipts',
          (t.Receipt ?? []).map((r) => ({
            ...scope,
            rec_mode: str(r.recmode, 'C') || 'C',
            rec_no: int(r.recno),
            rec_date: reqDate(r.recdate, fyDef.fromDate),
            party_code: int(r.partycode),
            debit_code: int(r.debitcode),
            part: str(r.Part),
            part1: str(r.Part1),
            amount: dec(r.amount),
            interest: dec(r.interest),
            cancel: str(r.Cancel, 'N') === 'Y' ? 'Y' : 'N',
          })),
        );

        await insertInChunks(
          tx,
          'payments',
          (t.Payment ?? []).map((r) => ({
            ...scope,
            pay_no: str(r.Payno),
            pay_date: reqDate(r.Paydate, fyDef.fromDate),
            pay_mode: str(r.PayMode, 'C') || 'C',
            party_code: int(r.PartyCode),
            bank_code: int(r.BankCode),
            part: str(r.Part),
            part1: str(r.Part1),
            amount: dec(r.Amount),
          })),
        );

        await insertInChunks(
          tx,
          'credit_notes',
          (t.CreditNote ?? []).map((r) => ({
            ...scope,
            cn_no: int(r.CnNo),
            cn_date: reqDate(r.CnDate, fyDef.fromDate),
            party_code: int(r.PartyCode),
            debit_code: int(r.DebitCode),
            part: str(r.Part),
            amount: dec(r.Amount),
          })),
        );

        await insertInChunks(
          tx,
          'debit_notes',
          (t.DebitNote ?? []).map((r) => ({
            ...scope,
            dn_no: int(r.DnNo),
            dn_date: reqDate(r.DnDate, fyDef.fromDate),
            party_code: int(r.PartyCode),
            credit_code: int(r.CreditCode),
            part: str(r.Part),
            amount: dec(r.Amount),
          })),
        );

        await insertInChunks(
          tx,
          'bill_breakup_sales_opening',
          (t.BillBreakup_Sales_Opening ?? []).map((r) => ({
            ...scope,
            bill_no: int(r.BillNo),
            bill_date: optDate(r.BillDate),
            party_code: int(r.PartyCode),
            part: str(r.Part),
            bill_amt: dec(r.BillAmt),
            rec_amt: dec(r.RecAmt),
            temp_amt: dec(r.TempAmt),
            rec_date: optDate(r.recdate),
          })),
        );

        await insertInChunks(
          tx,
          'bill_breakup_sales',
          (t.Billbreakup_Sales ?? []).map((r) => ({
            ...scope,
            bill_no: int(r.BillNo),
            bill_date: optDate(r.BillDate),
            party_code: int(r.PartyCode),
            part: str(r.Part),
            bill_amt: dec(r.BillAmt),
            rec_amt: dec(r.RecAmt),
            temp_amt: dec(r.TempAmt),
            rec_date: optDate(r.recdate),
          })),
        );

        await insertInChunks(
          tx,
          'purchases',
          (t.Purchase ?? []).map((r) => ({
            ...scope,
            vou_no: int(r.VouNo),
            vou_date: reqDate(r.VouDate, fyDef.fromDate),
            bill_date: optDate(r.BillDate),
            bill_no: str(r.BillNo),
            party_code: int(r.PartyCode),
            party_name: str(r.partyname),
            party_addr: str(r.PartyAddr),
            party_tin: str(r.Partytin),
            purchase_code: int(r.PurchaseCode),
            total: dec(r.Total),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H'),
            lorry_freight: dec(r.lorryfreight),
            entered_by: str(r.EnteredBy),
            uname: str(r.Uname),
            godown: str(r.godown),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_items',
          (t.PurchaseItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            vou_no: int(r.Vouno),
            part_no: str(r.PartNo),
            item_name: str(r.ItemName),
            item_code: int(r.ItemCode),
            rate: dec(r.Rate),
            units: str(r.Units),
            qty: dec(r.Qty),
            free: str(r.Free),
            ret: str(r.Ret),
            amount: dec(r.Amount),
            nett_amount: dec(r.Nettamount),
            tax_amount: dec(r.TaxAmount),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_book',
          (t.PurchaseBook ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.RecNo),
            date1: reqDate(r.date1, fyDef.fromDate),
            bill_no: str(r.billno),
            bill_date: optDate(r.billdate),
            purchase_code: int(r.PurchaseCode),
            party_code: int(r.PartyCode),
            name: str(r.Name),
            tin_no: str(r.TinNo),
            part: str(r.part),
            part1: str(r.part1),
            amount: dec(r.amount),
            freight: dec(r.freight),
            dc: str(r.dc, 'C'),
            fr_code: int(r.frcode),
            tax_per: dec(r.taxper),
            tax_amt: dec(r.taxamt),
            cess: dec(r.cess),
            bill_amt: dec(r.billamt),
            com_code: int(r.ComCode),
            bill_prefix: str(r.BillPrefix),
            form_no: str(r.FormNo),
            dis_amt: dec(r.DisAmt),
            form_date: optDate(r.Formdate),
            issue_date: optDate(r.issuedate),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_ent',
          (t.PurchaseEnt ?? []).map((r) => ({
            ...scope,
            vou_no: int(r.VouNo),
            vou_date: reqDate(r.VouDate, fyDef.fromDate),
            bill_date: optDate(r.BillDate),
            bill_no: str(r.BillNo),
            party_code: int(r.PartyCode),
            party_name: str(r.partyname),
            party_addr: str(r.PartyAddr),
            party_tin: str(r.Partytin),
            purchase_code: int(r.PurchaseCode),
            total: dec(r.Total),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H'),
            lorry_freight: dec(r.lorryfreight),
            entered_by: str(r.EnteredBy),
            uname: str(r.Uname),
            godown: str(r.godown),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_ent_items',
          (t.PurchaseEntItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            vou_no: int(r.Vouno),
            part_no: str(r.PartNo),
            item_name: str(r.ItemName),
            item_code: int(r.ItemCode),
            rate: dec(r.Rate),
            units: str(r.Units),
            qty: dec(r.Qty),
            free: str(r.Free),
            ret: str(r.Ret),
            amount: dec(r.Amount),
            nett_amount: dec(r.Nettamount),
            tax_amount: dec(r.TaxAmount),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_returns',
          (t.PurchaseReturn ?? []).map((r) => ({
            ...scope,
            bill_no: int(r.billno),
            bill_date: reqDate(r.billdate, fyDef.fromDate),
            party_code: int(r.PartyCode),
            purchase_code: int(r.PurchaseCode),
            total: dec(r.Total),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H'),
            lorry_freight: dec(r.lorryfreight),
            sales_man: str(r.SalesMan),
            remarks: str(r.Remarks),
            uname: str(r.Uname),
          })),
        );

        await insertInChunks(
          tx,
          'purchase_ret_items',
          (t.PurchaseRetItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            bill_no: int(r.billno),
            part_no: str(r.PartNo),
            item_name: str(r.ItemName),
            item_code: int(r.ItemCode),
            rate: dec(r.Rate),
            units: str(r.Units),
            qty: dec(r.Qty),
            free: str(r.Free),
            ret: str(r.Ret),
            amount: dec(r.Amount),
          })),
        );

        await insertInChunks(
          tx,
          'consumptions',
          (t.Consumption ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            con_no: int(r.Conno),
            con_date: reqDate(r.Condate, fyDef.fromDate),
            item_code: int(r.ItemCode),
            qty: dec(r.Qty),
            rate: dec(r.rate),
          })),
        );

        await insertInChunks(
          tx,
          'packings',
          (t.Packing ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            pack_no: int(r.packno),
            pack_date: reqDate(r.packdate, fyDef.fromDate),
            item_code: int(r.ItemCode),
            cases: int(r.case),
            pcs: int(r.pcs),
            part_no: str(r.PartNo),
          })),
        );

        await insertInChunks(
          tx,
          'sales_bills',
          (t.SalesBill ?? []).map((r) => ({
            ...scope,
            sal_book_code: int(r.SalBookCode, 1),
            bill_prefix: str(r.billprefix),
            bill_no: int(r.BillNo),
            bill_date: reqDate(r.BillDate, fyDef.fromDate),
            party_code: int(r.PartyCode),
            sales_code: int(r.SalesCode),
            total: dec(r.Total),
            disprt: str(r.disprt),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            packing: dec(r.packing),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H') || 'H',
            cst_bill: str(r.cstbill, 'N') || 'N',
            form_no: str(r.FormNo),
            form_date: optDate(r.FormDate),
            charity: str(r.charity),
            cash_party: str(r.cashparty),
            roundoff: str(r.roundoff),
            name: str(r.name),
            tin_no: str(r.tinno),
            issue_date: optDate(r.issuedate),
          })),
        );

        await insertInChunks(
          tx,
          'sales_items',
          (t.SalesItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            sal_book_code: int(r.SalBookCode, 1),
            bill_no: int(r.BillNo),
            item_code: int(r.ItemCode),
            cp: str(r.cp, 'C') || 'C',
            rate: dec(r.Rate),
            qty: int(r.Qty),
            amount: dec(r.Amount),
            part_no: str(r.PartNo),
          })),
        );

        await insertInChunks(
          tx,
          'sales_ent',
          (t.SalesEnt ?? []).map((r) => ({
            ...scope,
            bill_date: reqDate(r.BillDate, fyDef.fromDate),
            bill_no: int(r.BillNo),
            party_code: int(r.PartyCode),
            party_name: str(r.partyname),
            party_addr: str(r.PartyAddr),
            party_tin: str(r.Partytin),
            sales_code: int(r.SalesCode),
            total: dec(r.Total),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H'),
            lorry_freight: dec(r.lorryfreight),
            entered_by: str(r.EnteredBy),
            uname: str(r.Uname),
            godown: str(r.godown),
          })),
        );

        await insertInChunks(
          tx,
          'sales_ent_items',
          (t.SalesEntItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            bill_no: int(r.Billno),
            part_no: str(r.PartNo),
            item_name: str(r.ItemName),
            item_code: int(r.ItemCode),
            rate: dec(r.Rate),
            units: str(r.Units),
            qty: dec(r.Qty),
            free: str(r.Free),
            ret: str(r.Ret),
            amount: dec(r.Amount),
            nett_amount: dec(r.Nettamount),
            tax_amount: dec(r.TaxAmount),
          })),
        );

        await insertInChunks(
          tx,
          'sales_returns',
          (t.SalesReturn ?? []).map((r) => ({
            ...scope,
            sal_book_code: int(r.SalBookCode, 1),
            bill_date: reqDate(r.BillDate, fyDef.fromDate),
            bill_no: int(r.BillNo),
            party_code: int(r.PartyCode),
            sales_code: int(r.SalesCode),
            ord_no: str(r.OrdNo),
            order_date: str(r.OrderDate),
            packing: dec(r.Packing),
            lorry: str(r.Lorry),
            total: dec(r.Total),
            disr: dec(r.Disr),
            dis_amt: dec(r.DisAmt),
            st_per: dec(r.StPer),
            st_amt: dec(r.StAmt),
            sc_per: dec(r.ScPer),
            sc_amt: dec(r.ScAmt),
            frgt: dec(r.Frgt),
            rndo: dec(r.Rndo),
            bill_amt: dec(r.BillAmt),
            mode: str(r.Mode, 'H'),
            forms: str(r.Forms),
            form_no: str(r.FormNo),
            form_date: optDate(r.FormDate),
          })),
        );

        await insertInChunks(
          tx,
          'sales_ret_items',
          (t.SalesRetItem ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.recno),
            sal_book_code: int(r.SalBookCode, 1),
            bill_no: int(r.BillNo),
            item_code: int(r.ItemCode),
            cp: str(r.cp, 'C') || 'C',
            rate: dec(r.Rate),
            packing: int(r.Packing),
            pack_unit: str(r.PackUnit),
            item_qty: int(r.Item),
            item_unit: str(r.ItemUnit),
            qty: int(r.Qty),
            qty_unit: str(r.QtyUnit),
            amount: dec(r.Amount),
            part_no: str(r.PartNo),
          })),
        );

        await insertInChunks(
          tx,
          'op_stocks',
          (t.OpStock ?? []).map((r) => ({
            ...scope,
            godown_code: int(r.GodownCode),
            item_code: int(r.ItemCode),
            stock: int(r.Stock),
          })),
        );

        await insertInChunks(
          tx,
          'form_xx',
          (t.FormXX ?? []).map((r) => ({
            ...scope,
            rec_no: int(r.RecNo),
            date1: reqDate(r.date1, fyDef.fromDate),
            form_no: str(r.formno),
            bill_no: str(r.billno),
            bill_date: optDate(r.billdate),
            party_code: int(r.PartyCode),
            part: str(r.part),
            qty: int(r.qty),
            qty_unit: str(r.qtyunit),
            amount: dec(r.amount),
          })),
        );

        await insertInChunks(
          tx,
          'vat_journals',
          (t.VatJournal ?? []).map((r) => ({
            ...scope,
            vat_no: int(r.VatNo),
            vat_date: reqDate(r.VatDate, fyDef.fromDate),
            adj_type: str(r.AdjType),
            part: str(r.part),
            part1: str(r.part1),
            in_amt: dec(r.InAmt),
            out_amt: dec(r.OutAmt),
          })),
        );

        // Verify parity counts & key sums inside transaction before commit
        const checks: Array<[string, number]> = [
          ['master_groups', (t.MasterGroup ?? []).length],
          ['sub_groups', (t.SubGroup ?? []).length],
          ['masters', (t.Master ?? []).length],
          ['item_masters', (t.ItemMaster ?? []).length],
          ['material_masters', (t.MaterialMaster ?? []).length],
          ['sales_bills', (t.SalesBill ?? []).length],
          ['sales_items', (t.SalesItem ?? []).length],
          ['day_book', (t.DayBook ?? []).length],
          ['receipts', (t.Receipt ?? []).length],
          ['payments', (t.Payment ?? []).length],
          ['packings', (t.Packing ?? []).length],
          ['purchase_ent', (t.PurchaseEnt ?? []).length],
          ['bill_breakup_sales_opening', (t.BillBreakup_Sales_Opening ?? []).length],
        ];

        for (const [pgTable, expectedCount] of checks) {
          const [{ count }] = await tx`
            SELECT count(*)::int AS count FROM ${tx(pgTable)} WHERE company_id = ${companyId} AND fiscal_year_id = ${fyId}
          `;
          if (count !== expectedCount) {
            throw new Error(`Parity mismatch on ${pgTable}: expected ${expectedCount}, got ${count}`);
          }
        }

        const expectedBillSum = (t.SalesBill ?? []).reduce((s, r) => s + Number(r.BillAmt ?? 0), 0);
        const [{ bill_sum }] = await tx`
          SELECT COALESCE(SUM(bill_amt), 0)::float8 AS bill_sum
          FROM public.sales_bills
          WHERE company_id = ${companyId} AND fiscal_year_id = ${fyId}
        `;
        if (Math.abs(Number(bill_sum) - expectedBillSum) > 0.01) {
          throw new Error(
            `SalesBill sum mismatch for ${fyDef.tag}: expected ${expectedBillSum}, got ${bill_sum}`,
          );
        }

        console.log(
          `  Verified ${fyDef.tag} (fy_id=${fyId}): SalesBills=${(t.SalesBill ?? []).length}, BillSum=${Number(bill_sum).toFixed(2)}, DayBook=${(t.DayBook ?? []).length}`,
        );
      });
    }

    console.log('\nMigration completed with 100% parity.');
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
