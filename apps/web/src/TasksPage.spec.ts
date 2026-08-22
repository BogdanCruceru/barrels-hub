import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("TasksPage read-only photo integration", () => {
  it("groups task attachments without changing lifecycle actions or adding upload controls", () => {
    const page = readFileSync(fileURLToPath(new URL("./TasksPage.tsx", import.meta.url)), "utf8");

    expect(page).toContain("<AttachmentPanel");
    expect(page).toContain("groupByRole");
    expect(page).toContain('targetType="task"');
    expect(page).toContain('perform({ action: "RESOLVE", note: resolutionNotes })');
    expect(page).toContain('perform({ action: "BLOCK", note: blockReason })');
    expect(page).not.toContain("initiateAttachment");
    expect(page).not.toContain('type="file"');
  });
});
