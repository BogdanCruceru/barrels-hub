import type { AdminUserDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import {
  adminUserFieldCopy,
  adminUserPinInputType,
  buildAdminUserCardPresentation,
  buildAdminUserRows,
  formFromUser,
  replaceAdminUserInPlace,
} from "./AdminUsersPage";

const users: AdminUserDto[] = [
  {
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Division Manager",
    employeeCode: "division.manager",
    id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    roles: ["DIVISION_MANAGER"],
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Location Manager",
    employeeCode: "location.manager",
    id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    roles: ["LOCATION_MANAGER"],
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Staff Barrels Pub",
    employeeCode: "staff.pub",
    id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    roles: ["STAFF"],
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("AdminUsersPage inline editing model", () => {
  it("keeps all N users visible when one enters editing", () => {
    expect(buildAdminUserRows(users, users[0]?.id)).toHaveLength(users.length);
  });

  it("marks the editor for exactly the selected user", () => {
    const rows = buildAdminUserRows(users, users[1]?.id);

    expect(rows.filter((row) => row.editing)).toMatchObject([
      { user: { id: users[1]?.id, displayName: "Location Manager" } },
    ]);
  });

  it("keeps the saved user in the same list position", () => {
    const saved = {
      ...users[0]!,
      displayName: "Division Manager actualizat",
      updatedAt: "2026-08-14T12:00:00.000Z",
    };
    const updated = replaceAdminUserInPlace(users, saved);

    expect(updated).toHaveLength(users.length);
    expect(updated[0]).toEqual(saved);
    expect(updated.map((user) => user.id)).toEqual(users.map((user) => user.id));
  });

  it("keeps every user visible after Cancel closes editing", () => {
    const rows = buildAdminUserRows(users, undefined);

    expect(rows).toHaveLength(users.length);
    expect(rows.some((row) => row.editing)).toBe(false);
  });

  it("switches editing from user A to user B without hiding either", () => {
    const firstRows = buildAdminUserRows(users, users[0]?.id);
    const secondRows = buildAdminUserRows(users, users[1]?.id);

    expect(firstRows.map((row) => row.user.id)).toEqual(users.map((user) => user.id));
    expect(secondRows.map((row) => row.user.id)).toEqual(users.map((user) => user.id));
    expect(secondRows.find((row) => row.user.id === users[0]?.id)?.editing).toBe(false);
    expect(secondRows.find((row) => row.user.id === users[1]?.id)?.editing).toBe(true);
  });

  it("does not change the original list order while selecting an editor", () => {
    expect(buildAdminUserRows(users, users[2]?.id).map((row) => row.user.displayName)).toEqual(
      users.map((user) => user.displayName),
    );
  });
});

describe("AdminUsersPage card presentation", () => {
  it("keeps Edit access and does not expose a deactivate card action", () => {
    expect(buildAdminUserCardPresentation(users[0]!).actions).toEqual(["EDIT_ACCESS"]);
  });

  it("shows the user's name and role label in the card summary", () => {
    expect(buildAdminUserCardPresentation(users[0]!)).toMatchObject({
      displayName: "Division Manager",
      roleText: "Division Manager",
    });
  });

  it("does not expose the email in the card presentation", () => {
    const presentation = buildAdminUserCardPresentation({
      ...users[0]!,
      email: "division.manager@example.test",
    });

    expect(presentation).not.toHaveProperty("email");
    expect(Object.values(presentation)).not.toContain("division.manager@example.test");
  });

  it("shows multiple roles without inventing a primary role", () => {
    expect(
      buildAdminUserCardPresentation({
        ...users[0]!,
        roles: ["DIVISION_MANAGER", "ACCOUNTING"],
      }).roleText,
    ).toBe("Division Manager · Contabilitate");
  });
});

describe("AdminUsersPage username and PIN editor", () => {
  it("uses Nume utilizator instead of Cod angajat", () => {
    expect(adminUserFieldCopy.usernameLabel).toBe("Nume utilizator");
    expect(Object.values(adminUserFieldCopy)).not.toContain("Cod angajat");
  });

  it("masks the new PIN by default and supports Show/Hide", () => {
    expect(adminUserPinInputType(false)).toBe("password");
    expect(adminUserPinInputType(true)).toBe("text");
  });

  it("does not load the current credential into the inline editor", () => {
    expect(formFromUser(users[0]!).secret).toBe("");
  });

  it("explains PIN preservation and the future contact-only email", () => {
    expect(adminUserFieldCopy.pinHelp).toBe("Lasă gol pentru a păstra PIN-ul actual.");
    expect(adminUserFieldCopy.emailHelp).toBe(
      "Nu este folosită pentru autentificare în noul sistem.",
    );
  });
});
