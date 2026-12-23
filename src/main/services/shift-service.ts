import { randomUUID } from "node:crypto";
import * as shiftRepository from "@main/database/repositories/shift-repository";
import { getCurrentEmployeeId, getCurrentIsSuperAdmin, requireSignedIn } from "@main/services/auth-service";
import { API_BASE_URL } from "@main/services/license-service";
import { getCloudIdentity, resolveCloudRef, resolveLocalRef } from "@main/services/sync-engine";
import { getCurrentTenant } from "@main/services/tenant-service";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type { MyShiftState, ShiftItem, ShiftList, ShiftSummary } from "@shared/types/shift";

/**
 * Shifts on this PC (custom profile "shiftTracking"; the rules live in SERVER services/shift-service.ts).
 * The PC works offline, so a shift is recorded HERE first and reported to the cloud whenever it can be
 * (right away, then with every sync cycle: reportPendingShifts). The cloud merges reports (earliest
 * start, first end, an end from before a Super Admin's reopen is ignored) and tells every Super Admin;
 * a report that waited offline says so in their notification. Before deciding anything this PC asks
 * the cloud for the employee's shift when it's reachable, so a shift started or ended on the phone, or
 * reopened by a Super Admin, counts here too.
 *
 * Days are this PC's own calendar days. Summaries come from this PC's records (they include the
 * phone's sales once pulled), so they work offline; the Super Admin's Shifts screen reads the cloud.
 */

const CLOUD_TIMEOUT_MS = 6_000;

type CloudShiftItem = Omit<ShiftItem, "pendingUpload">;
type CloudState = { required: boolean; enabled: boolean; today: string; current: CloudShiftItem | null; unclosed: CloudShiftItem | null };

class CloudUnreachable extends Error {}

/** One device-authenticated call to SERVER /order-requests/shifts/*. CloudUnreachable = offline (or not
 * activated); any other error is SERVER refusing (its message is the reason). */
async function cloud<T>(path: string, employeeId: string, body: Record<string, unknown> = {}): Promise<T> {
  const identity = getCloudIdentity();
  if (!identity) throw new CloudUnreachable("not activated");
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/order-requests/shifts${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...identity, employeeId: resolveCloudRef("employees", employeeId) }),
      signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS)
    });
  } catch {
    throw new CloudUnreachable("offline");
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status >= 500) throw new CloudUnreachable(data.error ?? "server error");
  if (!response.ok) throw new Error(data.error ?? "The server refused this shift action");
  return data;
}

/** Today on this PC's clock, YYYY-MM-DD. */
function localDay(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

function dayLabel(shiftDate: string): string {
  return new Date(`${shiftDate}T12:00:00.000Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit", hour12: true });
}

function shiftsEnabled(): boolean {
  return hasProfileFeature(getCurrentTenant().customProfiles, "shiftTracking");
}

function localEmployee(id: string): string {
  return (resolveLocalRef("employees", id) as string | null) ?? id;
}

/** Writes the cloud's version of a shift into this PC's records (creating it when this PC never had it). */
function storeCloudShift(tenantId: string, item: CloudShiftItem, onlyIfUpdatedAt?: string): void {
  const employeeId = localEmployee(item.employeeId);
  const fields = {
    cloudId: item.id,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    closedLateAt: item.closedLateAt,
    reopenedAt: item.reopenedAt,
    reopenedByName: item.reopenedByName,
    startDevice: item.startDevice,
    endDevice: item.endDevice
  };
  const existing = shiftRepository.findShiftRowByDay(tenantId, employeeId, item.shiftDate);
  if (!existing) {
    shiftRepository.insertShiftRow({
      id: item.id,
      tenant_id: tenantId,
      employee_id: employeeId,
      shift_date: item.shiftDate,
      started_at: item.startedAt,
      ended_at: item.endedAt,
      closed_late_at: item.closedLateAt,
      reopened_at: item.reopenedAt,
      reopened_by_name: item.reopenedByName,
      start_device: item.startDevice,
      end_device: item.endDevice,
      cloud_id: item.id,
      reported: 1
    });
    return;
  }
  // A change made here and not reported yet wins until it is reported (the cloud merges it then).
  if (existing.reported === 0 && onlyIfUpdatedAt === undefined) return;
  shiftRepository.applyCloudShift(existing.id, fields, onlyIfUpdatedAt);
}

let reporting: Promise<void> | null = null;

/** Sends every shift recorded here that the cloud doesn't have in its current state yet. Runs after
 * each sync cycle (bootstrap.ts) and right after a start or end; a no-op offline. */
export function reportPendingShifts(): Promise<void> {
  if (!reporting) {
    reporting = (async () => {
      const { tenantId } = getCurrentTenant();
      const rows = shiftRepository.findUnreportedShiftRows(tenantId);
      if (rows.length === 0) return;
      const sentAt = new Map(rows.map((row) => [row.id, row.updated_at]));
      const items = await cloud<CloudShiftItem[]>("/report", rows[0]!.employee_id, {
        input: {
          shifts: rows.map((row) => ({
            id: row.id,
            employeeId: resolveCloudRef("employees", row.employee_id),
            shiftDate: row.shift_date,
            startedAt: row.started_at,
            endedAt: row.ended_at,
            closedLateAt: row.closed_late_at
          }))
        }
      });
      for (const item of items) {
        const local = shiftRepository.findShiftRowByDay(tenantId, localEmployee(item.employeeId), item.shiftDate);
        if (local) storeCloudShift(tenantId, item, sentAt.get(local.id) ?? local.updated_at);
      }
    })()
      .catch(() => {
        // Offline or refused: the rows stay unreported and go with the next sync cycle.
      })
      .finally(() => {
        reporting = null;
      });
  }
  return reporting;
}

/** Brings the signed-in employee's shift from the cloud (phone starts/ends, reopens). False offline. */
async function refreshFromCloud(employeeId: string): Promise<boolean> {
  try {
    // Not awaited: a change made here and not reported yet is kept over the cloud's (storeCloudShift).
    void reportPendingShifts();
    const state = await cloud<CloudState>("/state", employeeId);
    const { tenantId } = getCurrentTenant();
    if (state.current) storeCloudShift(tenantId, state.current);
    if (state.unclosed) storeCloudShift(tenantId, state.unclosed);
    return true;
  } catch {
    return false;
  }
}

function localState(employeeId: string, offline: boolean): MyShiftState {
  const { tenantId } = getCurrentTenant();
  const today = localDay();
  const current = shiftRepository.findShiftRowByDay(tenantId, employeeId, today);
  const unclosed = shiftRepository.findUnclosedShiftRow(tenantId, employeeId, today);
  return {
    enabled: true,
    required: true,
    today,
    current: current ? shiftRepository.mapShiftRow(current) : null,
    unclosed: unclosed ? shiftRepository.mapShiftRow(unclosed) : null,
    offline
  };
}

/** What App.tsx's gate polls every minute. */
export async function getMyShiftState(): Promise<MyShiftState> {
  requireSignedIn();
  const today = localDay();
  if (!shiftsEnabled() || getCurrentIsSuperAdmin()) {
    return { enabled: shiftsEnabled(), required: false, today, current: null, unclosed: null, offline: false };
  }
  const employeeId = getCurrentEmployeeId()!;
  const online = await refreshFromCloud(employeeId);
  return localState(employeeId, !online);
}

export async function startShift(): Promise<MyShiftState> {
  requireSignedIn();
  if (!shiftsEnabled()) throw new Error("Shifts aren't switched on for this business.");
  if (getCurrentIsSuperAdmin()) throw new Error("A Super Admin doesn't need to start a shift.");
  const employeeId = getCurrentEmployeeId()!;
  const online = await refreshFromCloud(employeeId);
  const state = localState(employeeId, !online);
  if (state.unclosed) throw new Error(`End your shift of ${dayLabel(state.unclosed.shiftDate)} first.`);
  if (state.current?.endedAt) {
    throw new Error(`You already ended today's shift at ${clock(state.current.endedAt)}. Only a Super Admin can reopen it.`);
  }
  if (!state.current) {
    shiftRepository.insertShiftRow({
      id: `shift_${randomUUID()}`,
      tenant_id: getCurrentTenant().tenantId,
      employee_id: employeeId,
      shift_date: state.today,
      started_at: new Date().toISOString(),
      ended_at: null,
      closed_late_at: null,
      reopened_at: null,
      reopened_by_name: null,
      start_device: "This PC",
      end_device: null,
      cloud_id: null,
      reported: 0
    });
    await reportPendingShifts();
  }
  return localState(employeeId, !online);
}

function summaryOf(row: ReturnType<typeof shiftRepository.mapShiftRow>, tenantId: string): ShiftSummary {
  const to = row.endedAt ?? new Date().toISOString();
  return {
    from: row.startedAt,
    to,
    minutes: Math.max(0, Math.floor((Date.parse(to) - Date.parse(row.startedAt)) / 60_000)),
    currency: getCurrentTenant().currency,
    ...shiftRepository.summariseShiftWindow(tenantId, row.employeeId, row.startedAt, to)
  };
}

/** The signed-in employee's own shift with its summary so far (the End Shift window). */
export function getMyShiftSummary(shiftId: string): { shift: ShiftItem; summary: ShiftSummary } {
  requireSignedIn();
  const row = shiftRepository.findShiftRow(shiftId);
  if (!row || (row.employee_id !== getCurrentEmployeeId() && !getCurrentIsSuperAdmin())) throw new Error("Shift not found");
  const shift = shiftRepository.mapShiftRow(row);
  return { shift, summary: summaryOf(shift, row.tenant_id) };
}

/** Ends the employee's own shift here (offline too). An earlier day's shift needs `finishedAt`: when
 * they actually left that day. */
export async function endShift(input: { shiftId: string; finishedAt?: string | null }): Promise<{ state: MyShiftState; shift: ShiftItem; summary: ShiftSummary }> {
  requireSignedIn();
  const employeeId = getCurrentEmployeeId()!;
  const online = await refreshFromCloud(employeeId);
  const row = shiftRepository.findShiftRow(input.shiftId);
  if (!row || row.employee_id !== employeeId) throw new Error("Shift not found");
  if (row.ended_at) throw new Error(`This shift already ended at ${clock(row.ended_at)}.`);
  const now = new Date();
  const late = row.shift_date < localDay(now);
  let endedAt = now.toISOString();
  if (late) {
    const finishedAt = input.finishedAt ? new Date(input.finishedAt) : null;
    if (!finishedAt || Number.isNaN(finishedAt.getTime())) throw new Error(`Say what time you finished on ${dayLabel(row.shift_date)}.`);
    if (finishedAt.getTime() <= Date.parse(row.started_at) || finishedAt > now || localDay(finishedAt) !== row.shift_date) {
      throw new Error(`Pick a time on ${dayLabel(row.shift_date)} after you started (${clock(row.started_at)}).`);
    }
    endedAt = finishedAt.toISOString();
  }
  if (!shiftRepository.endShiftRow(row.id, endedAt, late ? now.toISOString() : null)) throw new Error("This shift already ended.");
  await reportPendingShifts();
  const ended = shiftRepository.mapShiftRow(shiftRepository.findShiftRow(row.id)!);
  return { state: localState(employeeId, !online), shift: ended, summary: summaryOf(ended, row.tenant_id) };
}

/** Super Admins see everyone's shifts (from the cloud, with who hasn't started today); anyone else
 * their own. Offline: this PC's records only. */
export async function listShifts(query: { from?: string; to?: string } = {}): Promise<ShiftList> {
  requireSignedIn();
  const employeeId = getCurrentEmployeeId()!;
  const { tenantId } = getCurrentTenant();
  try {
    await reportPendingShifts();
    const list = await cloud<Omit<ShiftList, "offline">>("/list", employeeId, { input: query });
    return {
      today: list.today,
      items: list.items.map((item) => ({ ...item, employeeId: localEmployee(item.employeeId) })),
      notStartedToday: list.notStartedToday?.map((e) => ({ ...e, employeeId: localEmployee(e.employeeId) })) ?? null,
      offline: false
    };
  } catch (err) {
    if (!(err instanceof CloudUnreachable)) throw err;
    const today = localDay();
    const to = query.to ?? today;
    const from = query.from ?? new Date(Date.parse(`${to}T12:00:00.000Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
    const rows = shiftRepository.findShiftRowsBetween(tenantId, from, to, getCurrentIsSuperAdmin() ? null : employeeId);
    return { today, items: rows.map((row) => shiftRepository.mapShiftRow(row)), notStartedToday: null, offline: true };
  }
}

/** One shift with its summary: the cloud's (it has every device's sales) when reachable, else this PC's. */
export async function getShift(id: string): Promise<{ shift: ShiftItem; summary: ShiftSummary }> {
  requireSignedIn();
  const local = shiftRepository.findShiftRow(id);
  try {
    const detail = await cloud<{ shift: CloudShiftItem; summary: ShiftSummary }>("/get", getCurrentEmployeeId()!, { id: local?.cloud_id ?? id });
    return { shift: { ...detail.shift, employeeId: localEmployee(detail.shift.employeeId) }, summary: detail.summary };
  } catch (err) {
    if (!(err instanceof CloudUnreachable) && !local) throw err;
    return getMyShiftSummary(id);
  }
}

/** A Super Admin reopens today's shift ended by mistake. Needs the internet (the decision is the cloud's). */
export async function reopenShift(id: string): Promise<ShiftItem> {
  requireSignedIn();
  const local = shiftRepository.findShiftRow(id);
  let item: CloudShiftItem;
  try {
    item = await cloud<CloudShiftItem>("/reopen", getCurrentEmployeeId()!, { id: local?.cloud_id ?? id });
  } catch (err) {
    if (err instanceof CloudUnreachable) throw new Error("Reopening a shift needs the internet: check this PC's connection and try again.");
    throw err;
  }
  const { tenantId } = getCurrentTenant();
  const existing = shiftRepository.findShiftRowByDay(tenantId, localEmployee(item.employeeId), item.shiftDate);
  if (existing) shiftRepository.applyCloudShift(existing.id, { cloudId: item.id, ...item });
  return { ...item, employeeId: localEmployee(item.employeeId) };
}
