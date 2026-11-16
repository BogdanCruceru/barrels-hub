import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { inspectLocalBackupBytes, inspectLocalBackupCatalog } from './backup-recovery-evidence';
import { COMMERCIAL_API_BEGIN as profile, apiDigest } from './api-release-profile';

export type ApiRecoveryConfiguration = Readonly<{ receiptFile: string; receiptSha256: string }>;
const limits = ['VAULT_NOT_CERTIFIED','OWNERSHIP_NOT_CERTIFIED','AUTH_RESTORE_NOT_CERTIFIED',
  'FULL_RESTORE_NOT_CERTIFIED','POST_SNAPSHOT_WRITES_NOT_COVERED','STORAGE_RESTORE_NOT_CERTIFIED'];
/** No archive creation/copy/encryption/restore. Configuration is server-side, never HTTP input. */
export async function collectApiRecovery(configuration: ApiRecoveryConfiguration | undefined, currentStorageObjects: number) {
  if (!configuration || !isAbsolute(configuration.receiptFile) || !apiDigest(configuration.receiptSha256)) return null;
  try {
    let directory=dirname(configuration.receiptFile);
    for(;;){if(existsSync(resolve(directory,'.git')))return null;const parent=dirname(directory);if(parent===directory)break;directory=parent;}
    const receiptCheck = await inspectLocalBackupBytes(configuration.receiptFile, configuration.receiptSha256);
    if (receiptCheck.status !== 'MATCH') return null;
    const receipt = JSON.parse(await readFile(configuration.receiptFile, 'utf8'));
    const now = Date.now(), root = dirname(configuration.receiptFile);
    if (receipt.version !== 1 || receipt.policy !== profile.recoveryPolicy || receipt.targetId !== profile.targetId ||
        receipt.databaseProjectRef !== profile.databaseProjectRef ||
        receipt.candidate !== profile.candidate || receipt.baseline !== profile.baseline || receipt.schema !== profile.schema ||
        !Number.isFinite(Date.parse(receipt.checkpointAt)) || Date.parse(receipt.checkpointAt) > now ||
        !Number.isFinite(Date.parse(receipt.reviewedAt)) || Date.parse(receipt.reviewedAt) > now ||
        !Number.isFinite(Date.parse(receipt.expiresAt)) || Date.parse(receipt.expiresAt) <= now ||
        receipt.restrictedAccessVerified !== true || receipt.credentialProtectionVerified !== true || receipt.externalDutyConflict !== false ||
        receipt.fullRestore !== 'NOT_TESTED' || !Array.isArray(receipt.acceptedLimits) || !limits.every(l => receipt.acceptedLimits.includes(l)) ||
        (receipt.independentCopy !== true || receipt.diskEncryption !== 'VERIFIED') && !receipt.acceptedLimits.includes('LOCAL_COPY_LOSS_OR_COMPROMISE') ||
        !Array.isArray(receipt.files) || !receipt.files.length || receipt.files.length > 128 ||
        receipt.files.filter((f: any) => f?.kind === 'POSTGRES').length !== 1 ||
        !['NO_STORAGE','OBJECTS_INCLUDED'].includes(receipt.storageScope) || !Number.isSafeInteger(receipt.storageObjects) || receipt.storageObjects < 0 ||
        receipt.storageScope === 'NO_STORAGE' && (receipt.storageObjects !== 0 || currentStorageObjects !== 0) ||
        receipt.files.filter((f: any) => f?.kind === 'STORAGE').length !== receipt.storageObjects ||
        receipt.storageMetadataCorrespondence !== 'VERIFIED_AT_CHECKPOINT') return null;
    const names = new Set<string>();
    for (const file of receipt.files) {
      if (!file || !['POSTGRES','STORAGE'].includes(file.kind) || typeof file.path !== 'string' || isAbsolute(file.path) ||
          /[\\\x00-\x1f]/.test(file.path) || file.path.split('/').some((p: string) => !p || p === '.' || p === '..') ||
          !apiDigest(file.sha256) || names.has(file.path)) return null;
      names.add(file.path);
      const full = resolve(root, file.path); if (relative(root, full).startsWith('..')) return null;
      const check = file.kind === 'POSTGRES' ? await inspectLocalBackupCatalog(full, file.sha256) : await inspectLocalBackupBytes(full, file.sha256);
      if (check.status !== 'MATCH' || file.kind === 'POSTGRES' && check.catalog !== 'READABLE') return null;
    }
    const after = await inspectLocalBackupBytes(configuration.receiptFile, configuration.receiptSha256);
    if (after.status !== 'MATCH') return null;
    return Object.freeze({ hash: configuration.receiptSha256, expiresAt: Date.parse(receipt.expiresAt),
      summary: { policy: profile.recoveryPolicy, checkpointAt: receipt.checkpointAt, storageScope: receipt.storageScope,
        fullRestore: 'NOT_TESTED', provenance: 'LOCAL_BYTES_AND_OPERATOR_REVIEWED_PROFILE',
        securityAssessment: 'OPERATOR_REVIEWED_NOT_AUTOMATED_ACL_CERTIFICATION',
        limits: [...limits, ...(receipt.acceptedLimits.includes('LOCAL_COPY_LOSS_OR_COMPROMISE') ? ['LOCAL_COPY_LOSS_OR_COMPROMISE'] : [])] } });
  } catch { return null; }
}
