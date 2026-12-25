import { z } from 'zod';

export const masterAccountSchema = z.object({
  code: z.number().int().positive().optional(),
  name: z.string().trim().min(1, 'Account name is required').max(120),
  address1: z.string().trim().max(120).optional().default(''),
  address2: z.string().trim().max(120).optional().default(''),
  address3: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().max(60).optional().default(''),
  state: z.string().trim().max(60).optional().default(''),
  pin: z.string().trim().max(20).optional().default(''),
  groupCode: z.number().int().nullable().optional(),
  subGroupCode: z.number().int().nullable().optional(),
  areaCode: z.number().int().optional().default(0),
  lorry: z.string().trim().max(100).optional().default(''),
  rcNo: z.string().trim().max(60).optional().default(''),
  cstNo: z.string().trim().max(60).optional().default(''),
  tinNo: z.string().trim().max(60).optional().default(''),
  phoneOff: z.string().trim().max(30).optional().default(''),
  phoneRes: z.string().trim().max(30).optional().default(''),
  phoneFac: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(80).optional().default(''),
  fax: z.string().trim().max(40).optional().default(''),
  opBal: z.number().finite().default(0),
  opBalDc: z.enum(['D', 'C']).default('D'),
  dosCode: z.string().trim().max(20).optional().default(''),
  updCode: z.number().int().optional().default(0),
  groupFlag: z.string().trim().max(5).optional().default(''),
});

export const itemMasterSchema = z.object({
  itemCode: z.number().int().positive().optional(),
  itemName: z.string().trim().min(1, 'Item name is required').max(120),
  unit: z.number().int().positive().default(1),
  bags: z.number().int().min(0).default(0),
  box: z.number().int().min(0).default(0),
  catCode: z.number().int().min(0).default(0),
  opqty: z.number().int().default(0),
  opqty1: z.number().int().default(0),
  kgs: z.number().int().default(0),
  charity: z.number().finite().default(0),
  piece: z.number().int().default(0),
  unitName: z.string().trim().max(40).optional().default(''),
  partNo: z.string().trim().max(30).optional().default(''),
  salRate: z.number().finite().min(0).default(0),
  xrate: z.number().finite().min(0).default(0),
  lock: z.string().trim().max(5).optional().default(''),
});

export const materialMasterSchema = z.object({
  itemCode: z.number().int().positive().optional(),
  itemName: z.string().trim().min(1, 'Material name is required').max(120),
  bags: z.number().int().min(0).default(0),
  box: z.number().int().min(0).default(0),
  catCode: z.number().int().min(0).default(0),
  opqty: z.number().finite().default(0),
  opqty1: z.number().finite().default(0),
  kgs: z.number().finite().default(0),
  charity: z.number().finite().default(0),
});

export const salesItemInputSchema = z.object({
  itemCode: z.number().int().positive(),
  partNo: z.string().trim().max(30).optional().default(''),
  cp: z.enum(['C', 'P']).default('C'),
  qty: z.number().int().positive(),
  rate: z.number().finite().nonnegative(),
});

export const salesBillInputSchema = z.object({
  salBookCode: z.number().int().positive().default(1),
  billPrefix: z.string().trim().max(10).optional().default(''),
  billNo: z.number().int().positive().optional(),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  partyCode: z.number().int().positive(),
  salesCode: z.number().int().nonnegative(),
  taxCode: z.number().int().optional(),
  disprt: z.string().trim().max(40).optional().default(''),
  disr: z.number().finite().min(0).max(100).default(0),
  packing: z.number().finite().min(0).default(0),
  stPer: z.number().finite().min(0).max(100).default(0),
  scPer: z.number().finite().min(0).max(100).default(0),
  frgt: z.number().finite().min(0).default(0),
  mode: z.enum(['H', 'C']).default('H'),
  cstBill: z.enum(['Y', 'N']).default('N'),
  formNo: z.string().trim().max(40).optional().default(''),
  formDate: z.string().nullable().optional().default(null),
  roundoff: z.enum(['Y', 'N', '']).optional().default('Y'),
  cashParty: z.string().trim().max(60).optional().default(''),
  name: z.string().trim().max(120).optional().default(''),
  tinNo: z.string().trim().max(40).optional().default(''),
  issueDate: z.string().nullable().optional().default(null),
  items: z.array(salesItemInputSchema).min(1, 'At least one item line is required'),
});

export const purchaseLineInputSchema = z.object({
  itemCode: z.number().int().positive(),
  partNo: z.string().trim().max(30).optional().default(''),
  itemName: z.string().trim().max(120).optional().default(''),
  units: z.string().trim().max(10).default('KGS'),
  qty: z.number().finite().positive(),
  rate: z.number().finite().nonnegative(),
  free: z.string().trim().max(5).optional().default(''),
  ret: z.string().trim().max(5).optional().default(''),
  taxAmount: z.number().finite().min(0).default(0),
});

export const purchaseBillInputSchema = z.object({
  kind: z.enum(['raw', 'fg']).default('raw'),
  vouNo: z.number().int().positive().optional(),
  vouDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  billNo: z.string().trim().max(40).optional().default(''),
  partyCode: z.number().int().positive(),
  partyName: z.string().trim().max(120).optional().default(''),
  partyAddr: z.string().trim().max(120).optional().default(''),
  partyTin: z.string().trim().max(60).optional().default(''),
  purchaseCode: z.number().int().nonnegative(),
  taxCode: z.number().int().optional(),
  disr: z.number().finite().min(0).max(100).default(0),
  stPer: z.number().finite().min(0).max(100).default(0),
  scPer: z.number().finite().min(0).max(100).default(0),
  frgt: z.number().finite().min(0).default(0),
  lorryFreight: z.number().finite().min(0).default(0),
  mode: z.enum(['H', 'C']).default('H'),
  roundoff: z.enum(['Y', 'N']).default('Y'),
  godown: z.string().trim().max(10).optional().default('1'),
  items: z.array(purchaseLineInputSchema).min(1, 'At least one item line is required'),
});

export const receiptInputSchema = z.object({
  recNo: z.number().int().positive().optional(),
  recDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recMode: z.enum(['C', 'B', 'Q']).default('C'),
  partyCode: z.number().int().positive(),
  debitCode: z.number().int().positive(),
  part: z.string().trim().max(120).optional().default(''),
  part1: z.string().trim().max(120).optional().default(''),
  amount: z.number().finite().positive(),
  interest: z.number().finite().min(0).default(0),
  cancel: z.enum(['Y', 'N']).default('N'),
  billAllocations: z
    .array(
      z.object({
        source: z.enum(['opening', 'sales']),
        id: z.number().int().positive(),
        billNo: z.number().int().positive(),
        allocatedAmt: z.number().finite().positive(),
      }),
    )
    .optional(),
});

export const paymentInputSchema = z.object({
  payNo: z.string().trim().max(30).optional(),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payMode: z.enum(['C', 'B', 'Q']).default('C'),
  partyCode: z.number().int().positive(),
  bankCode: z.number().int().positive(),
  part: z.string().trim().max(120).optional().default(''),
  part1: z.string().trim().max(120).optional().default(''),
  amount: z.number().finite().positive(),
});

export const noteInputSchema = z.object({
  noteType: z.enum(['credit', 'debit']),
  noteNo: z.number().int().positive().optional(),
  noteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  partyCode: z.number().int().positive(),
  contraCode: z.number().int().positive(),
  part: z.string().trim().max(240).optional().default(''),
  amount: z.number().finite().positive(),
});

export const packingInputSchema = z.object({
  packNo: z.number().int().positive().optional(),
  packDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lines: z
    .array(
      z.object({
        itemCode: z.number().int().positive(),
        partNo: z.string().trim().max(30).optional().default(''),
        cases: z.number().int().min(0).default(0),
        pcs: z.number().int().min(0).default(0),
      }),
    )
    .min(1),
});

export const consumptionInputSchema = z.object({
  conNo: z.number().int().positive().optional(),
  conDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lines: z
    .array(
      z.object({
        itemCode: z.number().int().positive(),
        qty: z.number().finite().positive(),
        rate: z.number().finite().nonnegative().default(0),
      }),
    )
    .min(1),
});

export const dayBookEntrySchema = z.object({
  date1: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vouNo: z.number().int().nonnegative().optional(),
  type: z.string().trim().max(10).default('PL'),
  lines: z
    .array(
      z.object({
        code: z.number().int().positive(),
        dc: z.enum(['D', 'C']),
        amount: z.number().finite().positive(),
        part: z.string().trim().max(120).optional().default(''),
        part1: z.string().trim().max(120).optional().default(''),
      }),
    )
    .min(2, 'Journal entry requires balanced debit and credit lines'),
});
