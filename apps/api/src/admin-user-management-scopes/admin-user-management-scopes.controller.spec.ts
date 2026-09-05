import { HttpStatus, RequestMethod } from "@nestjs/common";
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/auth.guard";
import { describe, expect, it } from "vitest";
import { AdminUserManagementScopesController } from "./admin-user-management-scopes.controller";

describe("AdminUserManagementScopesController routes", () => {
  const prototype = AdminUserManagementScopesController.prototype;

  it("requires authentication and exposes no DELETE handler", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminUserManagementScopesController)).toContain(
      JwtAuthGuard,
    );
    for (const key of Object.getOwnPropertyNames(prototype).filter(
      (name) => name !== "constructor",
    )) {
      expect(
        Reflect.getMetadata(METHOD_METADATA, prototype[key as keyof typeof prototype]),
      ).not.toBe(RequestMethod.DELETE);
    }
  });

  it("uses the nested user management scope route", () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdminUserManagementScopesController)).toBe(
      "admin/users/:userId/management-scopes",
    );
  });

  it.each([
    ["list", prototype.list, RequestMethod.GET],
    ["create", prototype.create, RequestMethod.POST],
  ])("configures %s on the management scope collection", (_name, handler, method) => {
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(method);
  });

  it.each([
    ["activate", prototype.activate, ":scopeId/activate"],
    ["deactivate", prototype.deactivate, ":scopeId/deactivate"],
  ])("configures %s as POST returning 200", (_name, handler, path) => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.OK);
  });

  it("keeps the Nest POST default of 201 for create", () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, prototype.create)).toBeUndefined();
  });
});
