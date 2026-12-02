"use strict";

const { check, digest, readyId } = require("./local-files.cjs");

const setup = `
  CREATE TABLE IF NOT EXISTS public.recovery_lab_guard (
    version integer PRIMARY KEY, epoch uuid NOT NULL, active boolean NOT NULL, last_possible_put timestamptz NOT NULL
  );
  ALTER TABLE public.recovery_lab_guard ADD COLUMN IF NOT EXISTS revision uuid NOT NULL DEFAULT gen_random_uuid();
  CREATE TABLE IF NOT EXISTS public.recovery_lab_capture_authority (
    id text PRIMARY KEY, operation_digest text NOT NULL UNIQUE, schema_version integer NOT NULL,
    manifest_digest text NOT NULL, proof_digest text NOT NULL, guard_epoch uuid, guard_revision uuid, invalidated_at timestamptz
  );
  ALTER TABLE public.recovery_lab_capture_authority ADD COLUMN IF NOT EXISTS guard_epoch uuid;

  DO $lab$
  BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.recovery_lab_guard'::regclass
        AND tgenabled IN ('O','A') AND tgname IN ('recovery_lab_rotate_guard','recovery_lab_no_guard_truncate')) <> 2 THEN
      UPDATE public.recovery_lab_capture_authority SET invalidated_at = clock_timestamp()
        WHERE guard_revision IS NOT NULL AND invalidated_at IS NULL;
      UPDATE public.recovery_lab_guard SET revision=gen_random_uuid();
    END IF;
  END
  $lab$;
  CREATE OR REPLACE FUNCTION public.recovery_lab_rotate_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $lab$
  BEGIN
    IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'LAB_GUARD_TRUNCATE_FORBIDDEN'; END IF;
    UPDATE public.recovery_lab_capture_authority
      SET invalidated_at = clock_timestamp()
      WHERE guard_revision = OLD.revision AND schema_version = OLD.version AND invalidated_at IS NULL;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    NEW.revision := gen_random_uuid();
    RETURN NEW;
  END
  $lab$;
  CREATE OR REPLACE TRIGGER recovery_lab_rotate_guard BEFORE UPDATE OR DELETE
    ON public.recovery_lab_guard FOR EACH ROW EXECUTE FUNCTION public.recovery_lab_rotate_guard();
  CREATE OR REPLACE TRIGGER recovery_lab_no_guard_truncate BEFORE TRUNCATE
    ON public.recovery_lab_guard FOR EACH STATEMENT EXECUTE FUNCTION public.recovery_lab_rotate_guard();
`;

async function prepareTrust(lab) {
  const client = await lab.connect("source", "postgres");
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(11072522)");
    await client.query(setup);
    await client.query("COMMIT");
  } finally { await client.end(); }
}

function sameGuard(row, prior) {
  return row.active && row.elapsed && row.epoch === prior.epoch && row.revision === prior.revision &&
    row.last_possible_put.toISOString() === prior.lastPossiblePut;
}
const guardRead = "SELECT epoch::text, revision::text, active, last_possible_put, " +
  "last_possible_put + interval '610 seconds' <= clock_timestamp() AS elapsed FROM public.recovery_lab_guard WHERE version=$1";

async function requireGuardMonitor(control) {
  const { rows: [monitor] } = await control.query("SELECT count(*)::int AS enabled FROM pg_trigger " +
    "WHERE tgrelid='public.recovery_lab_guard'::regclass AND tgenabled IN ('O','A') " +
    "AND tgname IN ('recovery_lab_rotate_guard','recovery_lab_no_guard_truncate')");
  check(monitor.enabled === 2, "LAB_GUARD_CONTINUITY_UNAVAILABLE");
}

async function invalidate(control, operation) {
  await control.query("UPDATE public.recovery_lab_capture_authority SET invalidated_at = clock_timestamp() " +
    "WHERE id=$1 AND operation_digest=$2 AND guard_revision IS NOT NULL AND invalidated_at IS NULL",
    [readyId(operation.id), operation.operationDigest]);
}

async function requireNewEpochAfterLoss(control, operation, epoch) {
  const { rowCount } = await control.query("SELECT 1 FROM public.recovery_lab_capture_authority " +
    "WHERE schema_version=$1 AND guard_epoch=$2 AND invalidated_at IS NOT NULL LIMIT 1", [operation.version, epoch]);
  check(rowCount === 0, "LAB_NEW_GUARD_EPOCH_REQUIRED");
}

async function checkGuard(lab, operation, prior = null) {
  if (operation.purpose === "periodic") return null;
  const control = await lab.connect("source", "postgres");
  try {
    try { await requireGuardMonitor(control); }
    catch (error) {
      if (prior && error.message === "LAB_GUARD_CONTINUITY_UNAVAILABLE") await invalidate(control, operation);
      throw error;
    }
    const { rows: [row] } = await control.query(guardRead, [operation.version]);
    if (!row?.active || !row.elapsed || prior && !sameGuard(row, prior)) {
      if (prior) await invalidate(control, operation);
      throw Error("LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
    }
    if (!prior) await requireNewEpochAfterLoss(control, operation, row.epoch);
    return { epoch: row.epoch, revision: row.revision, lastPossiblePut: row.last_possible_put.toISOString(), simulation: true };
  } finally { await control.end(); }
}

async function registerCapture(lab, operation, proof) {
  const control = await lab.connect("source", "postgres");
  try {
    await control.query("BEGIN");
    if (operation.purpose === "protected") {
      await requireGuardMonitor(control);
      const { rows: [row] } = await control.query(guardRead + " FOR UPDATE", [operation.version]);
      check(row && proof.guard && sameGuard(row, proof.guard), "LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
      await requireNewEpochAfterLoss(control, operation, row.epoch);
    }
    await control.query("INSERT INTO public.recovery_lab_capture_authority " +
      "(id,operation_digest,schema_version,manifest_digest,proof_digest,guard_epoch,guard_revision) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [readyId(operation.id), operation.operationDigest, operation.version, proof.manifestDigest, digest(proof),
        proof.guard?.epoch ?? null, proof.guard?.revision ?? null]);
    await control.query("COMMIT");
  } finally { await control.end(); }
}

async function assertCapture(lab, operation, manifestDigest, proof = null) {
  const control = await lab.connect("source", "postgres");
  try {
    const { rows: [row] } = await control.query("SELECT a.*, g.revision AS current_revision, g.active, " +
      "g.last_possible_put + interval '610 seconds' <= clock_timestamp() AS elapsed " +
      "FROM public.recovery_lab_capture_authority a LEFT JOIN public.recovery_lab_guard g ON g.version=a.schema_version WHERE a.id=$1",
      [readyId(operation.id)]);
    check(row && row.operation_digest === operation.operationDigest && row.schema_version === operation.version,
      "LAB_CAPTURE_AUTHORITY_MISSING");
    check(row.manifest_digest === manifestDigest && (!proof || digest(proof) === row.proof_digest),
      "LAB_CAPTURE_AUTHORITY_MISMATCH");
    if (operation.purpose === "protected") {
      if (row.invalidated_at) throw Error("LAB_WRITER_GUARD_INVALIDATED");
      try { await requireGuardMonitor(control); }
      catch (error) {
        if (error.message !== "LAB_GUARD_CONTINUITY_UNAVAILABLE") throw error;
        await invalidate(control, operation);
        throw Error("LAB_WRITER_GUARD_INVALIDATED");
      }
      if (!row.guard_revision || row.guard_revision !== row.current_revision || !row.active || !row.elapsed) {
        await invalidate(control, operation);
        throw Error("LAB_WRITER_GUARD_INVALIDATED");
      }
    } else {
      check(operation.purpose === "periodic" && !row.guard_revision, "LAB_CAPTURE_AUTHORITY_MISMATCH");
    }
  } catch (error) {
    if (error.code === "42P01" || error.code === "42703") throw Error("LAB_CAPTURE_AUTHORITY_MISSING");
    throw error;
  } finally { await control.end(); }
}

module.exports = { prepareTrust, checkGuard, registerCapture, assertCapture };
