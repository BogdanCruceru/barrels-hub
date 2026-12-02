"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { LocalPgPipe } = require("./local-pg.cjs");
const { check, sha256, regular, safeDirectory, publish, readyId } = require("./local-files.cjs");

const app = createRequire(path.join(__dirname, "../../apps/api/package.json"));
const repository = path.resolve(__dirname, "../..");
const root = path.resolve(repository, "../release-recovery-phase2-lab");
const project = "barrelhub-recovery-phase2-lab";
const network = project + "_isolated";
const pgImage = "sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929";
const objectImage = "sha256:14cea493d9a34af32f524e538b8346cf79f3321eff8e708c1e2960462bd8936e";
const codecImage = "sha256:d5424e9f4d0c21d63991c3f3dd77881f23f722c3a212452a61bc91924b79e8c8";
const fixtureTag = "barrels-client-v23:lab-20261201";
const fixtureImage = "sha256:f74a612a0d6f4d41d3a9c0643d0f18bf0be943e847536328f7efdcce0018ba7f";
const codecParts = Object.freeze({
  "7za": ["usr/lib/7zip/7za", "0a83e6e14dce1c5c77c33151bf207de9a77f5f96ff9170ad64b63b52c2067f55"],
  "ld-linux-x86-64.so.2": ["rt-libs/ld-linux-x86-64.so.2", "c8438e4fde1934e61c88311633f00949ff645d5c04cdb8671fa3d78164d2f307"],
  "libc.so.6": ["rt-libs/libc.so.6", "9792e3cbb541c8f44c7acf5f14f4022ea62998ecc787d326bed4d8b6547dfd92"],
  "libdl.so.2": ["rt-libs/libdl.so.2", "295fa521a03cd2faa99974f378c9e23dd622021ec7d32bcad4f8ea61aec8a872"],
  "libgcc_s.so.1": ["rt-libs/libgcc_s.so.1", "30c61ab012a4241bed033725a09b61f5fdd3bb7df95ee852d0b096520524c7af"],
  "libm.so.6": ["rt-libs/libm.so.6", "6d567d53e895273ca14a1f9dc164fc6c8d39aed2f60aa46a733c2784228915f3"],
  "libpthread.so.0": ["rt-libs/libpthread.so.0", "85e21f7dba0394411d00959176fd18b470e575b0b05f1f4f41e5636802ce0500"],
  "librt.so.1": ["rt-libs/librt.so.1", "7b7b84d1aedda0e0b2bdfc68844362782132180b8f02be1300e21e77572e514b"],
  "libstdc++.so.6": ["rt-libs/libstdc++.so.6", "972bb2a18b71140dab0240f8a1f68ab3fb1d56bcd4c4f824a91b70888faf5a00"],
});
const codecDir = path.join(root, "codec-runtime");
const containerCodec = "/recovery-lab/codec-runtime";
const roles = {
  "source-db": { image: pgImage, mount: "/var/lib/postgresql/data" },
  "restore-db": { image: pgImage, mount: "/var/lib/postgresql/data" },
  "source-store": { image: objectImage, mount: "/data" },
  "restore-store": { image: objectImage, mount: "/data" },
  "codec": { image: codecImage, mount: "/recovery-lab", bind: root },
  "worker": { image: fixtureImage, mount: "/recovery", bind: __dirname },
};
const container = (name) => {
  check(Object.hasOwn(roles, name), "LAB_CONTAINER_ROLE");
  return "bh-recovery-p2-" + name;
};
const dockerExecutable = process.platform === "win32" ?
  path.join(process.env.ProgramFiles || "C:\\Program Files", "Docker/Docker/resources/bin/docker.exe") : "docker";
const endpoint = process.platform === "win32" ? "npipe:////./pipe/dockerDesktopLinuxEngine" : "unix:///var/run/docker.sock";
const environment = Object.fromEntries(
  ["PATH", "SystemRoot", "WINDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "ProgramFiles", "ProgramData", "ProgramW6432", "ProgramFiles(x86)"].map(key => [key, process.env[key]]),
);
const labLimit = 64 * 1024 * 1024;
function dockerResult(args, { input, env = {}, timeout = 45_000 } = {}) {
  return spawnSync(dockerExecutable, ["--host", endpoint, ...args], {
    input, env: { ...environment, ...env }, shell: false, windowsHide: true, timeout, maxBuffer: labLimit,
  });
}
function docker(args, options, code = "LAB_DOCKER_OPERATION") {
  const result = dockerResult(args, options);
  check(result.status === 0 && !result.error, code);
  return result.stdout;
}
function jsonDocker(args, code) {
  return JSON.parse(docker(args, undefined, code).toString("utf8"));
}
function running(name) {
  const response = docker(["ps", "-a", "--filter", "name=^/" + name + "$", "--format", "{{.Names}}"]);
  return response.toString("utf8").trim() === name;
}
function actualMount(value) {
  const normalized = value.replaceAll("\\", "/");
  if (process.platform !== "win32") return path.resolve(normalized);
  const match = /^\/(?:run\/desktop\/mnt\/host|host_mnt)\/([a-z])\/(.*)$/i.exec(normalized);
  return (match ? match[1] + ":/" + match[2] : normalized).toLowerCase();
}
function verifyNetwork() {
  const value = jsonDocker(["network", "inspect", network, "--format", "{{json .}}"], "LAB_NETWORK_UNAVAILABLE");
  check(value.Name === network && value.Internal === true && value.Driver === "bridge" &&
    value.Labels?.["com.docker.compose.project"] === project, "LAB_NETWORK_NOT_ISOLATED");
  for (const connected of Object.values(value.Containers ?? {})) {
    check(Object.keys(roles).filter(role => role !== "codec").some(role => container(role) === connected.Name),
      "LAB_UNEXPECTED_WRITER_CONTAINER");
  }
  return value.Id;
}

function inspect(role, expectedNetwork) {
  const name = container(role);
  // Project credentials are excluded from this projection.
  const template = '{{json .Id}}{{println}}{{json .Name}}{{println}}{{json .Image}}{{println}}{{json .Config.Labels}}{{println}}{{json .State}}{{println}}{{json .NetworkSettings.Ports}}{{println}}{{json .NetworkSettings.Networks}}{{println}}{{json .Mounts}}{{println}}{{json .HostConfig.ReadonlyRootfs}}{{println}}{{json .HostConfig.Privileged}}{{println}}{{json .HostConfig.NetworkMode}}';
  const lines = docker(["inspect", "--type", "container", "--format", template, name], undefined, "LAB_CONTAINER_UNAVAILABLE").toString("utf8").trim().split(/\r?\n/);
  const [id, actualName, image, labels, state, ports, networks, mounts, readonly, privileged, networkMode] = lines.map(line => JSON.parse(line));
  const spec = roles[role];
  check(/^[0-9a-f]{64}$/.test(id) && actualName === "/" + name && image === spec.image && state?.Running &&
    labels?.["bh.recovery.lab"] === "phase2-v1" && labels?.["bh.recovery.side"] === role &&
    labels?.["com.docker.compose.project"] === project && privileged === false, "LAB_CONTAINER_IDENTITY");
  check(Array.isArray(mounts) && mounts.length === 1 && mounts[0].Destination === spec.mount &&
    mounts[0].RW === (role !== "worker"), "LAB_MOUNT_BOUNDARY");
  check(!Object.values(ports ?? {}).some(value => value?.length), "LAB_PUBLISHED_PORT");
  if (spec.bind) check(readonly && mounts[0].Type === "bind" &&
    actualMount(mounts[0].Source) === actualMount(spec.bind), "LAB_BIND_BOUNDARY");
  if (role === "codec") {
    check(networkMode === "none" && Object.keys(networks ?? {}).every(name => name === "none"), "LAB_CODEC_ISOLATION");
  } else {
    const attached = networks?.[network];
    check(Object.keys(networks ?? {}).length === 1 && attached?.NetworkID === expectedNetwork &&
      attached.Aliases?.includes(role) && !Object.keys(roles).some(other => other !== role && attached.Aliases.includes(other)),
      "LAB_NETWORK_BOUNDARY");
    if (!spec.bind) check(mounts[0].Type === "volume" && mounts[0].Name === project + "_" + role, "LAB_VOLUME_BOUNDARY");
  }
  return id;
}
function codec() {
  const dir = safeDirectory(codecDir);
  check(JSON.stringify(fs.readdirSync(dir).sort()) === JSON.stringify(Object.keys(codecParts).sort()), "LAB_CODEC_FILES");
  for (const [file, [, expected]] of Object.entries(codecParts)) {
    check(sha256(regular(path.join(dir, file), 8 * 1024 * 1024)) === expected, "LAB_CODEC_HASH");
  }
}
function bindCodec() {
  const dir = safeDirectory(codecDir, true);
  const missing = Object.entries(codecParts).filter(([file]) => !fs.existsSync(path.join(dir, file)));
  if (missing.length) {
    const donor = "bh-photo22-source-clientv23prep20261201";
    const donorProof = docker(["inspect", "--format", "{{.Name}} {{.Image}} {{.HostConfig.NetworkMode}}", donor],
      undefined, "LAB_CODEC_PROVISION_REQUIRED").toString("utf8").trim();
    check(donorProof === "/" + donor + " " + codecImage + " none", "LAB_CODEC_DONOR_IDENTITY");
    for (const [file, [source, expected]] of missing) {
      const bytes = docker(["exec", donor, "cat", "/tools/" + source], undefined, "LAB_CODEC_PROVISION_REQUIRED");
      check(sha256(bytes) === expected, "LAB_CODEC_DONOR_HASH");
      publish(path.join(dir, file), bytes, 0o700);
    }
  }
  codec();
}
function checkImage(ref, expected) {
  check(docker(["image", "inspect", ref, "--format", "{{.Id}}"], undefined, "LAB_CACHED_IMAGE_MISSING")
    .toString("utf8").trim() === expected, "LAB_CACHED_IMAGE_IDENTITY");
}
function prepare() {
  safeDirectory(root, true);
  bindCodec();
  const existing = Object.keys(roles).filter(role => running(container(role)));
  if (existing.length) {
    check(existing.length === Object.keys(roles).length, "LAB_PARTIAL_SETUP");
    open();
    return { reused: true, docker: "LOCAL_ISOLATED" };
  }
  checkImage("postgres:17.6", pgImage);
  checkImage("minio/minio:latest", objectImage);
  checkImage(fixtureTag, fixtureImage);
  checkImage("supabase/postgres@" + codecImage, codecImage);
  const code = () => randomBytes(24).toString("hex");
  const env = {
    RECOVERY_SOURCE_PG: code(), RECOVERY_RESTORE_PG: code(),
    RECOVERY_SOURCE_S3_ID: code(), RECOVERY_SOURCE_S3_KEY: code(),
    RECOVERY_RESTORE_S3_ID: code(), RECOVERY_RESTORE_S3_KEY: code(),
    RECOVERY_CODEC_IMAGE: "supabase/postgres@" + codecImage, RECOVERY_LAB_ROOT: root,
    RECOVERY_WORKER_IMAGE: fixtureTag, RECOVERY_ENGINE_CODE: __dirname,
  };
  docker(["compose", "-f", path.join(__dirname, "compose.yaml"), "up", "-d", "--wait", "--pull", "never", "--no-build"],
    { env, timeout: 100_000 }, "LAB_COMPOSE_SETUP");
  open();
  return { reused: false, docker: "LOCAL_ISOLATED" };
}

function open() {
  safeDirectory(root);
  codec();
  const networkId = verifyNetwork();
  const ids = Object.fromEntries(Object.keys(roles).map(role => [role, inspect(role, networkId)]));
  const recheck = (role) => {
    check(inspect(role, networkId) === ids[role], "LAB_CONTAINER_REPLACED");
    return ids[role];
  };
  const secret = (role, key) => {
    const value = docker(["exec", recheck(role), "printenv", key], undefined, "LAB_CREDENTIAL_UNAVAILABLE").toString("ascii").trim();
    check(/^[0-9a-f]{48}$/.test(value), "LAB_SYNTHETIC_CREDENTIAL_FORMAT");
    return value;
  };
  const sourcePassword = secret("source-db", "POSTGRES_PASSWORD");
  const restorePassword = secret("restore-db", "POSTGRES_PASSWORD");
  const s3Credentials = Object.fromEntries(["source", "restore"].map(side => [side, {
    accessKeyId: secret(side + "-store", "MINIO_ROOT_USER"),
    secretAccessKey: secret(side + "-store", "MINIO_ROOT_PASSWORD"),
  }]));
  function validateDb(side, name) {
    check(["source", "restore"].includes(side) && (name === "postgres" ||
      side === "source" && /^recovery_s_v2[23]$/.test(name) ||
      side === "restore" && /^recovery_r_[a-z0-9_]{3,30}$/.test(name)), "LAB_DATABASE_BOUNDARY");
    return side + "-db";
  }
  async function connect(side, database) {
    const role = validateDb(side, database);
    recheck(role);
    const client = new (app("pg").Client)({
      host: "127.0.0.1", port: 5432, database, user: "postgres",
      stream: new LocalPgPipe(relay => spawn(dockerExecutable, ["--host", endpoint, "exec", "-i", recheck("worker"),
        "node", "-e", relay, role], { env: environment, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] })),
      password: side === "source" ? sourcePassword : restorePassword, ssl: false,
      connectionTimeoutMillis: 5000, statement_timeout: 15_000, application_name: "recovery_phase2_lab",
    });
    try {
      await client.connect();
      const { rows: [proof] } = await client.query("SELECT current_database() AS database, current_user AS role, current_setting('bh_recovery.isolated', true) AS isolated, current_setting('server_version_num') AS version");
      check(proof.database === database && proof.role === "postgres" && proof.isolated === "on" && proof.version === "170006",
        "LAB_DATABASE_IDENTITY");
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      throw error;
    }
  }
  const lab = {
    ids, networkId, connect, recheck, guardNetwork: verifyNetwork,
    restoreCapacity() {
      return ["restore-db", "restore-store"].map(role => {
        const lines = docker(["exec", recheck(role), "df", "-Pk", roles[role].mount], undefined, "LAB_VOLUME_CAPACITY")
          .toString("ascii").trim().split(/\r?\n/);
        const available = lines.at(-1)?.trim().split(/\s+/)[3];
        check(lines.length === 2 && /^\d+$/.test(available ?? ""), "LAB_VOLUME_CAPACITY");
        return BigInt(available) * 1024n;
      });
    },
    sourceDatabase(version) { check([22, 23].includes(version), "LAB_SCHEMA_PROFILE"); return "recovery_s_v" + version; },
    restoreDatabase(opId) { return "recovery_r_" + readyId(opId); },
    pgExport(database, ticket) {
      const role = validateDb("source", database);
      check(/^[0-9A-F-]{10,40}$/i.test(ticket), "LAB_SNAPSHOT_TICKET");
      return docker(["exec", recheck(role), "pg_dump", "--username=postgres", "--no-password", "--format=custom",
        "--snapshot=" + ticket, "--dbname=" + database], undefined, "LAB_PG_DUMP");
    },
    pgArchive(dump, output) {
      check(["list", "data"].includes(output), "LAB_PG_ARCHIVE_COMMAND");
      const args = output === "list" ? ["--list"] : ["--exit-on-error", "--data-only", "--file=-"];
      return docker(["exec", "-i", recheck("restore-db"), "pg_restore", ...args], { input: dump }, "LAB_PG_ARCHIVE_FORMAT").toString("utf8");
    },
    pgRestore(database, bytes) {
      const role = validateDb("restore", database);
      check(database !== "postgres", "LAB_RESTORE_ADMIN_DESTINATION");
      return docker(["exec", "-i", recheck(role), "pg_restore", "--username=postgres", "--no-password", "--exit-on-error",
        "--single-transaction", "--dbname=" + database], { input: bytes }, "LAB_PG_RESTORE");
    },
    localSql(database, sql) {
      const role = validateDb("restore", database);
      check(database !== "postgres", "LAB_RESTORE_ADMIN_DESTINATION");
      return docker(["exec", "-i", recheck(role), "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
        "-U", "postgres", "--dbname=" + database], { input: sql }, "LAB_RESTORE_SQL").toString("utf8").trim();
    },
    storage(side, name, seed = false) {
      check((side === "source" && /^lab-source-v2[23]$/.test(name)) ||
        (side === "restore" && /^lab-restore-[a-z0-9_]{3,30}$/.test(name) && !seed), "LAB_STORAGE_TARGET");
      recheck(side + "-store");
      const config = { side, bucket: name.replaceAll("_", "-"), credentials: s3Credentials[side], seed };
      const send = async (action, data = {}) => {
        recheck(side + "-store");
        const response = dockerResult(["exec", "-i", recheck("worker"), "node", "/recovery/s3-worker.cjs"],
          { input: JSON.stringify({ action, config, ...data }), timeout: 65_000 });
        let result;
        try { result = JSON.parse(response.stdout.toString("utf8")); } catch { throw Error("LAB_STORAGE_WORKER"); }
        check(response.status === 0 && !response.error,
          /^[A-Z_0-9]{2,64}$/.test(result.error) ? result.error : "LAB_STORAGE_WORKER");
        return result.value;
      };
      return {
        verifyPrivateBucket: () => send("private"),
        createPrivate: () => send("create"),
        list: () => send("list"),
        put: (item, bytes) => send("put", { item, bytes: bytes.toString("base64") }),
        readback: inventory => send("readback", { inventory }),
        async capture(plan, store) {
          const result = await send("capture", { plan });
          for (const item of result.inventory) await store(item, Buffer.from(result.files[item.file], "base64"));
          return result.inventory;
        },
      };
    },
    fixture(version) {
      const database = lab.sourceDatabase(version);
      recheck("source-db");
      check(verifyNetwork() === networkId, "LAB_NETWORK_REPLACED");
      return docker(["exec", "-i", recheck("worker"), "node", "/recovery/fixture-db.cjs"],
        { input: JSON.stringify({ database, version, password: sourcePassword }), timeout: 75_000 }, "LAB_SCHEMA_FIXTURE");
    },
    archive(args, input, cwd) {
      codec();
      check(cwd === undefined || /^\/recovery-lab\/operations\/[a-z][a-z0-9_]{2,29}\/payload$/.test(cwd), "LAB_CODEC_WORKDIR");
      const directory = cwd ? ["--workdir", cwd] : [];
      return dockerResult(["exec", "-i", ...directory, recheck("codec"), containerCodec + "/ld-linux-x86-64.so.2",
        "--library-path", containerCodec, containerCodec + "/7za", ...args], { input, timeout: 60_000 });
    },
  };
  return lab;
}

module.exports = { prepare, open, root, repository, labLimit, docker, roles, verifyNetwork, pgImage };
