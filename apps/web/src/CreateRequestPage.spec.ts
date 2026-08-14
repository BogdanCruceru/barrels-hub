import { describe, expect, it } from "vitest";
import { locationLoadMessage } from "./CreateRequestPage";

describe("CreateRequest location loading", () => {
  it("always explains loading, errors, and a genuinely empty location list", () => {
    expect(locationLoadMessage(true, "", 0)).toBe("Se încarcă locațiile…");
    expect(locationLoadMessage(false, "Serviciul de locații nu este disponibil.", 0)).toBe(
      "Serviciul de locații nu este disponibil.",
    );
    expect(locationLoadMessage(false, "", 0)).toBe("Nu există locații disponibile.");
    expect(locationLoadMessage(false, "", 1)).toBeUndefined();
  });
});
