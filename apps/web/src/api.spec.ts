import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  cancelAttachment,
  createRequest,
  decideRequestReview,
  decideTaskResumePlan,
  finalizeAttachment,
  getAttachmentDownload,
  getManagerNotificationSummary,
  getTaskResumePlan,
  getTaskSourceReportAttachmentDownload,
  getTaskSummary,
  initiateRequestAttachment,
  initiateTaskAttachment,
  listLocations,
  listRequestAttachments,
  listTaskBlockageHistory,
  listTaskSourceReportAttachments,
  login,
  loginRenewable,
  logoutRenewable,
  refreshRenewable,
  setTokenRenewalHandler,
  setUnauthorizedHandler,
  takeRequestForReview,
} from "./api";
import {
  disableAttachmentFeatureIfUnavailable,
  getAttachmentFeatureAvailability,
  isAttachmentsUnavailable,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachments/attachment-feature-state";
import {
  type AuthStorage,
  clearStoredAuthSession,
  principalKey,
  saveStoredAuthSession,
  tokenKey,
} from "./auth-session";

class MemoryStorage implements AuthStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({ error: "auth_invalid", message: "Sesiunea nu este validă." }),
    {
      headers: { "Content-Type": "application/json" },
      status: 401,
    },
  );
}

afterEach(() => {
  setTokenRenewalHandler(undefined);
  setUnauthorizedHandler(undefined);
  resetAttachmentFeatureAvailabilityForTests();
  vi.unstubAllGlobals();
});

describe("global API 401 handling", () => {
  it("invalidates the stored frontend session after an authenticated 401", async () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, {
      principal: {
        displayName: "Staff Barrels Pub",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
      token: "expired-token",
    });
    const invalidate = vi.fn(() => clearStoredAuthSession(storage));
    setUnauthorizedHandler(invalidate);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(unauthorizedResponse()));

    await expect(listLocations("expired-token")).rejects.toThrow("Sesiunea nu este validă.");
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith("expired-token");
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("handles concurrent polling 401 responses once for the same token", async () => {
    const invalidate = vi.fn();
    let currentToken: string | null = "expired-token";
    setUnauthorizedHandler((rejectedToken) => {
      if (rejectedToken !== currentToken) return;
      currentToken = null;
      invalidate();
    });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(unauthorizedResponse()));
    vi.stubGlobal("fetch", fetchMock);

    const results = await Promise.allSettled([
      getTaskSummary("expired-token"),
      getManagerNotificationSummary("expired-token"),
    ]);

    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("does not invalidate on an authenticated network failure", async () => {
    const invalidate = vi.fn();
    setUnauthorizedHandler(invalidate);
    const networkError = new TypeError("Failed to fetch");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(networkError));

    await expect(listLocations("current-token")).rejects.toBe(networkError);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each([
    [401, { message: "Proxy unauthorized" }],
    [403, { message: "Forbidden" }],
    [503, { error: "auth_verification_unavailable" }],
  ])("does not invalidate for HTTP %s without the auth_invalid contract", async (status, body) => {
    const invalidate = vi.fn();
    setUnauthorizedHandler(invalidate);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(body), {
          headers: { "Content-Type": "application/json" },
          status,
        }),
      ),
    );

    await expect(listLocations("current-token")).rejects.toBeInstanceOf(ApiError);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("lets the session owner ignore a delayed auth_invalid response for an old token", async () => {
    let resolveOldRequest: ((response: Response) => void) | undefined;
    const response = new Promise<Response>((resolve) => {
      resolveOldRequest = resolve;
    });
    const clearCurrentSession = vi.fn();
    let currentToken = "old-token";
    setUnauthorizedHandler((rejectedToken) => {
      if (rejectedToken === currentToken) clearCurrentSession();
    });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(response));

    const oldRequest = listLocations("old-token");
    currentToken = "new-token";
    resolveOldRequest?.(unauthorizedResponse());

    await expect(oldRequest).rejects.toMatchObject({
      stableCode: "auth_invalid",
      status: 401,
    });
    expect(clearCurrentSession).not.toHaveBeenCalled();
  });
});

describe("login API contract", () => {
  it("sends only username and PIN", async () => {
    const result = {
      accessToken: "test-token",
      principal: {
        displayName: "Staff Barrels Pub",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(result), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(login({ pin: "2468", username: "staff.pub" })).resolves.toEqual(result);
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({ pin: "2468", username: "staff.pub" });
  });
});

describe("dormant renewable auth API contract", () => {
  it("uses only the marked same-origin credentialed login contract", async () => {
    const result = {
      accessToken: "renewable-token",
      principal: {
        displayName: "Staff Barrels Pub",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(result), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await loginRenewable({ pin: "2468", username: "staff.pub" });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({
        body: JSON.stringify({ pin: "2468", username: "staff.pub" }),
        credentials: "include",
        method: "POST",
      }),
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers)).toEqual(
      new Headers({
        "Content-Type": "application/json",
        "X-Barrels-Session": "renewable-v1",
      }),
    );
  });

  it("sends exact JSON POST refresh and logout requests and accepts 204", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: "fresh-token" }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshRenewable()).resolves.toEqual({ accessToken: "fresh-token" });
    await expect(logoutRenewable()).resolves.toBeUndefined();

    for (const [url, options] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(url).toMatch(/^\/api\/v1\/auth\/(refresh|logout)$/u);
      expect(options).toMatchObject({ body: "{}", credentials: "include", method: "POST" });
      expect(new Headers(options.headers).get("X-Barrels-Session")).toBe("renewable-v1");
      expect(new Headers(options.headers).get("Content-Type")).toBe("application/json");
    }
  });

  it("retries one authenticated request with the renewed bearer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(unauthorizedResponse())
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "location-1", code: "PUB", name: "Pub" }]), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      );
    const renew = vi.fn().mockResolvedValue("fresh-token");
    setTokenRenewalHandler(renew);
    vi.stubGlobal("fetch", fetchMock);

    await expect(listLocations("expired-token")).resolves.toHaveLength(1);

    expect(renew).toHaveBeenCalledWith("expired-token");
    const retryOptions = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(retryOptions.headers).get("Authorization")).toBe("Bearer fresh-token");
  });
});

describe("request review API", () => {
  it("posts the takeover without a body or exposing authorization in the URL", async () => {
    const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
    const response = {
      code: "BH-2026-0001",
      createdAt: "2026-08-24T00:00:00.000Z",
      description: "Synthetic approval",
      id: requestId,
      kind: "APPROVAL_REQUEST",
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      requestedDecision: "Synthetic decision",
      status: "IN_REVIEW",
      title: "Synthetic approval",
      updatedAt: "2026-08-24T00:01:00.000Z",
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(takeRequestForReview("test-token", requestId)).resolves.toEqual(response);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3000/api/v1/requests/${requestId}/take-for-review`,
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options).toMatchObject({ method: "POST" });
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("test-token");
  });

  it("posts a typed final review decision without exposing authorization in the URL", async () => {
    const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
    const response = {
      code: "BH-2026-0001",
      createdAt: "2026-08-24T00:00:00.000Z",
      description: "Synthetic approval",
      id: requestId,
      kind: "APPROVAL_REQUEST",
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      requestedDecision: "Synthetic decision",
      status: "APPROVED",
      title: "Synthetic approval",
      updatedAt: "2026-08-24T00:01:00.000Z",
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      decideRequestReview("test-token", requestId, { action: "APPROVE" }),
    ).resolves.toEqual(response);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3000/api/v1/requests/${requestId}/review-decision`,
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options).toMatchObject({ method: "POST" });
    expect(JSON.parse(String(options.body))).toEqual({ action: "APPROVE" });
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("test-token");
  });
});

describe("typed API errors", () => {
  it("preserves HTTP status and a safe stable backend error code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "attachments_unavailable" }), {
          headers: { "Content-Type": "application/json" },
          status: 503,
        }),
      ),
    );

    const result = listRequestAttachments("test-token", "84f652d3-12c0-4e31-8373-1a4785fb58ef");
    await expect(result).rejects.toMatchObject({
      message: "Cererea a eșuat.",
      stableCode: "attachments_unavailable",
      status: 503,
    });
    await result.catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
  });

  it("keeps existing message-based error behavior", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Serviciul nu este disponibil." }), {
          headers: { "Content-Type": "application/json" },
          status: 503,
        }),
      ),
    );

    await expect(listLocations("test-token")).rejects.toThrow("Serviciul nu este disponibil.");
  });

  it("turns a malformed non-JSON HTTP body into a safe typed error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("provider-internal-response-must-not-leak", {
          headers: { "Content-Type": "text/plain" },
          status: 502,
        }),
      ),
    );

    const result = listRequestAttachments("test-token", "84f652d3-12c0-4e31-8373-1a4785fb58ef");
    await expect(result).rejects.toMatchObject({
      message: "Cererea a eșuat.",
      stableCode: undefined,
      status: 502,
    });
    await expect(result).rejects.not.toThrow("provider-internal-response-must-not-leak");
  });

  it("keeps a network failure distinguishable and does not disable attachments", async () => {
    const networkError = new TypeError("Failed to fetch");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(networkError));

    const result = listRequestAttachments("test-token", "84f652d3-12c0-4e31-8373-1a4785fb58ef");
    await expect(result).rejects.toBe(networkError);
    expect(isAttachmentsUnavailable(networkError)).toBe(false);
    expect(disableAttachmentFeatureIfUnavailable(networkError)).toBe(false);
    expect(getAttachmentFeatureAvailability()).toBe("unknown");
  });
});

describe("read-only attachment API", () => {
  it("obtains a signed download instruction only from the authenticated Barrel Hub API", async () => {
    const response = {
      expiresInSeconds: 60 as const,
      url: "https://storage.example/synthetic-signed-download",
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getAttachmentDownload("test-token", "c87592a5-89d1-4dc4-bdf2-015fa46c249a"),
    ).resolves.toEqual(response);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://localhost:3000/api/v1/attachments/c87592a5-89d1-4dc4-bdf2-015fa46c249a/download",
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("storage.example");
  });

  it("uses only the authenticated task-scoped source-report list and download routes", async () => {
    const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
    const attachmentId = "c87592a5-89d1-4dc4-bdf2-015fa46c249a";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            expiresInSeconds: 60,
            url: "https://storage.example/source-report-signed-download",
          }),
          { headers: { "Content-Type": "application/json" }, status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await listTaskSourceReportAttachments("test-token", taskId);
    await getTaskSourceReportAttachmentDownload("test-token", taskId, attachmentId);

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `http://localhost:3000/api/v1/attachments/tasks/${taskId}/source-report`,
      `http://localhost:3000/api/v1/attachments/tasks/${taskId}/source-report/${attachmentId}/download`,
    ]);
    for (const call of fetchMock.mock.calls) {
      expect(new Headers((call[1] as RequestInit).headers).get("Authorization")).toBe(
        "Bearer test-token",
      );
      expect(String(call[0])).not.toContain("storage.example");
    }
  });

  it("uses the narrow authenticated task blockage-history route", async () => {
    const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await listTaskBlockageHistory("test-token", taskId);

    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/requests/tasks/${taskId}/blockage-history`,
      expect.any(Object),
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
  });
});

describe("request attachment write API", () => {
  it("uses the exact authenticated initiate, finalize, and cancel contracts", async () => {
    const attachment = {
      createdAt: "2026-08-23T00:00:00.000Z",
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 4,
      id: "c87592a5-89d1-4dc4-bdf2-015fa46c249a",
      role: "REPORT",
      status: "INITIATED",
      updatedAt: "2026-08-23T00:00:00.000Z",
      uploadedByUserId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      workRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
    } as const;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            attachment,
            upload: {
              expiresInSeconds: 600,
              method: "PUT",
              url: "https://storage.invalid/signed",
            },
          }),
          { headers: { "Content-Type": "application/json" }, status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...attachment, status: "UPLOADED" }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...attachment, status: "CANCELLED" }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const input = {
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 4,
      idempotencyKey: "stable-client-key",
    };
    await initiateRequestAttachment("test-token", attachment.workRequestId, input);
    await finalizeAttachment("test-token", attachment.id);
    await cancelAttachment("test-token", attachment.id);

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `http://localhost:3000/api/v1/attachments/requests/${attachment.workRequestId}/initiate`,
      `http://localhost:3000/api/v1/attachments/${attachment.id}/finalize`,
      `http://localhost:3000/api/v1/attachments/${attachment.id}/cancel`,
    ]);
    const initiateOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(initiateOptions.method).toBe("POST");
    expect(JSON.parse(String(initiateOptions.body))).toEqual(input);
    expect(new Headers(initiateOptions.headers).get("Authorization")).toBe("Bearer test-token");
    expect(new Headers(initiateOptions.headers).has("Idempotency-Key")).toBe(false);
  });
});

describe("request creation API", () => {
  it("uses the caller-provided stable idempotency key", async () => {
    const response = {
      code: "BR-TEST-001",
      createdAt: "2026-08-25T00:00:00.000Z",
      description: "Synthetic request",
      id: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
      kind: "SUGGESTION",
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      status: "SUBMITTED",
      title: "Synthetic suggestion",
      updatedAt: "2026-08-25T00:00:00.000Z",
    } as const;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { "Content-Type": "application/json" },
        status: 201,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await createRequest(
      "test-token",
      {
        description: response.description,
        expectedBenefit: "Synthetic benefit",
        kind: response.kind,
        locationId: response.locationId,
        title: response.title,
      },
      "stable-request-create-key",
    );

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Idempotency-Key")).toBe("stable-request-create-key");
  });
});

describe("task attachment write API", () => {
  it("sends the authenticated task initiate contract with role PROGRESS", async () => {
    const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
    const response = {
      attachment: {
        createdAt: "2026-08-23T00:00:00.000Z",
        declaredMimeType: "image/jpeg",
        declaredSizeBytes: 4,
        id: "c87592a5-89d1-4dc4-bdf2-015fa46c249a",
        role: "PROGRESS",
        status: "INITIATED",
        taskId,
        updatedAt: "2026-08-23T00:00:00.000Z",
        uploadedByUserId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
      upload: {
        expiresInSeconds: 600,
        method: "PUT",
        url: "https://storage.invalid/signed",
      },
    } as const;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { "Content-Type": "application/json" },
        status: 201,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const input = {
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 4,
      idempotencyKey: "stable-task-client-key",
      role: "PROGRESS" as const,
    };

    await expect(initiateTaskAttachment("test-token", taskId, input)).resolves.toEqual(response);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3000/api/v1/attachments/tasks/${taskId}/initiate`,
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.method).toBe("POST");
    expect(JSON.parse(String(options.body))).toEqual(input);
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
  });
});

describe("resume-plan API", () => {
  it("uses the dedicated read and decision routes with the exact body", async () => {
    const taskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
    const notificationId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
    const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
    const expectedTaskUpdatedAt = "2026-08-29T10:00:00.000Z";
    const dueAt = "2026-09-01T10:00:00.000Z";
    const task = {
      assigneeId,
      assigneeName: "Executant",
      code: "BT-001",
      createdAt: expectedTaskUpdatedAt,
      description: "Test",
      dueAt,
      id: taskId,
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      sourceRequestCode: "BH-001",
      sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
      status: "IN_PROGRESS",
      title: "Task",
      updatedAt: expectedTaskUpdatedAt,
    } as const;
    const resumePlan = {
      canDecide: true,
      resumeNotificationId: notificationId,
      snapshot: {
        assigneeId,
        assigneeName: "Executant",
        dueAt,
        resumedAt: expectedTaskUpdatedAt,
        taskUpdatedAt: expectedTaskUpdatedAt,
      },
      state: "AWAITING",
    } as const;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(resumePlan), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ resumePlan: { ...resumePlan, state: "CONFIRMED" }, task }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await getTaskResumePlan("test-token", taskId);
    const input = {
      assigneeId,
      dueAt,
      expectedTaskUpdatedAt,
      resumeNotificationId: notificationId,
    };
    await decideTaskResumePlan("test-token", taskId, input);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3000/api/v1/requests/tasks/${taskId}/resume-plan`,
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `http://localhost:3000/api/v1/requests/tasks/${taskId}/resume-plan/decision`,
    );
    const options = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(options.method).toBe("POST");
    expect(JSON.parse(String(options.body))).toEqual(input);
  });
});
