import { describe,expect,it } from 'vitest';
import { COMMERCIAL_IPHONE as c,matchesCommercialIphoneDiff } from './commercial-iphone-preparation';
import { approvedGitHubRef,approvedWebOnlyTarget,namedReleaseCandidates } from './approved-read-only-targets';
import { buildWebOnlyExactShaRequest } from './railway-exact-sha-protocol';
const comparison=()=>({base_commit:{sha:c.baseline},merge_base_commit:{sha:c.baseline},status:'ahead',ahead_by:1,behind_by:0,total_commits:1,commits:[{sha:c.candidate}],files:Object.entries(c.files).map(([filename,data])=>({filename,...data}))});
describe('Commercial iPhone preparation, never execution authority',()=>{
  it('serializes only its exact Commercial SHA and Web service without granting authority',()=>{
    const t=approvedWebOnlyTarget('commercial')!,input={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha:c.candidate};
    expect(JSON.parse(buildWebOnlyExactShaRequest(input)!.body).variables).toEqual({serviceId:t.webServiceId,environmentId:t.environmentId,commitSha:c.candidate});
    for(const changed of [{sha:c.baseline},{sha:'2bdd69898676d6129fb0fd9cca08e9769fcc5f91'},{serviceId:t.apiServiceId},{environmentId:'foreign'}])expect(buildWebOnlyExactShaRequest({...input,...changed})).toBeNull();
  });
  it('pins its own Commercial child and exact CSS/test inventory',()=>{
    expect(matchesCommercialIphoneDiff(comparison(),c.baseline,c.candidate)).toBe(true);
    expect(matchesCommercialIphoneDiff(comparison(),c.baseline,'2bdd69898676d6129fb0fd9cca08e9769fcc5f91')).toBe(false);
    expect(matchesCommercialIphoneDiff(comparison(),'a'.repeat(40),c.candidate)).toBe(false);
    expect(approvedGitHubRef('commercial',c.selection)).toBe(c.ref);expect(namedReleaseCandidates('commercial')[0]?.sha).toBe(c.candidate);
    expect(approvedGitHubRef('commercial','client-web-ios-2bdd6989')).toBeNull();expect(approvedGitHubRef('client-production',c.selection)).toBeNull();expect(approvedWebOnlyTarget('commercial')?.id).toBe('commercial');
    expect(approvedWebOnlyTarget('development-test')).not.toBeNull();expect(approvedWebOnlyTarget('client-production')).not.toBeNull();
  });
  it.each(['missing','extra','blob','renamed','duplicate','diverged','commit','merge-base'])('rejects %s changes without guessing',mode=>{
    const x:any=comparison();if(mode==='missing')x.files.pop();if(mode==='extra')x.files.push({filename:'apps/api/src/main.ts',status:'modified'});if(mode==='blob')x.files[0].sha='f'.repeat(40);if(mode==='renamed')x.files[0].previous_filename='apps/web/src/other.css';if(mode==='duplicate')x.files[1]=x.files[0];if(mode==='diverged')x.behind_by=1;if(mode==='commit')x.commits.push({sha:'f'.repeat(40)});if(mode==='merge-base')x.merge_base_commit.sha='f'.repeat(40);
    expect(matchesCommercialIphoneDiff(x,c.baseline,c.candidate)).toBe(false);expect(matchesCommercialIphoneDiff(null,c.baseline,c.candidate)).toBe(false);
  });
});
