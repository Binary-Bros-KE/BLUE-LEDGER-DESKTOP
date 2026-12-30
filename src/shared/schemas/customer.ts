import { CUSTOMER_PAYMENT_TERMS } from "@shared/lib/custom-profiles";
import { z } from "zod";
import { optionalText } from "@shared/schemas/common";
import { CUSTOMER_TYPE_OPTIONS, type CustomerType } from "@shared/types/customer";

const customerTypeValues = CUSTOMER_TYPE_OPTIONS.map((option) => option.value) as [
  CustomerType,
  ...CustomerType[]
];

export const customerInputSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required").max(150),
  phone: z.string().trim().min(1, "Phone number is required").max(30),
  customerType: z.enum(customerTypeValues),
  companyName: optionalText(150),
  /** A custom profile's sales region. Absent (a form without the field) = leave it unchanged. */
  salesRegion: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? undefined : value || null)),
  /** Custom profile "customerPaymentTerms": 0 = cash before delivery, else days; null clears; absent = unchanged. */
  paymentTermsDays: z
    .number()
    .int()
    .refine((days) => CUSTOMER_PAYMENT_TERMS.includes(days), "Choose cash or 7, 14, 30, 60 or 90 days")
    .nullable()
    .optional(),
  /** A withholding VAT agent (shared/lib/withholding-vat.ts). Absent = unchanged. */
  withholdsVat: z.boolean().optional(),
  email: optionalText(150),
  kraPin: optionalText(50),
  physicalAddress: optionalText(500),
  creditLimitCents: z.coerce
    .number()
    .int()
    .min(0)
    .max(100_000_000_000)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? null : value)),
  notes: optionalText(1000)
});

export type CustomerInput = z.infer<typeof customerInputSchema>;
