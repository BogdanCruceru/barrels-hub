import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AuthPrincipal, ManagerNotificationDto } from "@barrels/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResolutionVerification, resolutionVerificationPolicy } from "./RequestsPage";

const executive: AuthPrincipal = {
  displayName: "Executive Manager",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};

const notification: ManagerNotificationDto = {
  assigneeId: executive.userId,
  assigneeName: executive.displayName,
  createdAt: "2026-08-17T10:00:00.000Z",
  id: "6af928dc-2ca4-48f5-92dd-a010920c9dac",
  locationId: executive.locationIds[0]!,
  message: "Task rezolvat.",
  read: false,
  requestCode: "BH-001",
  requestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  taskCode: "BT-001",
  taskId: "0fe92e90-19c9-4117-a386-eaaae80ecad8",
  taskStatus: "RESOLVED",
  title: "Verificare proprie",
  type: "TASK_RESOLVED",
};

describe("RequestsPage resolution verification", () => {
  it("shows only Confirmă și închide for an Executive Manager's own resolved task", () => {
    expect(resolutionVerificationPolicy(notification, executive)).toEqual({
      canConfirmClose: true,
      canReopen: false,
      selfVerificationBlocked: false,
    });

    const html = renderToStaticMarkup(
      createElement(ResolutionVerification, {
        notification,
        onDecision: () => undefined,
        principal: executive,
        token: "test-token",
      }),
    );
    expect(html).toContain("Confirmă și închide");
    expect(html).not.toContain("Respinge și redeschide");
    expect(html).not.toContain("Responsabilul nu își poate verifica propria rezolvare.");
  });

  it("keeps self-verification blocked for non-Executive roles", () => {
    const locationManager: AuthPrincipal = {
      ...executive,
      roles: ["LOCATION_MANAGER"],
    };

    expect(resolutionVerificationPolicy(notification, locationManager)).toEqual({
      canConfirmClose: false,
      canReopen: false,
      selfVerificationBlocked: true,
    });
  });

  it("keeps both verification actions for a different assignee", () => {
    expect(
      resolutionVerificationPolicy(notification, {
        ...executive,
        userId: "fcb09990-2f29-46a6-861c-a0bded38d98c",
      }),
    ).toEqual({
      canConfirmClose: true,
      canReopen: true,
      selfVerificationBlocked: false,
    });
  });
});

describe("RequestsPage push navigation", () => {
  it("focuses the exact manager notification selected through inbox taskId", () => {
    const page = readFileSync(
      fileURLToPath(new URL("./RequestsPage.tsx", import.meta.url)),
      "utf8",
    );

    expect(page).toContain('focusedTaskId={searchParams.get("taskId")}');
    expect(page).toContain("notification-task-${focusedTaskId}");
    expect(page).toContain('notification.taskId === focusedTaskId ? "focused-task" : ""');
    expect(page).toContain('scrollIntoView({ behavior: "smooth", block: "center" })');
  });
});

describe("RequestsPage read-only photo integration", () => {
  it("adds the request attachment panel without upload controls", () => {
    const page = readFileSync(
      fileURLToPath(new URL("./RequestsPage.tsx", import.meta.url)),
      "utf8",
    );

    expect(page).toContain("<AttachmentPanel");
    expect(page).toContain('targetType="request"');
    expect(page).not.toContain("initiateAttachment");
    expect(page).not.toContain('type="file"');
  });
});
