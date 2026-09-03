import { HttpStatus } from "@nestjs/common";
import { HTTP_CODE_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { AdminOrganizationController } from "./admin-organization.controller";

describe("AdminOrganizationController HTTP status codes", () => {
  const prototype = AdminOrganizationController.prototype;

  it.each([
    ["location activate", prototype.activateLocation],
    ["location deactivate", prototype.deactivateLocation],
    ["division activate", prototype.activateDivision],
    ["division deactivate", prototype.deactivateDivision],
  ])("returns 200 for %s", (_name, handler) => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.OK);
  });

  it.each([
    ["location create", prototype.createLocation],
    ["division create", prototype.createDivision],
  ])("keeps the Nest POST default of 201 for %s", (_name, handler) => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBeUndefined();
  });
});
