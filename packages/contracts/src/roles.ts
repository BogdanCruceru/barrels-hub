export const roleCodes = [
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
  "STAFF",
  "CASHIER",
  "WAREHOUSE_STAFF",
  "ACCOUNTING",
  "TECHNICAL",
  "MARKETING",
  "EXTERNAL_PARTNER",
] as const;
export type RoleCode = (typeof roleCodes)[number];
