import { GUARDS_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PushController } from "./push.controller";

describe("PushController authentication", () => {
  it("protects every push endpoint with the JWT guard", () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, PushController) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
  });
});
