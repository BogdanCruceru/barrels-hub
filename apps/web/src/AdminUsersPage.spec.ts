import { describe, expect, it } from "vitest";
import { formFromUser } from "./AdminUsersPage";
import { catalogFixture, snapshotFixture } from "./test/admin-users-fixture";

describe("Administrative account fields", () => {
  it("uses the current profile and starts the PIN replacement empty", () => {
    const user = { ...snapshotFixture(catalogFixture()), active: false, email: "fixture@example.test" };
    expect(formFromUser(user)).toEqual({
      active: false, displayName: "Utilizator Test", employeeCode: "user.test",
      email: "fixture@example.test", secret: "",
    });
  });
  it("keeps historical null contact and username fields editable", () => {
    const state = snapshotFixture(catalogFixture());
    expect(formFromUser({ ...state, employeeCode: undefined, email: undefined }))
      .toMatchObject({ employeeCode: "", email: "", secret: "" });
  });
});
