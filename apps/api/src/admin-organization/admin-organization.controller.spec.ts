import { HttpStatus, RequestMethod } from "@nestjs/common";
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { AdminOrganizationController } from "./admin-organization.controller";

describe("AdminOrganizationController HTTP status codes", () => {
  const prototype = AdminOrganizationController.prototype;

  it.each([
    ["location activate", prototype.activateLocation],
    ["location deactivate", prototype.deactivateLocation],
    ["division activate", prototype.activateDivision],
    ["division deactivate", prototype.deactivateDivision],
    ["location-division activate", prototype.activateLocationDivision],
    ["location-division deactivate", prototype.deactivateLocationDivision],
  ])("returns 200 for %s", (_name, handler) => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.OK);
  });

  it.each([
    ["location create", prototype.createLocation],
    ["division create", prototype.createDivision],
    ["location-division create", prototype.createLocationDivision],
  ])("keeps the Nest POST default of 201 for %s", (_name, handler) => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBeUndefined();
  });

  it.each([
    ["list", prototype.listLocationDivisions, "location-divisions", RequestMethod.GET],
    ["create", prototype.createLocationDivision, "location-divisions", RequestMethod.POST],
    [
      "activate",
      prototype.activateLocationDivision,
      "location-divisions/:id/activate",
      RequestMethod.POST,
    ],
    [
      "deactivate",
      prototype.deactivateLocationDivision,
      "location-divisions/:id/deactivate",
      RequestMethod.POST,
    ],
  ])("configures the location-division %s route", (_name, handler, path, method) => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(method);
  });
});
