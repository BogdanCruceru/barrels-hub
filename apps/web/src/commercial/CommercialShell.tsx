import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useLocation } from "react-router-dom";
import type { AuthPrincipal } from "@barrels/contracts";
import { appNavigationState } from "../app-navigation";
import { InstallAppButton } from "../pwa";
import { Identity } from "./Identity";
import { ThemeSwitch } from "./ThemeSwitch";
import "./shell.css";

const paths = {
  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
  requests: "M5 2h10l4 4v16H5ZM14 2v6h5M8 12h8m-8 4h6",
  tasks: "m3 6 2 2 4-5M12 6h9M3 14l2 2 4-5m3 3h9M3 21h18",
  inbox: "M3 13 6 4h12l3 9v7H3ZM3 13h5l2 3h4l2-3h5",
  work: "M3 3v18h18M8 15v-5m5 5V4m5 11V8",
  chat: "M3 3h12v10H7l-4 3ZM10 16v2h7l4 3V9h-3",
  ai: "m10 3 2 7 7 2-7 2-2 7-2-7-7-2 7-2ZM19 2v6m-3-3h6",
  report: "M2 17 9 10l5 4 8-10M5 18v3m5-7v7m5-4v4m5-10v10",
  admin: "M2 7h3m6 0h11M2 17h11m6 0h3M5 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0m8 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  problem: "M10 4 2 19q-1 2 2 2h16q3 0 2-2L14 4q-2-3-4 0M12 9v5m0 3v.1",
  approval: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12l3 3 5-6",
  idea: "M9 18h6m-5 4h4M9 15c0-3-4-3-4-7a7 7 0 0 1 14 0c0 4-4 4-4 7",
  time: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6h4",
  date: "M3 5h18v16H3ZM3 10h18M8 2v6m8-6v6M7 14h1m4 0h1m4 0h1M7 17h1m4 0h1",
  next: "M3 12h17m-6-6 6 6-6 6",
  pin: "M4 10a8 8 0 0 1 16 0q0 5-8 12Q4 15 4 10Zm5 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M5 5l14 14M5 19 19 5",
  logout: "M10 4H3v16h7m-1-8h12m-5-5 5 5-5 5",
  pulse: "M1 12h6l3-10 4 20 3-10h6",
};
export function Icon({id, size=19}: {id: keyof typeof paths; size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[id]}/></svg>;
}

type Props = {
  user: AuthPrincipal;
  manager: boolean;
  ai: ReactNode;
  navRef: RefObject<HTMLElement | null>;
  logout(): Promise<void>;
  active?: number;
  overdue?: number;
  signals?: number;
  messages?: number;
};
export function CommercialShell({user,manager,ai,navRef,logout,active,overdue,signals,messages}: Props) {
  const route=useLocation();
  const state=appNavigationState(route);
  const path=route.pathname.replace(/\/$/,"")||"/";
  const executive=user.roles.includes("EXECUTIVE_MANAGER");
  const [menu,show]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const popup=useRef<HTMLDivElement>(null);
  const [now,tick]=useState(()=>new Date());
  useEffect(()=>{
    const timer=window.setInterval(()=>tick(new Date()),30_000);
    return ()=>window.clearInterval(timer);
  },[]);
  useEffect(()=>show(false),[route.key]);
  useEffect(()=>{
    if(!menu)return;
    const cancel=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){show(false);toggle.current?.focus();}
    };
    const away=(e:Event)=>{
      if(e.target instanceof Node && !popup.current?.contains(e.target) && !toggle.current?.contains(e.target))show(false);
    };
    popup.current?.querySelector("a")?.focus();
    document.addEventListener("keydown",cancel);
    document.addEventListener("pointerdown",away);
    document.addEventListener("focusin",away);
    return ()=>{
      document.removeEventListener("keydown",cancel);
      document.removeEventListener("pointerdown",away);
      document.removeEventListener("focusin",away);
    };
  },[menu]);
  const destinations: [string,string,keyof typeof paths][]=[
    ["/","Acasă","home"],["/requests","Cereri","requests"],["/tasks","Taskuri","tasks"],["/inbox","Inbox","inbox"],
  ];
  if(manager) destinations.push(["/workload","Workload","work"]);
  destinations.push(["/communications","Informări","chat"]);
  if(executive) destinations.push(["/admin/reports","Rapoarte","report"],["/admin/users","Administrare","admin"]);
  const link=([href,label,icon]: typeof destinations[number])=>{
    const current=path===href || (icon==="admin" && path.startsWith("/admin/") && path!=="/admin/reports")
      || (icon==="chat" && path.startsWith("/communications/")) || (icon==="home" && path==="/new");
    return <Link key={href} to={href} state={state} className={"rt-nav-"+icon}
      onClick={()=>show(false)} aria-current={current?"page":undefined}>
      <Icon id={icon}/><span>{label}</span>
      {icon==="tasks" && !!active && <b className={overdue?"late":""} aria-label={active+" taskuri active"}>{active}</b>}
      {icon==="inbox" && !!signals && <b aria-label={signals+" elemente de urmărit"}>{signals}</b>}
      {icon==="inbox" && !!messages && <b className="messages" aria-label={messages+" conversații necitite"}>{messages}</b>}
    </Link>;
  };
  const logoutButton=<button type="button" onClick={()=>void logout()}><Icon id="logout"/>Ieșire</button>;
  const person=<div className="rt-person">
    <i aria-hidden="true">{user.displayName.split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase()}</i>
    <div><strong>{user.displayName}</strong><small>{executive?"Executive Manager":manager?"Manager":"Staff"}</small></div>
  </div>;
  return <>
    <header className="rt-header">
      <Link to="/" state={state} className="rt-word" aria-label="Acasă"
        onClick={e=>{if(path==="/"&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)e.preventDefault();}}>
        <Identity className="topbar-logo"/><span>Report <em>&amp;</em> Track</span>
      </Link>
      <span className="rt-sites"><Icon id="pin" size={16}/>{user.locationIds.length} {user.locationIds.length===1?"locație":"locații"}</span>
      <span className="rt-now">{now.toLocaleDateString("ro-RO",{weekday:"long",day:"numeric",month:"long"})} · {now.toLocaleTimeString("ro-RO",{hour:"2-digit",minute:"2-digit"})}</span>
      <ThemeSwitch/>{person}
      <button ref={toggle} type="button" className="rt-menu" aria-label="Meniu" aria-expanded={menu}
        aria-controls={menu?"rt-menu-items":undefined} onClick={()=>show(!menu)}><Icon id={menu?"close":"menu"}/></button>
      {menu && <div className="rt-popup" id="rt-menu-items" ref={popup}>
        {person}{destinations.map(link)}<InstallAppButton/>{logoutButton}
      </div>}
    </header>
    <nav ref={navRef} className="rt-nav" aria-label="Navigație principală">
      {destinations.slice(0,4).map(link)}
      {destinations.filter(d=>d[2]==="work"||d[2]==="chat").map(link)}
      {ai}
      {destinations.filter(d=>d[2]==="admin"||d[2]==="report").map(link)}
      <div className="rt-nav-foot"><InstallAppButton/>{logoutButton}</div>
    </nav>
  </>;
}
