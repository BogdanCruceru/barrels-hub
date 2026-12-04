import { approvedWebOnlyTarget } from "./approved-read-only-targets";
import { isReleaseManifest, releaseDigest, type Service } from "./release-manifest";

/** Source binding and service order. Every listed pair still requires independent compatibility evidence. */
export function catalogApiRelease(value: unknown) {
  if (!isReleaseManifest(value)) return null;
  const { baseline, candidate, migration, ref, serviceRefs, targetId, updateClass, affectedServices } = value;
  const target = approvedWebOnlyTarget(targetId);
  const protectedMigration = updateClass === "PROTECTED_MIGRATION_OR_DATA_CHANGE" && migration !== null;
  const combined = protectedMigration ? affectedServices.includes("WEB") : updateClass === "API_AND_WEB";
  if (!target || (!protectedMigration && (!combined && updateClass !== "API_ONLY" || migration !== null)) ||
      value.compatibilityProfile !== (protectedMigration ? "PROTECTED_REVIEW_V1" : combined ? "API_WEB_REVIEW_V1" : "API_REVIEW_V1") ||
      (protectedMigration ? value.recoveryProfile !== "PROTECTED_CHECKPOINT_V1" :
        !["CODE_ROLLBACK_V1", "PROTECTED_CHECKPOINT_V1"].includes(value.recoveryProfile)) ||
      !value.evidenceRefs.compatibility || !value.evidenceRefs.recovery ||
      !new RegExp(`^refs/heads/candidate/api/${target.id}/[a-z0-9][a-z0-9-]{0,80}$`).test(ref) ||
      value.sourceSha !== candidate.apiSha || baseline.apiSha === candidate.apiSha ||
      baseline.schema.origin !== candidate.schema.origin ||
      releaseDigest(value.rollback) !== releaseDigest(baseline) ||
      affectedServices.length !== (combined ? 2 : 1) || !affectedServices.includes("API") ||
      combined !== affectedServices.includes("WEB") || combined !== (baseline.webSha !== candidate.webSha) ||
      (serviceRefs?.API !== undefined && serviceRefs.API !== ref)) return null;
  if (protectedMigration && (!value.evidenceRefs.migration || !value.postChecks.includes("SCHEMA_LEDGER") ||
      candidate.schema.version !== baseline.schema.version + migration.versions.length ||
      migration.versions.some((version, index) => version !== baseline.schema.version + index + 1))) return null;
  if (!protectedMigration && baseline.schema.version !== candidate.schema.version) return null;
  if (!combined && serviceRefs?.WEB !== undefined) return null;
  if (combined && (!serviceRefs?.WEB ||
      !new RegExp(`^refs/heads/candidate/web/${target.id}/[a-z0-9][a-z0-9-]{0,80}$`).test(serviceRefs.WEB))) return null;
  const installOrder: Service[] = combined ? ["API", "WEB"] : ["API"];
  const compatibilityPairs = [{ apiSha: candidate.apiSha, webSha: baseline.webSha }];
  if (combined) compatibilityPairs.push({ apiSha: candidate.apiSha, webSha: candidate.webSha });
  return {
    id: "catalog-api-v2", targetId: target.id, repository: value.repository,
    baseline: baseline.apiSha, candidate: candidate.apiSha, web: baseline.webSha,
    manifest: structuredClone(value), manifestDigest: releaseDigest(value),
    installOrder, rollbackOrder: [...installOrder].reverse(), compatibilityPairs, protectedMigration,
  };
}

export type CatalogApiRelease = NonNullable<ReturnType<typeof catalogApiRelease>>;
