import type { LicenseStatus } from "@shared/types/tenant";

/** How many days before a due date a short balance is mentioned. */
export const BALANCE_REMINDER_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type BalanceReminder = {
  dueDate: string;
  daysUntilDue: number;
  balanceCents: number;
  priceCents: number;
  shortByCents: number;
};

/**
 * "Your payment is due in N days" — within BALANCE_REMINDER_DAYS of the due date, unless the prepaid
 * balance (SERVER subscription-wallet-service.ts, which pays each period automatically on its due
 * date) already covers it. A business with no balance is reminded of the whole payment, one with a
 * short balance of what it still needs (paymentDueReminderText). Pure, from the last check-in's
 * cached fields, so it works offline. Nothing during a trial, nothing once it's overdue (the grace
 * warning in shared/lib/grace-period.ts takes over).
 */
export function computeBalanceReminder(
  tenant: {
    nextDueDate: string | null;
    walletBalanceCents: number | null;
    pricePerPeriodCents: number | null;
    licenseStatus?: LicenseStatus | undefined;
  },
  now: Date = new Date()
): BalanceReminder | null {
  const { nextDueDate, walletBalanceCents: balance, pricePerPeriodCents: price } = tenant;
  if (tenant.licenseStatus === "trial" || !nextDueDate || !price || price <= 0) return null;
  const balanceCents = Math.max(balance ?? 0, 0);
  if (balanceCents >= price) return null;
  const msUntilDue = new Date(nextDueDate).getTime() - now.getTime();
  if (msUntilDue <= 0) return null;
  const daysUntilDue = Math.ceil(msUntilDue / MS_PER_DAY);
  if (daysUntilDue > BALANCE_REMINDER_DAYS) return null;
  return { dueDate: nextDueDate, daysUntilDue, balanceCents, priceCents: price, shortByCents: price - balanceCents };
}

function dueIn(reminder: BalanceReminder): string {
  return `in ${reminder.daysUntilDue} day${reminder.daysUntilDue === 1 ? "" : "s"}`;
}

/** The reminder as every employee sees it (login screen, in-app notice): NEVER an amount, since
 * staff must not learn what the business pays Blue Ledger; the figures are on Payments only. */
export function paymentDueReminderText(reminder: BalanceReminder, monthly: boolean): string {
  return `Your ${monthly ? "monthly subscription" : "yearly maintenance fee"} is due ${dueIn(reminder)}. Please pay to avoid any inconvenience.`;
}

/** The reminder with its amounts, for the Payments page only; `money` formats cents with the currency. */
export function paymentDueReminderDetail(reminder: BalanceReminder, money: (cents: number) => string): string {
  const when = dueIn(reminder);
  return reminder.balanceCents > 0
    ? `Your balance won't cover the ${money(reminder.priceCents)} payment due ${when}. Top up at least ${money(reminder.shortByCents)}.`
    : `Your Blue Ledger payment of ${money(reminder.priceCents)} is due ${when}. Please pay to avoid any inconvenience.`;
}
