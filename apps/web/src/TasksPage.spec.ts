import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("TasksPage task photo integration", () => {
  it("groups task attachments and gates distinct PROGRESS and RESOLUTION uploaders", () => {
    const page = readFileSync(fileURLToPath(new URL("./TasksPage.tsx", import.meta.url)), "utf8");

    expect(page).toContain("<AttachmentPanel");
    expect(page).toContain("groupByRole");
    expect(page).toContain('targetType="task"');
    expect(page).toContain('perform({ action: "RESOLVE", note: resolutionNotes })');
    expect(page).toContain('perform({ action: "BLOCK", note: blockReason })');
    expect(page).not.toContain("initiateAttachment");
    expect(page).not.toContain('type="file"');
    expect(page).toContain("canUploadProgressForTask");
    expect(page).toContain("canUploadResolutionForTask");
    expect(page).toContain("allowTaskProgressUpload");
    expect(page).toContain("allowTaskResolutionUpload");
  });
});
