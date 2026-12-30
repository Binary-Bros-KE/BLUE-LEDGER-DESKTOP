export type CustomerId = string;

export const CUSTOMER_TYPE_OPTIONS = [
  { value: "retail", label: "Retail" },
  { value: "wholesale", label: "Wholesale" },
  { value: "corporate", label: "Corporate" },
  { value: "walk_in", label: "Walk-In" },
  { value: "personal", label: "Personal" },
  { value: "business", label: "Business" }
] as const;

export type CustomerType = (typeof CUSTOMER_TYPE_OPTIONS)[number]["value"];

export const CUSTOMER_STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" }
] as const;

export type CustomerStatus = (typeof CUSTOMER_STATUS_OPTIONS)[number]["value"];

export type CustomerSyncStatus = "pending" | "synced" | "syncing" | "error";

export type CustomerInputFields = {
  name: string;
  phone: string;
  customerType: CustomerType;
  /** Optional: the company this customer belongs to. */
  companyName: string | null;
  /** A custom profile's sales region (shared/lib/custom-profiles.ts salesRegions). */
  salesRegion: string | null;
  /** Default payment terms (custom profile "customerPaymentTerms"): 0 = cash before delivery, else days; null = per order. */
  paymentTermsDays?: number | null;
  /** A KRA withholding VAT agent: keeps 2% of each invoice's pre-VAT value (shared/lib/withholding-vat.ts). */
  withholdsVat?: boolean;
  /** First names of the salespeople handling them (custom profile feature "ownRecordsOnly"); set by listCustomers. */
  salesPeople?: string[];
  email: string | null;
  kraPin: string | null;
  physicalAddress: string | null;
  creditLimitCents: number | null;
  notes: string | null;
};

export type Customer = CustomerInputFields & {
  id: CustomerId;
  tenantId: string;
  customerCode: string;
  currentBalanceCents: number;
  status: CustomerStatus;
  createdAt: string;
  updatedAt: string;
  syncStatus: CustomerSyncStatus;
  lastSyncedAt: string | null;
};
