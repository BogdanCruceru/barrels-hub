import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { AuthPrincipal } from "@barrels/contracts";
import { listManagerialWorkload, listTasks } from "../api";
import { useShellCounters, useTaskAccessData } from "../attention-overview";
import { taskStatusLabels } from "../TaskSummary";
import { matchesTaskDeadline } from "../task-filters";
import { agenda, personal, type Row } from "./agenda";
import { Icon } from "./CommercialShell";
import { ModeContext } from "./ThemeProvider";
import "./home.css";

export function Ribbon({light}: {light:boolean}){
 const colors=light?['#3d86b1','#097673','#028775']:['#6087de','#4bccc7','#98ffe1']
 return <svg className="ribbon" viewBox="0 0 640 180" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" fill="none">
  <defs>
   <linearGradient id="tide"><stop stopColor={colors[0]} stopOpacity="0"/><stop offset=".33" stopColor={colors[0]}/><stop offset=".62" stopColor={colors[1]}/><stop offset="1" stopColor={colors[2]}/></linearGradient>
   <pattern id="stars" width="21" height="21" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".85" fill={colors[2]} opacity=".28"/></pattern>
  </defs>
  <rect x="236" width="404" height="180" fill="url(#stars)"/>
  {Array.from({length:42},(_,i)=><path key={i} stroke="url(#tide)" opacity={.88-i*.015} strokeWidth={i%8?1:1.55}
   d={`M-12 ${108+i} C 130 ${202-i*2}, 176 ${8+i*4}, 303 ${100+i*.6} S 427 ${-128+i*6}, 563 ${66+i*2.15} Q 610 ${138+i*1.6} 680 ${66+i*2}`}/>)}
  <path d="M22 133Q124 123 241 140T462 71T668 102" stroke="url(#tide)" strokeDasharray="3 5"/>
  {[[304,101],[475,24],[551,115]].map(([x,y])=><g key={x} transform={'translate('+x+' '+y+')'}>
    <circle r="11" stroke={colors[2]} opacity=".35"/><circle r="4" fill={colors[2]}/>
  </g>)}
 </svg>
}



const time = (date: Date) => date.toLocaleTimeString("ro-RO",{hour:"2-digit",minute:"2-digit"});
function deadline(row: Row, now: number) {
  if(!row.task.dueAt) return "Fără termen";
  const date=new Date(row.task.dueAt);
  return matchesTaskDeadline(row.task,"today",now) ? time(date) :
    date.toLocaleDateString("ro-RO",{day:"numeric",month:"short"})+" · "+time(date);
}
export function CommandHome({user,token,quick,children}: {
  user: AuthPrincipal; token: string | null; quick: ReactNode; children: ReactNode;
}) {
  const manager=user.roles.some(role=>["EXECUTIVE_MANAGER","LOCATION_MANAGER","DIVISION_MANAGER"].includes(role));
  const scope=JSON.stringify([user.userId,user.roles,user.locationIds]);
  const load=useCallback(async (key:string)=>manager ? listManagerialWorkload(key)
    : personal(await listTasks(key,{cache:"no-store"}),user.userId),[manager,user.userId]);
  const source=useTaskAccessData(token,load,scope);
  const counters=useShellCounters();
  const { mode }=useContext(ModeContext);
  const [now,tick]=useState(Date.now);
  const [filter,select]=useState("");
  const [opening,setOpening]=useState(false);
  const active=useRef(false);
  const navigate=useNavigate();
  useEffect(()=>{
    active.current=true;
    const update=()=>tick(Date.now());
    const timer=window.setInterval(update,15_000);
    document.addEventListener("visibilitychange",update);
    return ()=>{active.current=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",update);};
  },[]);
  const result=agenda(source.data??[],manager,now);
  const {priority,overdue,blocked,working,verification,upcoming}=result;
  const blockedFirst=!!priority && blocked.includes(priority);
  const view=manager?"/workload":"/tasks";
  const groups = [
    {label:"Întârziate",id:"time",tone:"red",items:overdue},
    ...(manager ? [{label:"Blocate",id:"problem",tone:"amber",items:blocked},
      {label:"De verificat",id:"approval",tone:"green",items:verification}] as const :
      [{label:"În lucru",id:"tasks",tone:"blue",items:working}] as const),
    {label:"Urmează",id:"date",tone:"blue",items:upcoming},
  ] as const;
  const rows=groups.find(g=>g.label===filter)?.items??result.rows;
  const open=async(row:Row)=>{
    if(opening)return;
    setOpening(true);
    try {
      const current=await source.read();
      if(!active.current)return;
      if(!current.some(r=>r.task.id===row.task.id)){source.invalidate();return;}
      navigate("/tasks?taskId="+encodeURIComponent(row.task.id));
    } catch { if(active.current)source.invalidate(); }
    finally { if(active.current)setOpening(false); }
  };
  const inbox=<section className="rt-card">
    <div className="rt-row"><h2>Inbox</h2><Link to="/inbox">{counters?.signalCount!=null ? counters.signalCount+" de urmărit":"Deschide"} →</Link></div>
    <Link className="rt-story" to="/inbox"><i data-tone="amber"><Icon id="inbox"/></i><div>Taskuri și cereri
      <small>{counters?.taskSummary ? counters.taskSummary.active+" taskuri proprii active":"Vezi acțiunile și notificările"}</small></div>›</Link>
    <Link className="rt-story" to="/communications"><i data-tone="blue"><Icon id="chat"/></i><div>Informări
      <small>{counters?.communicationUnread ? counters.communicationUnread+" conversații necitite" :
        counters?.communicationHiddenUnread ? "Există informări necitite":"Conversații cu colegii"}</small></div>›</Link>
  </section>;
  const assistant = <AssistantCard manager={manager}/>;
  return <section className="rt-home">
    <section className="rt-priority">
      <Ribbon light={mode==="light"}/>
      <div>
        <small><Icon id={manager?"pulse":"time"} size={16}/>{manager?"Prioritate managerială":"Prioritatea mea"} · {time(new Date(now))}</small>
        <h1>{priority ? (blockedFirst && priority.task.locationName ? "Blocaj la "+priority.task.locationName : priority.task.title)
          : source.error?"Agenda nu este disponibilă":!source.data?"Se încarcă agenda…":manager?"Nicio intervenție în Workload":"Niciun task activ"}</h1>
        {priority ? <>
          <p>{blockedFirst?priority.task.title+" · ":priority.task.assigneeName+" · "}
            {overdue.includes(priority)?"Termen depășit":verification.includes(priority)?"De verificat":taskStatusLabels[priority.task.status]} · {deadline(priority,now)}</p>
          <button type="button" disabled={opening} className="rt-cta" onClick={()=>void open(priority)}>{blockedFirst?"Vezi blocajul":"Deschide taskul"} <Icon id="next"/></button>
        </> : source.error ? <button type="button" className="rt-cta" onClick={()=>void source.read().catch(()=>{})}>Încearcă din nou</button>
          : <Link className="rt-cta" to={view}>{manager?"Deschide Workload":"Toate taskurile"} →</Link>}
      </div>
    </section>
    {quick}
    <div className="rt-workspace">
      <section className="rt-card rt-agenda">
        <div className="rt-row"><h2>{manager?"Agenda echipei":"Taskurile mele"}</h2><Link to="/tasks">Toate taskurile →</Link></div>
        <div className="rt-metrics" role="group" aria-label="Filtrează agenda">
          {groups.map(g=><button type="button" key={g.label} aria-pressed={filter===g.label}
            disabled={!source.data} onClick={()=>select(filter===g.label?"":g.label)}>
            <i data-tone={g.tone}><Icon id={g.id}/></i>
            <strong>{source.data?g.items.length:"—"}</strong>{g.label}</button>)}
        </div>
        <div className="rt-hint">{manager?<Link to="/workload">Doar din Workload →</Link>:"Doar taskurile proprii."} Urmează azi, inclusiv cele blocate.</div>
        {filter && <button className="rt-clear" type="button" onClick={()=>select("")}>{filter} · {rows.length} ×</button>}
        {!source.data || !rows.length ? <p role="status">{source.error?"Date indisponibile":!source.data?"Se încarcă…":"Niciun task în această selecție."}</p> :
          rows.map(row=><button className="rt-task" type="button" key={row.task.id} disabled={opening} onClick={()=>void open(row)}>
            <span>{deadline(row,now)}</span>
            <div><strong>{row.task.title}</strong><small>{row.task.code} · {row.task.assigneeName}
              {overdue.includes(row)&&<span> · Întârziat</span>}</small></div>
            <b data-tone={blocked.includes(row)?"red":verification.includes(row)?"green":row.task.status==="ASSIGNED"?"amber":"blue"}>
              {verification.includes(row)?"De verificat":row.task.status==="ASSIGNED"?"De preluat":taskStatusLabels[row.task.status]}</b>›
          </button>)}
        {!manager && <Link className="rt-story" to="/communications"><Icon id="chat"/>Vezi informările</Link>}
      </section>
      <div className="rt-stack">{manager?assistant:inbox}{manager?inbox:assistant}</div>
    </div>
    <div className="rt-extras">{children}</div>
  </section>;
}

function AssistantCard({manager}:{manager?:boolean}){
  const ai=(suggest=false)=>window.dispatchEvent(new CustomEvent("report-track:assistant",{detail:{suggest}}));
  const assistant=<section className="rt-card rt-helper">
    <div className="rt-row"><h2><Icon id="ai"/> Asistent AI</h2><button type="button" aria-label="Deschide asistentul" onClick={()=>ai()}>↗</button></div>
    <p>{manager?"Consultă termenele și blocajele echipei.":"Consultă instrucțiunile și termenele tale."}</p>
    <button className="rt-suggest" type="button" onClick={()=>ai(true)}>Ce necesită atenție? <Icon id="next"/></button>
  </section>;

  return assistant;
}

export function OperationsAside({priority,open}:{priority?: {title:string;reason:string};open?:()=>void}){
  return <aside className="rt-aside rt-home" aria-label="Context operațional">
    {priority && open && <section className="rt-card">
      <h2><Icon id="pulse"/> Prioritate în listă</h2>
      <p>{priority.title}</p>
      <p className="muted">{priority.reason}</p>
      <button className="rt-cta" type="button" onClick={open}>Vezi taskul →</button>
    </section>}
    <AssistantCard/>
  </aside>;
}
