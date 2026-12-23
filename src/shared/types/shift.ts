/** Shifts (custom profile "shiftTracking"): the same shapes as SERVER services/shift-service.ts, with
 * this PC's own employee ids. */

export type ShiftItem = {
  id: string;
  employeeId: string;
  employeeName: string;
  /** The business day, YYYY-MM-DD. */
  shiftDate: string;
  startedAt: string;
  endedAt: string | null;
  startDevice: string | null;
  endDevice: string | null;
  /** An earlier day's shift ended late: when that happened (endedAt is when they say they left). */
  closedLateAt: string | null;
  reopenedAt: string | null;
  reopenedByName: string | null;
  minutes: number;
  /** Recorded on this PC and not yet on the cloud (offline). */
  pendingUpload?: boolean;
};

export type ShiftMethodLine = { paymentMethodId: string; name: string; isCash: boolean; amountCents: number; count: number };

export type ShiftSummary = {
  from: string;
  to: string;
  minutes: number;
  currency: string;
  salesCount: number;
  voidedCount: number;
  totalCollectedCents: number;
  byMethod: ShiftMethodLine[];
  refundsCents: number;
  invoicesCount: number;
  invoicesValueCents: number;
  expensesCount: number;
  expensesCents: number;
};

export type MyShiftState = {
  enabled: boolean;
  /** This employee must be on shift to use the system (not a Super Admin). */
  required: boolean;
  today: string;
  current: ShiftItem | null;
  /** An earlier day's shift that was never ended: it has to be ended first. */
  unclosed: ShiftItem | null;
  /** The cloud couldn't be reached: this PC's own records only. */
  offline: boolean;
};

export type ShiftList = {
  today: string;
  items: ShiftItem[];
  notStartedToday: Array<{ employeeId: string; employeeName: string }> | null;
  offline: boolean;
};
