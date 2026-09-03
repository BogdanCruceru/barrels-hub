import { HttpStatus, RequestMethod } from "@nestjs/common";
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { AdminUserMembershipsController } from "./admin-user-memberships.controller";

describe("AdminUserMembershipsController routes", () => {
  const prototype = AdminUserMembershipsController.prototype;

  it("uses the nested user membership route", () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdminUserMembershipsController)).toBe(
      "admin/users/:userId/memberships",
    );
  });

  it.each([
    ["list", prototype.list, RequestMethod.GET],
    ["create", prototype.create, RequestMethod.POST],
  ])("configures %s on the membership collection", (_name, handler, method) => {
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(method);
  });

  it.each([
    ["activate", prototype.activate, ":membershipId/activate"],
    ["deactivate", prototype.deactivate, ":membershipId/deactivate"],
  ])("configures %s as POST returning 200", (_name, handler, path) => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.OK);
  });

  it("keeps the Nest POST default of 201 for create", () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, prototype.create)).toBeUndefined();
  });
});
