import React,{memo} from 'react'
import {label} from './data'
import {paint,ballColors,badges,camera,positions,nearHigh,hiddenRobots} from './scene'

const TRAIL_STEP=.065
const VIDEO_TRAIL=Math.round(1/TRAIL_STEP)+1
const MAP_TRAIL=Math.round(2.2/TRAIL_STEP)+1

export const Pitch=memo(function Pitch(){
  return <g>
    <rect x="-2" y="-2" width="104" height="104" rx="3" fill="#091421"/>
    <rect width="100" height="100" fill="#182633" stroke="#5b707e" strokeWidth=".38" rx="1"/>
    {[1,2,3,4,5].map(k=><path key={k} d={`M0 ${k*100/6}h100 M${k*100/6} 0v100`} stroke="#344655" strokeWidth=".25"/>)}
    <path d="M0 99.2h16.67M83.33 .8H100" stroke="#ff5366" strokeWidth="1.55" opacity=".68"/>
    <path d="M83.33 .8H100" stroke="#3079be" strokeWidth="1.55"/>
    <rect y="16.67" width="7.8" height="16.67" rx=".5" stroke="#ff4a60" fill="#ff4258" fillOpacity=".14" strokeWidth=".36"/>
    <rect x="92.2" y="66.67" width="7.8" height="16.67" rx=".5" stroke="#369eff" fill="#268fff" fillOpacity=".15" strokeWidth=".36"/>
    {[[1.55,57.8],[33.33,1.55],[98.45,42.2],[66.67,98.45]].map(([x,y])=><g key={x}>
      <circle cx={x} cy={y} r="1.56" fill="#142c2d" stroke="#7eb49f" strokeWidth=".42"/>
      <circle cx={x} cy={y} r=".52" fill="#97e5be"/>
    </g>)}
    <rect x="32.8" y="36.4" width="34.4" height="27.2" rx="1.8" stroke="#526979" strokeWidth=".4" fill="#0a1724"/>
  </g>
})

const Hives=memo(function Hives({red,blue,compact=false}){
  return [red,blue].map((n,i)=>{
    const near=nearHigh(n,i)
    const line=i?'#74c8ff':'#ff8897',fill=i?'#1565b5':'#bf304c'
    return <g key={i} transform={`translate(${i?58.85:41.15} 50)`} fontWeight="bold">
      <path d="M-7.6 0H7.6" stroke="#abbecd" strokeWidth=".4"/>
      {[-7.5,7.5].map(x=><circle key={x} cx={x} r=".75" stroke="#b2c7d7" strokeWidth=".42" fill="#13212f"/>)}
      {[-1,1].map(side=>{
        const high=n!=null && (side===1)===near
        return <g key={side}>
          <path transform={`scale(${high?1:.69} ${side*(high?1:.86)})`} d="M-5.9 3.55L-6.7 10.3L0 12.55L6.7 10.3L5.9 3.55Z"
            stroke={line} strokeDasharray={high?'none':'1.4 .9'} strokeWidth={high?.65:.49} fill={high?fill:'#192c40'} opacity={high?1:.63} strokeLinejoin="round"/>
          {!compact&&<text y={side*(high?7.4:6.5)} dominantBaseline="central" fontSize={high?4.75:3.85} fill={high?'white':'#adc2d3'}>{n==null?'?':high?'高':'低'}</text>}
        </g>
      })}
      <rect x="-6.25" y="-3.1" width="12.5" height="6.2" rx="1.55" stroke={line} strokeWidth=".4" fill="#091421"/>
      <text y="0" dominantBaseline="central" fontSize="4.15" fill="white">{compact?(i?'蓝':'红'):(n??'—')+' 翻'}</text>
    </g>
  })
})

function Tilt({n,i}){
  const c=i?'#52acff':'#ff6673'
  const near=nearHigh(n,i)
  return <g transform={`translate(${i?75.7:24.3} 0)`}>
    <rect x="-25.6" y="103.65" width="51.2" height="14" rx="1.8" fill={i?'#11273b':'#2b1f2a'}/>
    <text y="108.25" fontSize="3.2" fontWeight="700" fill="white">
      <tspan fill={c}>{i?'蓝筐':'红筐'}</tspan><tspan dx="1.6">{n==null?'待识别':near?'近端高':'远端高'}</tspan>
    </text>
    <path d="M-7.7 113H7.7" stroke="#7992a4" strokeDasharray=".75 .7" strokeWidth=".18"/>
    <path d="M-1.9 116.6L0 113L1.9 116.6Z" fill="#435366"/>
    <text x="-11.3" y="114.1" fontSize="2.65" fontWeight="600" fill="#c4d1df">远</text>
    <text x="11.3" y="114.1" fontSize="2.65" fontWeight="600" fill="#c4d1df">近</text>
    <g transform={`translate(0 113) rotate(${n==null?0:near?-23:23})`} fill={c}>
      <path d="M-7 0H7" stroke={c} strokeWidth=".6"/>
      <rect x="-7.5" y="-.88" width="3.2" height="1.76" rx=".2"/>
      <rect x="4.3" y="-.88" width="3.2" height="1.76" rx=".2"/>
      <circle r=".89" stroke="#d6e4f1" strokeWidth=".45" fill="#0b1928"/>
    </g>
  </g>
}

export function Flight({flight,top=false}){
  const {e,u,path,alpha,c}=flight
  const tone=ballColors[c],r=top?1.14:5.1
  const [x,y]=path(u,top)
  const trail=Array.from({length:26},(_,i)=>path(u*i/25,top))
  const points=trail.map(p=>p.join(',')).join(' ')
  return <g className="flight" opacity={alpha} strokeLinecap="round" strokeLinejoin="round" fill="none" pointerEvents="none">
    <g strokeDasharray={top?'1.65 1.55':'6 7'}>
      <polyline points={points} stroke="#081421" strokeWidth={r*.86} opacity=".56"/>
      <polyline points={points} stroke={tone} strokeWidth={r*.56}/>
    </g>
    <circle cx={x} cy={y} r={r*2.1} fill={tone} opacity=".23"/>
    <circle cx={x} cy={y} r={r} fill={tone} stroke="#fff" strokeWidth={r*.22}/>
    {u===1&&<circle cx={x} cy={y} r={r*(1.5+3*(1-alpha))} stroke={e.k==='miss'?'#ff5965':e.k==='pending'?'#afc8de':'#42ffbd'} strokeWidth={r*.38}/>}
  </g>
}

export function Arena({model,m,focus,choose,toggle}){
  const {points,trail,tips,balls,air,hidden,cut}=model
  const labels=badges(points.map(([x,y])=>[x,y,8.45]),16.1,6.1,[.4,.4,99.6,99.6],[[41,50],[59,50]],balls.map(p=>p.point))
  return <div className="tactical" onClick={toggle}>
    <svg viewBox="-2 -2 104 126" className="arena-svg" role="img" aria-label="俯视沙盘，顶部为远端">
      <Pitch/>
      <Hives red={tips[0]} blue={tips[1]}/>
      {[0,1].map(i=><Tilt key={i} n={tips[i]} i={i}/>)}
      <text x="50" y="121.3" fontSize="2.52" fill="#aebfce">上方为远端，下方靠镜头。转轴显示累计翻转次数（含自动）。</text>
      {points.map((_,i)=>hidden&(1<<i)?null:<g key={i} fill={paint[i]} opacity={focus<0||focus===i?1:.23}>
        {trail.map((row,j)=>j<cut[i]?null:<circle key={j} cx={row[i][0]} cy={row[i][1]} r=".73" opacity={.08+.74*j/trail.length}/>)}
      </g>)}
      {balls.map(({id,c,point:[x,y]})=><g key={id} data-ball={id}>
        <circle cx={x} cy={y} r=".94" fill={ballColors[c]} stroke="#0b121e" strokeWidth=".36"/>
        <circle cx={x-.26} cy={y-.27} r=".27" fill="white" opacity=".72"/>
      </g>)}
      {points.map(([x,y],i)=>{
        if(hidden&(1<<i))return null
        const [lx,ly]=labels[i],active=focus<0||focus===i
        return <g key={i} opacity={active?1:.28} onClick={e=>{e.stopPropagation();choose(i)}} className="bot" fontWeight="bold">
          <rect x={x-3.65} y={y-3.65} width="7.3" height="7.3" rx="1.48" stroke="#eaf6ff" strokeWidth=".36" fill={paint[i]}/>
          <rect x={x-2.36} y={y-2.1} width="4.72" height="4.2" rx=".65" fill="#081524"/>
          <circle cx={x} cy={y} r="1.02" fill={paint[i]}/>
          {active&&<><path d={`M${x} ${y}L${lx} ${ly}`} stroke={paint[i]} strokeWidth=".25"/>
          <rect x={lx-8.05} y={ly-3.05} rx="1.35" width="16.1" height="6.1" fill="#091321" stroke={paint[i]} strokeWidth=".38"/>
          <text x={lx} y={ly} fontSize="4.25" fill="white" dominantBaseline="central">{label(m,i)}</text></>}
        </g>
      })}
      {air.map((f,j)=><Flight key={j} flight={f} top/>)}
    </svg>
    {!points.length&&<div className="no-track">缺少场地轨迹</div>}
  </div>
}

export function CameraEffects({m,model,focus,choose}){
  const {points,trail,balls,air,tips,hidden,cut}=model
  const [w,h]=m.scene?.size||[960,448]
  const [[sx,kx,dx],[ky,sy,dy]]=m.scene?.crop||[[1,0,0],[0,1,0]]
  const bots=points.map(camera)
  const size=bots.map(([,y])=>Math.min(44,18+(y-270)*.166))
  const labels=badges(bots.map(([x,y],i)=>[x,y-size[i]*1.58,24+size[i]*.33]),65,21,[98,109,862,430],bots,balls.map(p=>[p.px,p.py]))
  return <svg className="tracking" aria-label="视频追踪特效" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={m.media==='sample'?'xMidYMid slice':'xMidYMid meet'}>
    <g transform={`matrix(${sx} ${ky} ${kx} ${sy} ${dx} ${dy})`}>
      {tips.map((n,i)=>n==null&&!m.scene?.calibration?null:<g key={i}
        transform={`translate(${m.scene?.hiveX?.[i]??(i?516:448)} ${(m.scene?.hiveY?.[i]??180)-53}) scale(${sx<0?-1:1} 1)`}
        className="hive-label" fontSize="12" fontWeight="700" pointerEvents="none">
        {m.scene?.calibration&&<path d="M-27 48v-7h7 M20 41h7v7 M-27 58v7h7 M20 65h7v-7"
          stroke={i?'#64caff':'#ff7887'} strokeWidth="1.8" fill="none"/>}
        <path d="M0 9v8l-3-3m3 3 3-3" fill="none" stroke={i?'#64caff':'#ff7887'} strokeWidth="1.6"/>
        <rect x="-26" y="-10" width="52" height="19" rx="4" fill="#091422" fillOpacity=".92"
          stroke={i?'#64caff':'#ff7887'} strokeWidth="1.25"/>
        <text y="4" fill="white">{i?'蓝':'红'}{n==null?'巢':' '+n+' 翻'}</text>
      </g>)}
      {bots.map((_,i)=>{
        if(hidden&(1<<i))return null
        const past=trail.slice(Math.max(cut[i],trail.length-VIDEO_TRAIL)).map(row=>camera(row[i]))
        return <g key={i} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={focus<0||focus===i?1:.14}>
          {past.slice(1).map(([x,y],j)=>{
            const strength=(j+1)/(past.length-1)
            return <g key={j} opacity={strength*strength}>
              <path d={`M${past[j]}L${x} ${y}`} stroke={paint[i]} strokeWidth="5.5" opacity=".36"/>
              <path d={`M${past[j]}L${x} ${y}`} stroke={paint[i]} strokeWidth="2.15"/>
            </g>
          })}
        </g>
      })}
      {balls.map(({id,px,py,r,c})=><g key={id} data-ball={id} transform={`translate(${px} ${py})`} fill="none">
        <circle r={r+1} stroke="#0e1321" strokeWidth="2.5" opacity=".75"/>
        <circle r={r+1} stroke={ballColors[c]} strokeWidth="1.35"/>
        <circle r={r+1.8} stroke={ballColors[c]} strokeWidth="1.6" opacity=".25"/>
      </g>)}
      {air.map((f,j)=><Flight key={j} flight={f}/>)}
      {bots.map(([x,y],i)=>{
        if(hidden&(1<<i))return null
        const a=size[i],b=a*1.54,[lx,ly]=labels[i],tone=paint[i]
        const corners=`M${-a} -7v7h10 M${a} -7v7h-10 M${-a} ${-b+9}v-9h10 M${a} ${-b+9}v-9h-10`
        return <g className="target" key={i} opacity={focus<0||focus===i?1:.22} onClick={ev=>{ev.stopPropagation();choose(i)}}>
          <g transform={`translate(${x} ${y})`} stroke={tone} fill="none">
            <ellipse rx={a*1.07} ry={a*.29} fill={tone} fillOpacity=".16" strokeWidth="5" strokeOpacity=".24"/>
            <ellipse rx={a*1.07} ry={a*.29} strokeWidth="1.65"/>
            <path d={corners} strokeWidth="5" strokeOpacity=".34"/>
            <path d={corners} strokeWidth="2.2"/>
            <rect x={-a} y={-b} width={a*2} height={b} fill={tone} fillOpacity=".06" strokeOpacity=".23"/>
          </g>
          <path d={`M${x} ${y-b}L${lx} ${ly}`} stroke={tone} strokeWidth="1.6"/>
        </g>
      })}
      {labels.map(([lx,ly],i)=>{
        if(hidden&(1<<i))return null
        const tone=paint[i]
        return <g className="target-label" key={i} opacity={focus<0||focus===i?1:.32} onClick={ev=>{ev.stopPropagation();choose(i)}}>
          <rect x={lx-31} y={ly-10.5} width="62" height="21" rx="4" fill="#06101e" fillOpacity=".92" stroke={tone} strokeWidth="1.6"/>
          <rect x={lx-28} y={ly-6} width="3" height="12" rx="1" fill={tone}/>
          <text transform={sx<0?`translate(${2*lx+5} 0) scale(-1 1)`:undefined}
            x={lx+2.5} y={ly+.6} textAnchor="middle" dominantBaseline="central" fill="white" fontSize="15" fontWeight="750">{label(m,i)}</text>
        </g>
      })}
    </g>
  </svg>
}

export function snapshot(m,t,balls,air,tips){
  const cut=[0,0,0,0]
  const start=(m.scene?.cuts||[]).reduce((s,n)=>n<=t?Math.max(s,n):s,-Infinity)
  const trail=Array.from({length:MAP_TRAIL},(_,i)=>{
    const stamp=t-(MAP_TRAIL-1-i)*TRAIL_STEP,mask=stamp<start?15:hiddenRobots(m.scene,stamp)
    for(let k=0;k<4;k++)if(mask&(1<<k))cut[k]=i+1
    return positions(m.tracks,stamp)
  })
  return {points:trail.at(-1),trail,tips,balls,air,cut,hidden:hiddenRobots(m.scene,t)}
}

export function MapHives(){
  return <Hives compact red={null} blue={null}/>
}

