import { getCurrentIsSuperAdmin } from "@main/services/auth-service";
import { randomUUID } from "node:crypto";
import { dateTableAsBootSeed } from "@main/database/boot-seed";
import * as employeeRepository from "@main/database/repositories/employee-repository";
import * as locationRepository from "@main/database/repositories/location-repository";
import * as roleRepository from "@main/database/repositories/role-repository";
import { hashSecret } from "@main/lib/password-hash";
import {
  getCurrentBranchScope,
  getCurrentEmployeeId,
  requirePermission
} from "@main/services/auth-service";
import {
  deleteManagedEmployeePhoto,
  finalizeEmployeePhotoPath
} from "@main/services/image-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import {
  employeeCreateSchema,
  employeeUpdateSchema,
  type EmployeeCreateInput
} from "@shared/schemas/employee";
import type { Employee, EmployeeListItem, EmployeeStatus } from "@shared/types/employee";

const DEFAULT_SYSTEM_EMPLOYEE_CODE = "SYSTEM";
/** Bootstrap-only PIN for the seeded "System" account — change it as soon as real login is set up. */
const DEFAULT_SYSTEM_PIN = "000000";

function assertRoleBelongsToTenant(roleId: string | null, tenantId: string): void {
  if (!roleId) return;
  const row = roleRepository.findRoleRowById(roleId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Selected role was not found");
  }
}

function assertBranchBelongsToTenant(branchId: string | null, tenantId: string): void {
  if (!branchId) return;
  const row = locationRepository.findLocationRowById(branchId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Selected branch was not found");
  }
}

/** A branch-scoped caller (i.e. not Super Admin) can only ever assign an employee to their own
 * branch — never a different one, and never "no branch" (which grants cross-storefront visibility). */
function assertBranchAssignmentAllowed(branchId: string | null, branchScope: string | null): void {
  if (!branchScope) return;
  if (branchId !== branchScope) {
    throw new Error("You can only assign employees to your own branch");
  }
}

function assertUniqueFields(
  tenantId: string,
  fields: { employeeCode: string; username: string | null },
  excludeId?: string
): void {
  if (employeeRepository.findEmployeeByCodeRow(tenantId, fields.employeeCode, excludeId)) {
    throw new Error(`Employee code "${fields.employeeCode}" is already in use`);
  }
  if (
    fields.username &&
    employeeRepository.findEmployeeByUsernameRow(tenantId, fields.username, excludeId)
  ) {
    throw new Error(`Username "${fields.username}" is already in use`);
  }
}

/** Shared by the public (permission-gated) createEmployee and the unguarded bootstrap seed path. */
function createEmployeeInternal(
  parsed: EmployeeCreateInput,
  tenantId: string,
  createdBy: string | null
): Employee {
  assertRoleBelongsToTenant(parsed.roleId, tenantId);
  assertBranchBelongsToTenant(parsed.branchId, tenantId);
  assertUniqueFields(tenantId, parsed);

  const pinHash = hashSecret(parsed.pin);
  const passwordHash = parsed.password ? hashSecret(parsed.password) : null;
  const employeeId = `employee_${randomUUID()}`;
  // Client request: rename the picked photo (still under its random pickAndStore filename — the
  // picker runs before this employee has an id yet) to be named after this employee's own id — see
  // finalizeEmployeePhotoPath's own doc comment for why.
  const finalizedPhotoPath = finalizeEmployeePhotoPath(parsed.photoPath, employeeId);

  const row = employeeRepository.insertEmployeeRow({
    ...parsed,
    photoPath: finalizedPhotoPath,
    id: employeeId,
    tenantId,
    pinHash,
    passwordHash,
    createdBy
  });
  return employeeRepository.mapEmployeeRow(row);
}

/**
 * Seeds a single "System" employee (Super Admin role, PIN 000000) the first time this tenant has no
 * employees at all, so there's always a known way to sign in once the login flow exists. Called
 * once from app bootstrap, before anyone is signed in — it must not go through the permission-gated
 * createEmployee(), since nobody can hold a permission before an employee (and a session) exists.
 */
export function ensureDefaultSystemEmployee(tenantId: string): void {
  const hasAnyEmployee = employeeRepository.findAllEmployeeRows(tenantId, null).length > 0;
  if (hasAnyEmployee) return;

  const superAdminRoleRow = roleRepository
    .findAllRoleRows(tenantId)
    .find((role) => role.role_name === "Super Admin");

  const parsed = employeeCreateSchema.parse({
    employeeCode: DEFAULT_SYSTEM_EMPLOYEE_CODE,
    firstName: "System",
    middleName: null,
    lastName: "Administrator",
    gender: null,
    dateOfBirth: null,
    phone: null,
    alternativePhone: null,
    email: null,
    branchId: null,
    department: null,
    jobTitle: "System Administrator",
    hireDate: null,
    roleId: superAdminRoleRow?.id ?? null,
    username: "system",
    status: "active",
    pin: DEFAULT_SYSTEM_PIN,
    confirmPin: DEFAULT_SYSTEM_PIN,
    password: null
  });

  createEmployeeInternal(parsed, tenantId, null);
  dateTableAsBootSeed("employees", tenantId);

  console.log(
    `[Blue Ledger] Seeded default "System" employee (code ${DEFAULT_SYSTEM_EMPLOYEE_CODE}, PIN ${DEFAULT_SYSTEM_PIN}). Change this once real login is in place.`
  );
}

export function listEmployees(): EmployeeListItem[] {
  requirePermission("employees", "view");
  const { tenantId } = getCurrentTenant();
  // A Super Admin sees every employee, whatever branch they are on themselves.
  const locationId = getCurrentIsSuperAdmin() ? null : getCurrentBranchScope();
  return employeeRepository
    .findAllEmployeeRows(tenantId, locationId)
    .map(employeeRepository.mapEmployeeListRow);
}

/** A narrower read path for the Salaries "Process Salary" employee picker — gated by the ability to
 * process payroll rather than full employee management, so a Manager who can run payroll but isn't
 * granted HR administration can still pick who to pay. */
export function listEmployeesForSalaryPicker(): EmployeeListItem[] {
  requirePermission("salaries", "create");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  return employeeRepository
    .findAllEmployeeRows(tenantId, locationId)
    .map(employeeRepository.mapEmployeeListRow);
}

export function getEmployee(id: string): Employee {
  requirePermission("employees", "view");
  const row = employeeRepository.findEmployeeRowById(id);
  if (!row) {
    throw new Error("Employee not found");
  }
  return employeeRepository.mapEmployeeRow(row);
}

export function createEmployee(input: unknown): Employee {
  requirePermission("employees", "create");
  const parsed = employeeCreateSchema.parse(input);
  if (parsed.afterSalesCrud && !getCurrentIsSuperAdmin())
    throw new Error("Only a Super Admin can grant After Sales CRUD");
  assertBranchAssignmentAllowed(parsed.branchId, getCurrentIsSuperAdmin() ? null : getCurrentBranchScope());
  const { tenantId } = getCurrentTenant();
  return createEmployeeInternal(parsed, tenantId, getCurrentEmployeeId());
}

export function updateEmployee(id: string, input: unknown): Employee {
  requirePermission("employees", "edit");
  const parsed = employeeUpdateSchema.parse(input);
  const existing = employeeRepository.findEmployeeRowById(id);
  if (!existing) {
    throw new Error("Employee not found");
  }

  if (
    parsed.afterSalesCrud !== undefined &&
    parsed.afterSalesCrud !== Boolean(existing.after_sales_crud) &&
    !getCurrentIsSuperAdmin()
  )
    throw new Error("Only a Super Admin can change After Sales CRUD");
  const { tenantId } = getCurrentTenant();
  assertRoleBelongsToTenant(parsed.roleId, tenantId);
  assertBranchBelongsToTenant(parsed.branchId, tenantId);
  assertBranchAssignmentAllowed(parsed.branchId, getCurrentIsSuperAdmin() ? null : getCurrentBranchScope());
  assertUniqueFields(tenantId, parsed, id);

  const pinHash = parsed.pin ? hashSecret(parsed.pin) : existing.pin_hash;
  const passwordHash = parsed.password ? hashSecret(parsed.password) : existing.password_hash;

  // Same rename-to-id treatment as createEmployeeInternal — see finalizeEmployeePhotoPath's own
  // doc comment.
  const finalizedPhotoPath = finalizeEmployeePhotoPath(parsed.photoPath, id);

  const row = employeeRepository.updateEmployeeRow(id, {
    ...parsed,
    photoPath: finalizedPhotoPath,
    pinHash,
    passwordHash
  });

  if (existing.photo_path && existing.photo_path !== finalizedPhotoPath) {
    deleteManagedEmployeePhoto(existing.photo_path);
  }

  return employeeRepository.mapEmployeeRow(row);
}

export function setEmployeeStatus(id: string, status: EmployeeStatus): Employee {
  requirePermission("employees", "edit");
  const row = employeeRepository.setEmployeeStatusRow(id, status);
  return employeeRepository.mapEmployeeRow(row);
}

export function deleteEmployee(id: string): { id: string } {
  requirePermission("employees", "delete");
  const existing = employeeRepository.findEmployeeRowById(id);
  if (!existing) {
    throw new Error("Employee not found");
  }
  // Cloud sync has no delete propagation — an employee already synced would leave a stale copy on
  // the cloud/other devices forever if hard-deleted here. Setting status to Inactive already
  // achieves "this person can no longer log in" without losing the historical link from their past
  // sales/salary records.
  if (existing.sync_status !== "pending") {
    throw new Error(
      "This employee has already synced to the cloud — set their status to Inactive instead of deleting them."
    );
  }
  employeeRepository.deleteEmployeeRow(id);
  deleteManagedEmployeePhoto(existing.photo_path);
  return { id };
}
