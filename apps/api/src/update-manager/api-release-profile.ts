import { posix } from 'node:path';
/** Source approval is not publication, recovery acceptance or execution authority. */
export const COMMERCIAL_API_BEGIN = Object.freeze({
  id: 'commercial-api-begin-70ec476', targetId: 'commercial', scope: 'API_ONLY',
  repository: 'BogdanCruceru/barrels-hub', repositoryId: 1332089315,
  baseline: 'e24a1e8c81245eeaf079917c59baa5cb4422b29b',
  candidate: '70ec476ccbc87f20f92b3692dec3d8181b0bf664',
  web: '1b91a58c6ec763222b8a13518cacca103efb5445',
  databaseProjectRef: 'iejwixsxkesqyfrwscdr',
  ref: 'refs/heads/candidate/commercial-api-begin-70ec476',
  schema: 'LEGACY_V20', recoveryPolicy: 'COMMERCIAL_API_CODE_ONLY_CHECKPOINT_V1',
});
export const API_ACTION = 'EXECUTE_API_ONLY';
export const apiUuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
export const apiDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const apiSha = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
export type ApiProcess = Readonly<{ pid: number; startTicks: string; executable: string; cwd: string; argv: readonly string[] }>;
export type ApiConsoleProcess = Readonly<{ kind: 'OPERATOR_CONSOLE_V1'; instanceId: string }>;
export type ApiNativeProcess = Readonly<{ kind: 'RAILWAY_NATIVE_V1'; instanceId: string }>;
export const consoleProcess = (v: unknown): v is ApiConsoleProcess => !!v && typeof v === 'object' && 'kind' in v && v.kind === 'OPERATOR_CONSOLE_V1';
export const nativeProcess = (v: unknown): v is ApiNativeProcess => !!v && typeof v === 'object' && 'kind' in v && v.kind === 'RAILWAY_NATIVE_V1';
export const managedProcess = (v: unknown): v is ApiConsoleProcess | ApiNativeProcess => consoleProcess(v) || nativeProcess(v);
export type ApiBaseline = Readonly<{
  deploymentId: string; instanceId: string; apiSha: string; webDeploymentId: string; webSha: string;
  configurationHash: string; image: string; process: ApiProcess | ApiConsoleProcess | ApiNativeProcess; storageObjects?: number;
}>;
// The provider retirement proof is scoped to this already claimed Commercial Stop.
export const COMMERCIAL_PENDING_RETIREMENT = Object.freeze({
  attemptId: '3e55420c-9d36-4bf2-b0f7-7c8e67601268',
  deploymentId: 'ea6c848f-ac9a-424c-9d11-cb12cd124e0c',
  instanceId: '2786701c-03ea-4868-9348-61dbfa140a61',
});
export function matchesCommercialPendingRetirement(operation: {id: string; baseline: ApiBaseline}): boolean {
  const exact = COMMERCIAL_PENDING_RETIREMENT;
  return operation.id === exact.attemptId && operation.baseline.deploymentId === exact.deploymentId &&
    operation.baseline.instanceId === exact.instanceId && operation.baseline.apiSha === COMMERCIAL_API_BEGIN.baseline &&
    nativeProcess(operation.baseline.process) && operation.baseline.process.instanceId === exact.instanceId;
}
export function validApiBaseline(v: ApiBaseline, expected: { baseline: string; web: string } = COMMERCIAL_API_BEGIN): boolean {
  return !!v && apiUuid(v.deploymentId) && apiUuid(v.instanceId) && apiUuid(v.webDeploymentId) &&
    v.deploymentId !== v.webDeploymentId && v.apiSha === expected.baseline && v.webSha === expected.web &&
    apiDigest(v.configurationHash) && (/^sha256:[a-f0-9]{64}$/.test(v.image) || v.image === `deployment:${v.deploymentId}`) && !!v.process &&
    (managedProcess(v.process) ? v.process.instanceId === v.instanceId && typeof v.storageObjects === 'number' && Number.isSafeInteger(v.storageObjects) && v.storageObjects >= 0 :
    Number.isSafeInteger(v.process.pid) && v.process.pid > 0 && /^\d{1,20}$/.test(v.process.startTicks) &&
    /^\/(?:[a-zA-Z0-9._-]+\/)*node$/.test(v.process.executable) && v.process.executable.length <= 256 &&
    ['/app', '/app/apps/api'].includes(v.process.cwd) && v.process.argv.length === 2 &&
    ['node', v.process.executable].includes(v.process.argv[0]!) &&
    posix.resolve(v.process.cwd, v.process.argv[1]!) === '/app/apps/api/dist/main.js');
}
export const API_CHANGED_FILES = Object.freeze([
  'apps/api/src/attachments/attachment-processing.service.spec.ts',
  'apps/api/src/attachments/attachment-processing.worker.spec.ts',
  'apps/api/src/attachments/attachment-processing.worker.ts',
  'apps/api/src/database/database-connection-recovery.postgres.spec.ts',
  'apps/api/src/database/database-connection-recovery.spec.ts',
  'apps/api/src/database/database-tls-v20.postgres.spec.ts',
  'apps/api/src/database/database.service.ts', 'apps/api/src/release/release-state.spec.ts',
  'apps/api/src/release/release-state.ts', 'docs/AI-PROJECT-CONTEXT.md',
  'docs/COMMERCIAL-BEGIN-SAFE-LOGS-20261116.md', 'docs/COMMERCIAL-V20-TLS-RELEASE-20261105.md',
  'docs/DATABASE-PRE-SQL-RECOVERY-20261027.md', 'docs/PROJECT-CURRENT-STATE.md', 'docs/RELEASE-ROLLBACK.md',
].sort());
