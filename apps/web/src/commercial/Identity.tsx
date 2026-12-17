import { useContext } from "react";
import { ModeContext } from "./ThemeProvider";
import { brand } from "../brand";

export function Identity({className}: {className: string}) {
  const { mode } = useContext(ModeContext);
  return <img className={className} width={40} height={40}
    src={mode === "light" ? "/branding/report-track/cplus/reper-light.svg" : brand.logo.src} alt={brand.logo.alt} />;
}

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




export function LoginArt(){
  const {mode}=useContext(ModeContext);
  return <div className="rt-art" aria-hidden="true">
    <Ribbon light={mode==="light"}/><span>Report &amp; Track</span>
    <h2>De la sesizare<br/>la verificare.</h2>
  </div>;
}
