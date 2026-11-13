import { beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const modulePath = pathToFileURL(resolve('../../tools/devtest-web-evidence/container-runner.mjs')).href;
let assertContainerIsolation: (c: any, run: string, network: string, binds: number) => void;
let expectedPostgresStartup: (error: any) => boolean;
beforeAll(async () => { ({ assertContainerIsolation, expectedPostgresStartup } = await import(modulePath)); });
const fixture = () => ({ Config: { User: '1000:1000', Labels: { 'barrelhub.evidence': 'owned-run' }, Env: ['HOME=/tmp/home','HTTPS_PROXY='] }, HostConfig: { NetworkMode: 'container:' + 'a'.repeat(64), Privileged: false, PortBindings: {}, ReadonlyRootfs: true, CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges'] }, Mounts: [{ Type: 'bind', RW: false, Destination: '/trusted' }, { Type: 'tmpfs', RW: true, Destination: '/work' }] });
describe('effective temporary container isolation', () => {
  it.each([
    [{ stdout: 'localhost:5432 - no response' }, true],
    [{ stdout: 'localhost:5432 - rejecting connections' }, true],
    [{ code: 'ETIMEDOUT', stdout: 'no response' }, false],
    [{ stdout: '', stderr: 'Docker API unavailable' }, false],
  ])('never retries a Docker API failure (%#)', (error, expected) => { expect(expectedPostgresStartup(error)).toBe(expected); });
  it('accepts only the own namespace, immutable inputs and hardened runtime', () => { const c = fixture(); expect(() => assertContainerIsolation(c,'owned-run',c.HostConfig.NetworkMode,1)).not.toThrow(); });
  it.each([
    (c: any) => { c.Config.Labels['barrelhub.evidence'] = 'foreign'; },
    (c: any) => { c.HostConfig.NetworkMode = 'host'; },
    (c: any) => { c.HostConfig.Privileged = true; },
    (c: any) => { c.HostConfig.PortBindings = { '3000/tcp': [{}] }; },
    (c: any) => { c.Mounts[0].Type = 'volume'; },
    (c: any) => { c.Mounts[0].RW = true; },
    (c: any) => { c.Config.User = 'root'; },
    (c: any) => { c.HostConfig.ReadonlyRootfs = false; },
    (c: any) => { c.HostConfig.CapDrop = []; },
    (c: any) => { c.HostConfig.SecurityOpt = []; },
    (c: any) => { c.Config.Env.push('GITHUB_TOKEN=not-a-real-token'); },
    (c: any) => { c.Config.Env.push('HTTPS_PROXY=http://external.invalid'); },
  ])('blocks an unsafe effective configuration before start (case %#)', change => { const c = fixture(), network = c.HostConfig.NetworkMode; change(c); expect(() => assertContainerIsolation(c,'owned-run',network,1)).toThrow(); });
});
