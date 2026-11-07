import { execFileSync } from "node:child_process";
import { setDefaultResultOrder } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecureContext, TLSSocket } from "node:tls";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { postgresTlsOptions } from "./database-tls";

let dir: string, ca: string, wrongCa: string, cert: Buffer, key: Buffer, wrongHostCert: Buffer, wrongHostKey: Buffer;
const openssl = process.env.BH_TLS_TEST_OPENSSL || "openssl";
beforeAll(() => {
  setDefaultResultOrder("ipv4first");
  dir = mkdtempSync(join(tmpdir(), "report-track-tls-test-"));
  const generate = (name: string) => execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-addext", "basicConstraints=critical,CA:TRUE",
    "-keyout", join(dir, `${name}.key`), "-out", join(dir, `${name}.pem`)], { stdio: "ignore" });
  generate("server"); generate("wrong");
  execFileSync(openssl, ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=wrong.example",
    "-addext", "subjectAltName=DNS:wrong.example", "-keyout", join(dir, "host.key"), "-out", join(dir, "host.csr")], { stdio: "ignore" });
  execFileSync(openssl, ["x509", "-req", "-days", "2", "-in", join(dir, "host.csr"), "-CA", join(dir, "server.pem"),
    "-CAkey", join(dir, "server.key"), "-CAcreateserial", "-copy_extensions", "copy", "-out", join(dir, "host.pem")], { stdio: "ignore" });
  ca = readFileSync(join(dir, "server.pem"), "utf8"); wrongCa = readFileSync(join(dir, "wrong.pem"), "utf8");
  cert = readFileSync(join(dir, "server.pem")); key = readFileSync(join(dir, "server.key"));
  wrongHostCert = readFileSync(join(dir, "host.pem")); wrongHostKey = readFileSync(join(dir, "host.key"));
}, 30_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

function config(pem = ca) { return new ConfigService({ DATABASE_TLS_MODE: "verify-full", DATABASE_TLS_CA_PEM: pem }); }
const url = "postgresql://localhost/synthetic_test";
describe("PostgreSQL verified TLS configuration", () => {
  it("preserves legacy defaults and rejects invalid, missing or conflicting TLS configuration", () => {
    expect(postgresTlsOptions(new ConfigService({}), url)).toEqual({});
    expect(() => postgresTlsOptions(new ConfigService({ DATABASE_TLS_MODE: "invalid" }), url)).toThrow("DATABASE_TLS_MODE_INVALID");
    expect(() => postgresTlsOptions(new ConfigService({ DATABASE_TLS_MODE: "" }), url)).toThrow("DATABASE_TLS_MODE_INVALID");
    expect(() => postgresTlsOptions(new ConfigService({ DATABASE_TLS_MODE: "verify-full" }), url)).toThrow("DATABASE_TLS_CA_REQUIRED");
    expect(() => postgresTlsOptions(config("not a certificate"), url)).toThrow("DATABASE_TLS_CA_INVALID");
    expect(() => postgresTlsOptions(config(), "postgresql://127.0.0.1/synthetic_test")).toThrow("DATABASE_TLS_URL_INVALID");
    for (const param of ["sslmode=require", "sslrootcert=other", "sslcert=other", "sslkey=other", "uselibpqcompat=true", "host=other.example"])
      expect(() => postgresTlsOptions(config(), `${url}?${param}`)).toThrow("DATABASE_TLS_URL_SSL_CONFLICT");
  });
  it("rejects a process-level attempt to disable certificate verification", () => {
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
    try { expect(() => postgresTlsOptions(config(), url)).toThrow("DATABASE_TLS_UNSAFE_PROCESS_CONFIGURATION"); }
    finally { vi.unstubAllEnvs(); }
  });
  it("rejects an expired CA", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2100-01-01T00:00:00.000Z"));
      expect(() => postgresTlsOptions(config(), url)).toThrow("DATABASE_TLS_CA_INVALID");
    } finally { vi.useRealTimers(); }
  });
});

// A loopback-only protocol fixture answers PostgreSQL's SSLRequest and then
// performs a real TLS handshake before acknowledging a synthetic startup.
async function server(encrypt: boolean, wrongHost = false): Promise<{ server: Server; port: number }> {
  const context = createSecureContext(wrongHost ? { key: wrongHostKey, cert: wrongHostCert } : { key, cert });
  const listener = createServer(socket => {
    socket.on("error", () => {});
    socket.once("data", () => {
      if (!encrypt) { socket.end("N"); return; }
      socket.write("S");
      const secure = new TLSSocket(socket, { isServer: true, secureContext: context });
      secure.on("error", () => {});
      secure.once("data", () => {
        // AuthenticationOk followed by ReadyForQuery.
        secure.write(Buffer.from([0x52,0,0,0,8,0,0,0,0,0x5a,0,0,0,5,0x49]));
      });
    });
  });
  await new Promise<void>(resolve => listener.listen(0, "127.0.0.1", resolve));
  return { server: listener, port: (listener.address() as { port: number }).port };
}
async function attempt(host: string, pem: string, encryption: boolean, wrongHost = false): Promise<void> {
  const fixture = await server(encryption, wrongHost);
  const connectionString = `postgresql://${host}:${fixture.port}/synthetic_test`;
  const pool = new Pool({ connectionString, ...postgresTlsOptions(config(pem), connectionString), connectionTimeoutMillis: 3_000 });
  try { const client = await pool.connect(); client.release(); }
  finally { await pool.end(); await new Promise<void>(resolve => fixture.server.close(() => resolve())); }
}
describe("PostgreSQL TLS handshake on loopback", () => {
  it("accepts the trusted CA and matching server name", async () => { await expect(attempt("localhost", ca, true)).resolves.toBeUndefined(); });
  it("refuses an unrelated CA", async () => { await expect(attempt("localhost", wrongCa, true)).rejects.toThrow(); });
  it("refuses the wrong server identity", async () => { await expect(attempt("localhost", ca, true, true)).rejects.toThrow(); });
  it("refuses a server that does not support TLS", async () => { await expect(attempt("localhost", ca, false)).rejects.toThrow(); });
});
