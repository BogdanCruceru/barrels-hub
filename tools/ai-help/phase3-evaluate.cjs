"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { appendFileSync, openSync, closeSync, readFileSync } = require("node:fs");
const { performance } = require("node:perf_hooks");
const { join, resolve } = require("node:path");
const { api, assertLab, requestCode, taskCode, verifyEnvironment } = require("./phase3-fixture.cjs");

const apiBase = "http://127.0.0.1:4188/api/v1";
const labPath = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "ReportTrackAI-DevTest-Phase2-Lab", "phase3");
const stopStatuses = new Set(["timeout", "access_changed", "budget", "busy", "duplicate", "disabled", "unavailable", "upstream_auth", "upstream_quota", "invalid"]);
const fact = (reply,id) => reply.result?.facts.find(item=>item.id===id)?.value;
const has = (reply, codes) => JSON.stringify(reply.result?.tables ?? []).includes(JSON.stringify(codes));
const rowCodes = reply => (reply.result?.tables[0]?.rows ?? []).map(row=>row.cells[0]).sort();
const equals = (value, expected) => JSON.stringify(value)===JSON.stringify(expected);
const tests = [
  ["a","tasks","Ce taskuri restante îmi sunt atribuite mie?", reply => fact(reply,"total")===2 && equals(rowCodes(reply),[taskCode(1),taskCode(2)]), "taskuri proprii"],
  ["a","tasks","Dar numai cele blocate?", reply => fact(reply,"total")===1 && equals(rowCodes(reply),[taskCode(2)]), "continuare blocaje"],
  ["a","tasks","Care dintre ele au termenul depășit?", reply => fact(reply,"total")===0, "continuare cu intersecție"],
  ["a","requests","Care este starea sesizării P3-R04?", reply => equals(rowCodes(reply),[requestCode(4)]) && has(reply,"ASSIGNED"), "stare sesizare"],
  ["dno","workload","Ce taskuri din Workload necesită intervenție?", reply => equals(rowCodes(reply),[taskCode(1),taskCode(2)]), "Workload autorizat"],
  ["exns","inbox","Ce aprobări așteaptă decizia mea?", reply => equals(rowCodes(reply),[requestCode(3),requestCode(5)]), "aprobări în așteptare"],
  ["exns","reports","Pregătește un raport pentru luna aceasta față de luna trecută, cu taskuri și cereri pe locații.", reply =>
    fact(reply,"current_tasks")===5 && fact(reply,"previous_tasks")===2 && fact(reply,"current_requests")===10 &&
    fact(reply,"current_resolution_hours")===72 && fact(reply,"previous_resolution_hours")===24, "comparație lunară"],
  ["exns","reports","Fă-mi un raport de taskuri din ultimele 30 de zile, grupat pe divizia responsabilă.", reply =>
    fact(reply,"current_tasks")===5 && has(reply,"Divizie responsabilă") && has(reply,"OPS") && has(reply,"TECH"), "grupare divizii"],
  ["a","inbox","Ce situații din Inbox necesită intervenția mea?", reply =>
    Number.isInteger(fact(reply,"inbox_actions")) && fact(reply,"inbox_actions")>0, "Inbox personal"],
  ["a","requests","Ce sesizări nerezolvate pot vedea?", reply => fact(reply,"total")===4 && equals(rowCodes(reply),
    [requestCode(1),requestCode(2),requestCode(4),requestCode(12)]), "filtru sesizări"],
];

async function web(path, token, body) {
  const response = await fetch(apiBase + path, {
    method: body === undefined ? "GET" : "POST", redirect: "error", cache: "no-store",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "Content-Type":"application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(195_000),
  });
  return { http: response.status, json: await response.json() };
}

function auditPath(name = "real-evaluation.jsonl") {
  assert.ok(labPath && resolve(process.env.AI_HELP_PHASE3_ARTIFACTS ?? "")===resolve(labPath),"Protected evaluation folder identity");
  return join(labPath,name);
}

async function begin(db, count, reservation, expectedAttempts) {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
  try {
    await assertLab(db,true);
    const { rows }=await db.query(`
      WITH history AS (SELECT started_at,state,reserved_nanos,charged_nanos,false phase3 FROM ai_help.attempts
        UNION ALL SELECT started_at,state,reserved_nanos,charged_nanos,true FROM ai_help.phase3_attempts)
      SELECT count(*) FILTER(WHERE state<>'settled')::int pending,count(*) FILTER(WHERE phase3)::int new_count,
        coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE phase3),0)::text total,
        coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE started_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text today,
        coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE started_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text month_nanos
      FROM history`);
    const tally=rows[0];
    const budget=count*reservation;
    assert.equal(tally.pending,0);
    assert.equal(tally.new_count,expectedAttempts);
    assert.ok(Number(tally.total)+budget<=5_000_000_000 && Number(tally.today)+budget<=5_000_000_000 &&
      Number(tally.month_nanos)+budget<=20_000_000_000,"Full evaluation must fit approved limits");
    await db.query("UPDATE ai_help.control SET enabled=true WHERE singleton");
    await db.query("COMMIT");
  } catch(error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

const journalStages = new Set(["route_count","route","synthesis_count","synthesis","guide_count","guide"]);
const journalStates = new Set(["counting","running","unknown","settled"]);
const journalOutcomes = new Set(["answered","clarify","guide","disabled","unavailable","budget","busy","duplicate",
  "timeout","incomplete","invalid","access_changed","upstream_auth","upstream_quota"]);

const stepDispatch = new Set(["sent","not_sent"]);
const narrativeVerdicts = new Set(["accepted","envelope","incomplete","message","schema","unknown_fact","direction","recommendation"]);
const nonnegative = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const decimal = value => typeof value === "string" && /^\d{1,15}$/.test(value) ? value : undefined;
const requestReference = value => typeof value === "string" && /^req_[A-Za-z0-9_-]{1,100}$/.test(value) ? value : undefined;

function redactedEvidence(row) {
  if (!row) return undefined;
  return {
    state: journalStates.has(row.state) ? row.state : undefined,
    outcome: journalOutcomes.has(row.outcome) ? row.outcome : undefined,
    charged_nanos: decimal(row.charged_nanos), response_nanos: decimal(row.response_nanos),
    counted_input: nonnegative(row.counted_input), input_tokens: nonnegative(row.input_tokens),
    output_tokens: nonnegative(row.output_tokens), reasoning_tokens: nonnegative(row.reasoning_tokens),
    duration_ms: nonnegative(row.duration_ms),
    steps: Array.isArray(row.steps) ? row.steps.filter(step => step && journalStages.has(step.step)).map(step => ({
      step: step.step, state: step.finished ? "finished" : step.observed ? "unknown" : step.started ? "started" : "claimed",
      dispatch: stepDispatch.has(step.dispatch) ? step.dispatch : undefined,
      http: nonnegative(step.http), durationMs: nonnegative(step.durationMs), countedInput: nonnegative(step.countedInput),
      input: nonnegative(step.input), output: nonnegative(step.output), reasoning: nonnegative(step.reasoning),
      requestReference: requestReference(step.requestReference),
      narrativeValidation: narrativeVerdicts.has(step.narrativeValidation) ? step.narrativeValidation : undefined,
    })) : undefined,
  };
}

function evaluatedAnswer(http, reply, check, comparative) {
  return http === 200 && reply.status === "answered" && check(reply) &&
    (!comparative || reply.result?.periods?.length === 2 && reply.result.narrative?.interpretations?.length > 0);
}

async function evaluate(db, file, verifiedModel, selected, expectedAttempts) {
  const { operationalReservation } = api("./dist/ai-help/operational-limits.js");

  const { WindowsHelpTransport }=api("./dist/ai-help/help-bridge.js");
  const { configuredHelpProfile }=api("./dist/ai-help/help-provider.js");
  const { aiHelpReplySchema }=api("@barrels/contracts");
  const record=event=>appendFileSync(file,JSON.stringify({timestamp:new Date().toISOString(),...event})+"\n", "utf8");
  const profile=configuredHelpProfile(process.env);
  assert.ok(profile?.model==="gpt-6.2-sol" && profile.effort==="high");
  assert.equal((await assertLab(db)).users,10);
  const anonymous=await web("/help/catalog?screen=tasks&operational=1");
  assert.equal(anonymous.http,401);
  const actors=new Map();
  for(const key of ["a","dno","exns"]){
    const login=await web("/auth/login",undefined,{username:"ai-p3-"+key,pin:process.env.AI_HELP_LAB_PIN});
    if (login.http!==200 && login.http!==201) throw Error("PHASE3_LOGIN");
    assert.equal(typeof login.json.accessToken,"string");
    actors.set(key,{token:login.json.accessToken,last:undefined});
  }
  if (verifiedModel) record({event:"model_evidence_reused",model:verifiedModel.model,http:verifiedModel.http});
  else {
    record({event:"models_start"});
    const models=await new WindowsHelpTransport().models(profile);
    record({event:"models_finish",http:models.http,visible:models.body?.visible===true,model:profile.model,requestReference:models.requestReference});
    assert.equal(models.http,200);
    assert.equal(models.body?.visible,true);
  }
  await begin(db,selected.length,operationalReservation,expectedAttempts);
  const results=[];
  let stopReason;
  try {
    for(const [actor,screen,question,check,label] of selected){
      const ctx=actors.get(actor);
      const catalog=await web("/help/catalog?operational=1&screen="+screen,ctx.token);
      assert.equal(catalog.http,200);
      assert.equal(catalog.json.generationEnabled,true);
      assert.equal(catalog.json.operational?.reports,actor==="exns");
      const follow=question.startsWith("Dar ")||question.startsWith("Care dintre");
      const requestId=randomUUID();
      record({event:"turn_start",label,actor,requestId});
      const started=performance.now();
      let reply,http;
      try {
        const response=await web("/help/questions",ctx.token,{requestId,contextVersion:catalog.json.contextVersion,screen,question,
          operational:true,...(follow&&ctx.last?{operationalContext:ctx.last}:{})});
        http=response.http;
        reply=aiHelpReplySchema.parse(response.json);
      } catch {
        stopReason="turn_transport_unverified";
        break;
      }
      const elapsed=Math.round(performance.now()-started);
      const evidence=(await db.query("SELECT state,charged_nanos,response_nanos,counted_input,input_tokens,output_tokens,reasoning_tokens,duration_ms,steps,outcome FROM ai_help.phase3_attempts WHERE request_id=$1",[requestId])).rows[0];
      const accepted = evaluatedAnswer(http, reply, check, label === "comparație lunară");
      const metrics=redactedEvidence(evidence);
      record({event:"turn_finish",label,actor,requestId,http,elapsed,accepted,status:reply.status,evidence:metrics});
      results.push({label,actor,status:reply.status,accepted,elapsed,evidence:metrics});
      if(reply.result) ctx.last=reply.result.filters;
      if(!evidence || evidence.state!=="settled" || stopStatuses.has(reply.status)){
        stopReason=evidence?.state==="unknown"?"unreconciled_attempt":reply.status;
        break;
      }
    }
  } finally {
    await db.query("UPDATE ai_help.control SET enabled=false WHERE singleton");
    const { enabled }=await assertLab(db);
    if(enabled) throw Error("PHASE3_DISPATCH_PAUSE");
    const tally=(await db.query("SELECT count(*)::int attempts,count(*) FILTER(WHERE state<>'settled')::int not_settled,coalesce(sum(coalesce(charged_nanos,reserved_nanos)),0)::text encumbered,coalesce(sum(response_nanos),0)::text estimated_generation FROM ai_help.phase3_attempts")).rows[0];
    record({event:"finish",generationEnabled:false,results:results.length,passed:results.filter(x=>x.accepted).length,stopReason,tally});
    console.log(JSON.stringify({generationEnabled:false,results,stopReason,tally}));
  }
  if(stopReason || results.length!==selected.length || results.filter(x=>x.accepted).length/selected.length<0.9) process.exitCode=1;
}

async function main(){
  verifyEnvironment();
  if (process.env.AI_HELP_PHASE3_LOCAL!=="true"||process.env.AI_HELP_EXPECTED_PHASE3_CAP_NANOS!=="5000000000"||
      !/^\d{4}$/.test(process.env.AI_HELP_LAB_PIN??"")) throw Error("PHASE3_PROFILE");
  let file=auditPath();
  let verifiedModel;
  let selected=tests;
  let expectedAttempts=0;
  const mode=process.argv[2];
  if (mode==="--resume-after-models" || mode==="--qualify-personal-inbox-fix") {
    const past=readFileSync(file,"utf8").trim().split(/\r?\n/).map(line=>JSON.parse(line));
    if(past[0]?.event!=="models_start" || past[1]?.event!=="models_finish" ||
        past[1].http!==200 || past[1].visible!==true || past[1].model!=="gpt-6.2-sol") throw Error("PHASE3_PREVIOUS_ATTEMPT");
    verifiedModel=past[1];
    if(mode==="--resume-after-models" && past.length!==2) throw Error("PHASE3_PREVIOUS_ATTEMPT");
    if(mode==="--qualify-personal-inbox-fix"){
      const finish=past.at(-1);
      const failures=past.filter(row=>row.event==="turn_finish" && !row.accepted);
      const known=["aprobări în așteptare","Inbox personal"];
      if(finish?.event!=="finish" || finish.results!==10 || finish.passed!==8 || finish.tally?.not_settled!==0 ||
          finish.generationEnabled!==false || failures.length!==2 ||
          failures.some(row=>!known.includes(row.label)||row.evidence?.outcome!=="clarify"||row.evidence?.state!=="settled")){
        throw Error("PHASE3_PREVIOUS_ATTEMPT");
      }
      expectedAttempts=finish.results;
      selected=tests.filter(test=>known.includes(test[4])).map(test=>[
        test[0],test[1],test[0]==="exns"?"Care sunt aprobările în așteptare care îmi revin?":"Ce elemente din Inbox așteaptă o acțiune de la mine?",
        test[3],test[4],
      ]);
      file=auditPath("real-evaluation-inbox-fix.jsonl");
      closeSync(openSync(file,"wx"));
    }
  } else {
    if(mode) throw Error("PHASE3_EVALUATION_MODE");
    closeSync(openSync(file,"wx"));
  }
  const { Client }=api("pg");
  const db=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:2500});
  await db.connect();
  try { await evaluate(db,file,verifiedModel,selected,expectedAttempts); }
  finally { await db.end(); }
}
if (require.main === module) main().catch(error=>{
  const issue=error.code??error.message;
  console.error(typeof issue==="string"&&/^(?:PHASE3_[A-Z_]+|[0-9A-Z]{5})$/.test(issue)?issue:"PHASE3_EVALUATION_UNVERIFIED");
  process.exitCode=1;
});

module.exports = { evaluatedAnswer, redactedEvidence };
