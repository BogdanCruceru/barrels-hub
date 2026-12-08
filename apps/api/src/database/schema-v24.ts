import { createHash } from "node:crypto";
import type { SchemaExecutor } from "./schema-contract";
import { verifySchemaMigrationV22 } from "./schema-v22";
import { verifySchemaMigrationV23 } from "./schema-v23";

export const LEGACY_ATTACHMENT_SCHEMA_VERSION = 24;

const migration = `
ALTER TABLE public.attachments
  ADD COLUMN pdf_filename text,
  ADD CONSTRAINT attachments_pdf_filename_check CHECK (
    pdf_filename IS NULL OR (
      declared_mime_type = 'application/pdf'
      AND char_length(pdf_filename) BETWEEN 5 AND 148
      AND right(pdf_filename, 4) = '.pdf'
      AND width IS NULL AND height IS NULL
    )
  ),
  DROP CONSTRAINT attachments_available_check,
  ADD CONSTRAINT attachments_available_check CHECK (
    status <> 'AVAILABLE' OR (
      object_key IS NOT NULL
      AND detected_mime_type IS NOT NULL
      AND normalized_mime_type IS NOT NULL
      AND normalized_size_bytes IS NOT NULL
      AND sha256 IS NOT NULL
      AND available_at IS NOT NULL
      AND (
        (pdf_filename IS NULL AND width IS NOT NULL AND height IS NOT NULL
          AND normalized_mime_type <> 'application/pdf')
        OR
        (pdf_filename IS NOT NULL AND detected_mime_type = 'application/pdf'
          AND normalized_mime_type = 'application/pdf'
          AND normalized_size_bytes = declared_size_bytes)
      )
    )
  );
`;

async function constraintFingerprint(db: SchemaExecutor, names: string[]) {
  const { rows } = await db.query<{ definition: string }>(`
    SELECT pg_catalog.pg_get_constraintdef(oid) AS definition FROM pg_catalog.pg_constraint
    WHERE conrelid='public.attachments'::regclass AND contype='c' AND convalidated
      AND conname=ANY($1::text[]) ORDER BY conname`, [names]);
  return createHash("sha256").update(rows.map(row => row.definition).join("\n")).digest("hex");
}

export async function verifySchemaMigrationV24(db: SchemaExecutor) {
  const column = await db.query(`
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.attachments'::regclass AND attname='pdf_filename' AND NOT attisdropped
      AND atttypid='text'::regtype AND NOT attnotnull AND NOT atthasdef AND attacl IS NULL`);
  if (column.rows.length !== 1 ||
      await constraintFingerprint(db, ["attachments_available_check", "attachments_pdf_filename_check"]) !==
      "cd0d4f7356388345b8f7f9513989502dd07d116ba80a6fc8535f276f27860b96") {
    throw new Error("Attachment schema v24 invariant verification failed.");
  }
}

/** Run only in an explicitly authorized migration transaction. Startup never applies v24. */
export async function applySchemaMigrationV24(db: SchemaExecutor, postgres: boolean) {
  if (postgres) await db.exec("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v24'))");
  const origins = await db.query<{ origin: string }>("SELECT origin FROM public.schema_initialization");
  const history = await db.query<{ version: number }>("SELECT version FROM public.schema_migrations ORDER BY version");
  const versions = history.rows.map(row => row.version);
  if (origins.rows.length !== 1 || origins.rows[0]?.origin !== "LEGACY" ||
      ![23, LEGACY_ATTACHMENT_SCHEMA_VERSION].includes(versions.length) || versions.some((version, index) => version !== index + 1)) {
    throw new Error("Invalid LEGACY ledger before v24.");
  }
  await verifySchemaMigrationV22(db, postgres);
  await verifySchemaMigrationV23(db, postgres);
  if (versions.length === 23) {
    if (await constraintFingerprint(db, ["attachments_available_check"]) !== "3a9544d5449afebf2a5495727b83a384cd4c24725811a1e949e3f8cab0bdf7c8") {
      throw new Error("Existing attachment availability constraint does not match v23.");
    }
    await db.exec(migration);
    await verifySchemaMigrationV24(db);
    await db.exec("INSERT INTO public.schema_migrations(version) VALUES(24)");
  } else {
    await verifySchemaMigrationV24(db);
  }
}
