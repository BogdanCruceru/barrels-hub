import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { AdminTaskResponsibleDivisionController } from "./admin-task-responsible-division.controller";

describe("AdminTaskResponsibleDivisionController routes", () => {
  const prototype = AdminTaskResponsibleDivisionController.prototype;

  it("uses the dedicated admin task boundary", () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdminTaskResponsibleDivisionController)).toBe(
      "admin/tasks",
    );
  });

  it.each([
    ["options", prototype.options, ":taskId/responsible-division-options", RequestMethod.GET],
    ["classification", prototype.classify, ":taskId/responsible-division", RequestMethod.PATCH],
  ])("configures the %s route", (_name, handler, path, method) => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(method);
  });
});
