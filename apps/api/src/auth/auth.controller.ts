import type { AuthPrincipal, LoginResult } from "@barrels/contracts";
import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CurrentPrincipal } from "./current-principal.decorator";
import { SessionActivation } from "./session.activation";
import { SessionService } from "./session.service";
import {
  evaluateRenewableSessionRequest,
  type HeaderValue,
  parseRefreshCookieHeader,
  renewableAuthResponseHeaders,
  serializeClearedRefreshCookie,
} from "./session-http.policy";

function stableException(status: HttpStatus, error: string): HttpException {
  return new HttpException({ error }, status);
}

function requestHeader(request: Request, name: string): HeaderValue {
  return request.headers[name.toLowerCase()] as HeaderValue;
}

function bearerToken(request: Request): string | undefined {
  const authorization = requestHeader(request, "authorization");
  if (typeof authorization !== "string") return undefined;
  const [scheme, token, extra] = authorization.split(" ");
  return scheme === "Bearer" && token && extra === undefined ? token : undefined;
}

function applyRenewableResponseHeaders(response: Response): void {
  for (const [name, value] of Object.entries(renewableAuthResponseHeaders())) {
    response.setHeader(name, value);
  }
}

type RenewableDependencyReason =
  | "login"
  | "logout"
  | "logout_all_revocation"
  | "logout_all_verification"
  | "refresh";

@Controller()
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly activation: SessionActivation,
    private readonly sessions: SessionService,
  ) {}

  @Post("auth/login")
  async login(
    @Body() input: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResult> {
    if (requestHeader(request, "x-barrels-session") === undefined) {
      return this.auth.login(input);
    }

    this.prepareRenewableRequest(request, response);
    const result = await this.auth.loginRenewable(input);
    if (result.status === "unavailable") {
      throw stableException(HttpStatus.NOT_FOUND, "renewable_sessions_unavailable");
    }
    if (result.status === "invalid") {
      throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");
    }
    if (result.status === "session_limit_reached") {
      throw stableException(HttpStatus.CONFLICT, "auth_session_limit_reached");
    }
    if (result.status === "dependency_failure") {
      this.logDependencyUnavailable("login");
      throw stableException(HttpStatus.SERVICE_UNAVAILABLE, "auth_verification_unavailable");
    }

    response.status(HttpStatus.OK);
    response.setHeader("Set-Cookie", result.refreshCookie);
    return { accessToken: result.accessToken, principal: result.principal };
  }

  @Post("auth/refresh")
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ accessToken: string }> {
    this.prepareRenewableRequest(request, response);
    const parsedCookie = parseRefreshCookieHeader(requestHeader(request, "cookie"));
    if (parsedCookie.status !== "found") {
      response.setHeader("Set-Cookie", serializeClearedRefreshCookie());
      throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");
    }

    const result = await this.auth.refreshRenewable(parsedCookie.credential.reveal());
    if (result.status === "unavailable") {
      throw stableException(HttpStatus.NOT_FOUND, "renewable_sessions_unavailable");
    }
    if (result.status === "refresh_conflict") {
      this.logger.warn({ event: "renewable_refresh_conflict", outcome: "conflict" });
      throw stableException(HttpStatus.CONFLICT, "auth_refresh_conflict");
    }
    if (result.status === "dependency_failure") {
      this.logDependencyUnavailable("refresh");
      throw stableException(HttpStatus.SERVICE_UNAVAILABLE, "auth_verification_unavailable");
    }
    if (result.status === "invalid" || result.status === "confirmed_reuse") {
      if (result.status === "confirmed_reuse") {
        this.logger.warn({ event: "renewable_refresh_reuse", outcome: "confirmed_reuse" });
      }
      response.setHeader("Set-Cookie", serializeClearedRefreshCookie());
      throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");
    }

    response.status(HttpStatus.OK);
    response.setHeader("Set-Cookie", result.refreshCookie);
    return { accessToken: result.accessToken };
  }

  @Post("auth/logout")
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.prepareRenewableRequest(request, response);
    const parsedCookie = parseRefreshCookieHeader(requestHeader(request, "cookie"));
    if (parsedCookie.status !== "found") {
      response.status(HttpStatus.NO_CONTENT);
      response.setHeader("Set-Cookie", serializeClearedRefreshCookie());
      return;
    }

    const result = await this.sessions.logoutCurrentSession(parsedCookie.credential.reveal());
    if (result.status === "dependency_failure") {
      this.logDependencyUnavailable("logout");
      throw stableException(HttpStatus.SERVICE_UNAVAILABLE, "auth_verification_unavailable");
    }
    response.status(HttpStatus.NO_CONTENT);
    response.setHeader("Set-Cookie", serializeClearedRefreshCookie());
  }

  @Post("auth/logout-all")
  async logoutAll(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.prepareRenewableRequest(request, response);
    const token = bearerToken(request);
    if (!token) throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");

    let authenticated: Awaited<ReturnType<AuthService["authenticateToken"]>>;
    try {
      authenticated = await this.auth.authenticateToken(token);
    } catch {
      this.logDependencyUnavailable("logout_all_verification");
      throw stableException(HttpStatus.SERVICE_UNAVAILABLE, "auth_verification_unavailable");
    }
    if (authenticated?.kind !== "renewable") {
      throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");
    }

    const result = await this.sessions.revokeAllUserFamilies(
      authenticated.session.userId,
      "manual_logout",
    );
    if (result.status === "dependency_failure") {
      this.logDependencyUnavailable("logout_all_revocation");
      throw stableException(HttpStatus.SERVICE_UNAVAILABLE, "auth_verification_unavailable");
    }
    if (result.status === "user_invalid") {
      throw stableException(HttpStatus.UNAUTHORIZED, "auth_invalid");
    }
    response.status(HttpStatus.NO_CONTENT);
    response.setHeader("Set-Cookie", serializeClearedRefreshCookie());
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentPrincipal() principal: AuthPrincipal): AuthPrincipal {
    return principal;
  }

  private prepareRenewableRequest(request: Request, response: Response): void {
    applyRenewableResponseHeaders(response);
    if (this.activation.mode === "disabled") {
      throw stableException(HttpStatus.NOT_FOUND, "renewable_sessions_unavailable");
    }
    const policy = evaluateRenewableSessionRequest(
      {
        contentType: requestHeader(request, "content-type"),
        method: request.method,
        origin: requestHeader(request, "origin"),
        secFetchSite: requestHeader(request, "sec-fetch-site"),
        sessionHeader: requestHeader(request, "x-barrels-session"),
      },
      this.activation,
    );
    if (policy.status === "rejected") {
      throw stableException(HttpStatus.FORBIDDEN, "request_forbidden");
    }
  }

  private logDependencyUnavailable(reason: RenewableDependencyReason): void {
    this.logger.error({
      event: "renewable_auth_dependency_unavailable",
      outcome: "dependency_failure",
      reason,
    });
  }
}
