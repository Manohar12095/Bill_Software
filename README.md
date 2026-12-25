# Bill_Software

Modern web ERP upgrade of **SparkSoft**, built with **Next.js 16**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Supabase** (PostgreSQL + Auth + RLS), **Drizzle ORM**, and **ExcelJS** for deployment on **Vercel**.

## Repository Structure

- `web/` — Next.js 16 App Router ERP web application, API routes, Supabase Auth + `src/proxy.ts` route protection, Drizzle ORM schema, Vitest test suite, and SQL migrations (`web/supabase/migrations/0001_sparksoft_schema_and_rls.sql`).
- `migration/` — PowerShell MDB extraction scripts (`export_mdb.ps1`, `export_schema.ps1`) and the idempotent PostgreSQL ETL importer (`import_postgres.ts`). Legacy `.mdb` files and exported JSON datasets remain excluded from Git tracking.

## Features

- **Masters Hub**: Accounts (`Master`), Finished Goods (`ItemMaster`), Raw Materials (`MaterialMaster`), Tax Masters, Books, and Company Settings.
- **Transactions**: Sales & Estimate Billing (`SAL`/`EST`), Raw & Finished Goods Purchases (`PUR`/`PFG`), Receipts with FIFO Bill Breakup (`REC`), Payments (`PAY`), FG Packing & RM Consumption, and Credit/Debit Notes (`CRN`/`DBN`).
- **Book-Keeping & Accounting**: DayBook / CashBook (`daytot`), Party Ledger, FG & RM Stock Reports, Outstanding & Ageing, and Final Accounts (Trial Balance, Trading Account, P&L Account, Balance Sheet).
- **TN-VAT / CST & Exports**: Purchase/Sales Annexures, Form XX, C-Form tracking, VAT Journal, `EFILING_New.xlsx` / `EFILING.xlsx` exports, 8 management analysis `.xlsx` sheets, and 78-column print previews.
- **Security**: Supabase Auth (`getClaims()`), Next.js 16 `proxy.ts` protection, company/fiscal-year scoping, and per-operation PostgreSQL Row-Level Security (`TO authenticated`).

## Getting Started

1. Configure environment variables in `web/.env.local` based on [`web/.env.example`](web/.env.example).
2. Apply [`web/supabase/migrations/0001_sparksoft_schema_and_rls.sql`](web/supabase/migrations/0001_sparksoft_schema_and_rls.sql) to your Supabase project.
3. Run locally from `web/`:

```bash
npm install
npm run typecheck
npm test
npm run dev
```

When importing this repository into Vercel, set **Root Directory** to `web`.
