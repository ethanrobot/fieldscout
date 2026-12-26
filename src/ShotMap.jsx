import React,{useMemo,useState,useCallback,memo} from 'react'
import {MapPin,ChevronLeft,ChevronRight,Play,LocateFixed,RotateCcw} from 'lucide-react'
import {clock,label,phase,eventLabel} from './data'
import {Pitch,MapHives} from './Arena'
import {isShot,shotOrigin,clamp,release,shotZones,offsetWithinZone} from './scene'

const results=['全部','命中','未中','待定']
const status=e=>e.k==='miss'?2:e.k==='pending'?3:1
const total=list=>list.reduce((n,e)=>n+e.n,0)

// The picker edits the actual field point, independent of the chart's
// optional separation of markers at the same location.
export function OriginPicker({m,t,i,impact,launch,estimatedOrigin,origin,setOrigin}){
  const point=origin||shotOrigin(m,{t,i,impact,launch,estimatedOrigin})
  function pick(evt){
    const p=new DOMPoint(evt.clientX,evt.clientY).matrixTransform(evt.currentTarget.getScreenCTM().inverse())
    setOrigin([p.x,p.y].map(v=>+clamp(v,1,99).toFixed(2)))
  }
  function nudge(evt){
    const delta={ArrowDown:[0,1],ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[evt.key]
    if(!delta)return
    evt.preventDefault()
    setOrigin((point||[50,50]).map((v,j)=>+clamp(v+delta[j],1,99).toFixed(2)))
  }
  return <details className="origin-picker">
    <summary>投射位置 · {origin?'已手动标记':estimatedOrigin?'按轨迹估算':point?'跟随车辆估算':'未定位，点击标记'}</summary>
    <svg viewBox="-2 -2 104 104" className="arena-svg" tabIndex="0" onClick={pick} onKeyDown={nudge} aria-label="点击场地标记出手点，方向键微调">
      <Pitch/><MapHives/>
      {point&&<g transform={`translate(${point.join(' ')})`}>
        <circle r="3.2" stroke="white" fill="#091421" strokeWidth=".6"/>
        <circle r="1.7" fill="#3efbcd"/>
      </g>}
    </svg>
    <div>上方为远端，点击标记出手点。<button type="button" disabled={!origin} onClick={()=>setOrigin(null)}>重置</button></div>
  </details>
}

function attempts(m,stage,focus){
  const list=[]
  const last=new Map()
  let round=0
  m.events.forEach((e,index)=>{
    if(!isShot(e)||focus>=0&&focus!==e.i||stage&&phase(m,e.t)!==stage)return
    const origin=shotOrigin(m,e)
    const prev=last.get(e.i)
    const same=prev && e.t-prev.t<1.5 && phase(m,e.t)===phase(m,prev.t)
    const event={...e,index,origin,round:same?prev.round:round++}
    last.set(e.i,event)
    list.push(event)
  })
  return list
}

function spread(list,actual){
  const placed=[]
  return list.map(e=>{
    let [x,y]=e.origin
    // Keep simultaneous shots selectable. Never use offset locations for bins.
    for(let j=1;!actual&&j<=160&&placed.some(p=>Math.hypot(p.x-x,p.y-y)<3.23);j++){
      const dist=1.65*Math.sqrt(j)
      x=offsetWithinZone(e.origin[0],dist*Math.cos(j*2.4))
      y=offsetWithinZone(e.origin[1],dist*Math.sin(j*2.4))
    }
    const item={...e,x,y}
    placed.push(item)
    return item
  })
}

const ShotGlyph=memo(function ShotGlyph({e,active,select,preview}){
  const state=status(e)
  const title=labelForShot(e)
  return <g transform={`translate(${e.x} ${e.y})`} className="shot-mark" tabIndex="0" role="button"
    aria-label={title} onMouseEnter={()=>preview(e)} onMouseLeave={()=>preview(null)}
    onFocus={()=>preview(e)} onBlur={()=>preview(null)}
    onClick={()=>select(e)} onKeyDown={ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();select(e)}}}>
    <title>{title}</title>
    <circle r="2.05" fill="transparent"/>
    {active&&<circle r="2.42" stroke="#fbda7e" strokeWidth=".43" fill="#0c2331"/>}
    {state===2?<g strokeLinecap="round">
      <path d="M-1 -1L1 1M-1 1L1 -1" stroke="white" strokeWidth="1.12"/>
      <path d="M-1 -1L1 1M-1 1L1 -1" stroke="#ff465c" strokeWidth=".7"/></g>:
      <circle r="1.29" fill={state===1?'#0bd895':'#172635'} stroke="#edf9ff" strokeWidth=".38"/>}
    {e.n>1&&<text x="2" y="-1.2" fill="white" fontSize="2.6" stroke="#071323" strokeWidth=".7" paintOrder="stroke">×{e.n}</text>}
  </g>
})
const labelForShot=e=>e.team+' · '+clock(e.t)+' · '+eventLabel(e)+(e.n>1?' ×'+e.n:'')

const Zones=memo(function Zones({list,select}){
  return shotZones(list).map(({hits,shots,pending,first},k)=>{
    const col=k%3,row=Math.floor(k/3)
    const rate=shots?hits/shots:0
    const percent=!shots?'—':hits===shots?'100%':rate>=.9995?'>99.9%':Number((rate*100).toFixed(1))+'%'
    const name=['左上','上中','右上','左中','中央','右中','左下','下中','右下'][k]
    const details=name+'区 · 命中 '+hits+' · 未中 '+(shots-hits)+' · 待定 '+pending
    return <g key={k} className="shot-zone" aria-label={details} transform={`translate(${col*100/3} ${row*100/3})`} onClick={()=>first&&select(first)} style={{cursor:first?'pointer':'default'}}>
      <title>{details}</title>
      <rect x=".42" y=".42" width="32.5" height="32.5" rx="1.7" fill={!shots?'#0b1422':rate>=.5?'#059c7b':'#bf3b57'} fillOpacity={shots?.58:.5} stroke="#85a9bd" strokeWidth=".23" strokeDasharray="1.2 1"/>
      <text x="16.67" y="16.8" fontSize="5.6" fontWeight="700" fill="white">{percent}</text>
      <text x="16.67" y="22.2" fontSize="3.1" fill="#f0f7ff">{shots?hits+' 中 / '+shots+' 投':pending?pending+' 球待定':'暂无投射'}</text>
    </g>
  })
})

export function ShotMap({m,stage,focus,setFocus,seek,time,replayRound,video}){
  const [mode,setMode]=useState(0),[filter,setFilter]=useState(0)
  const [actual,showActual]=useState(false),[round,changeRound]=useState(0)
  const [over,preview]=useState(null),[selected,activate]=useState(null)
  const list=useMemo(()=>attempts(m,stage,focus).filter(e=>e.origin).map(e=>({...e,team:label(m,e.i)})),[m,stage,focus])
  const rounds=useMemo(()=>{
    const groups=new Map()
    for(const e of list){
      if(!groups.has(e.round))groups.set(e.round,[])
      groups.get(e.round).push(e)
    }
    return [...groups.values()]
  },[list])
  const ordinal=Math.min(round,Math.max(0,rounds.length-1))
  const batch=rounds[ordinal]||[]
  const base=mode===1?batch:list
  const points=useMemo(()=>spread(base.filter(e=>!filter||mode===2||filter===status(e)),actual),[base,filter,actual,mode])
  const current=points.find(e=>e.index===over?.index)||
    points.find(e=>e.index===selected&&Math.abs(e.t-time)<.58)||
    points.find(e=>Math.abs(e.t-time)<.13)
  const side=focus>=0?focus>=2:null
  const select=useCallback((e,jump=true)=>{
    activate(e.index)
    video.current.pause()
    seek(e.t)
    if(jump)video.current.closest('.player').scrollIntoView({block:'center',behavior:'smooth'})
  },[video,seek])
  function showRound(n){
    changeRound(n)
    if(rounds[n]?.length)select(rounds[n][0],false)
  }
  const count=total(base.filter(e=>status(e)!==3))
  return <section className="panel shooting">
    <div className="panelhead"><h2><MapPin/>投射分布</h2>
      <select aria-label="投射队伍" value={focus} onChange={e=>{setFocus(+e.target.value);changeRound(0)}}>
        <option value="-1">全部队伍</option>{m.teams.map((team,i)=><option key={i} value={i}>{label(m,i)}</option>)}
      </select>
    </div>
    <div className="shot-tabs">{['投射点','按轮看','分区命中率'].map((s,j)=><button key={s} aria-pressed={mode===j} onClick={()=>{setMode(j);setFilter(0);if(j===1)showRound(ordinal)}}>{s}</button>)}</div>
    <div className="shot-court">
      <div className="edge">远端</div>
      <svg viewBox="-2 -2 104 104" className="arena-svg" aria-label="射入与未中位置分布">
        <Pitch/>
        <g opacity={mode===2?.32:.78}><MapHives/></g>
        {mode!==2&&<>
          <svg viewBox="0 0 100 100" width="100" height="100" overflow="hidden">
            {[17,33.33,50].map((r,i)=><circle key={r} cx={side==null?50:side?58.85:41.15} cy="50" r={r}
            fill="none" stroke="#829bad" strokeWidth={i===1?.45:.32} strokeDasharray={i===0?'1.4 1.1':'none'} opacity=".55"/>)}
          </svg>
          {mode===1&&<polyline points={points.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#e0f4ff" strokeWidth=".35" strokeDasharray=".85 .65"/>}
          {points.map(e=><ShotGlyph key={e.index} e={e} active={current?.index===e.index} select={select} preview={preview}/>)}
        </>}
        {mode===2&&<Zones list={base} select={select}/>}
      </svg>
      <div className="edge">近端</div>
      {mode!==2&&!points.length&&<span className="blank-map">{!m.tracks.length?'暂无定位数据':'没有对应投射'}</span>}
    </div>
    {mode!==2&&<div className="results">{results.map((s,i)=><button key={s} aria-pressed={i===filter} onClick={()=>setFilter(i)}><i/>{s}</button>)}</div>}
    {mode===1&&rounds.length>0?<div className="rounds">
      <button title="上一轮" disabled={ordinal===0} onClick={()=>showRound(ordinal-1)}><ChevronLeft/></button>
      <span>第 {ordinal+1} / {rounds.length} 轮</span>
      <button title="下一轮" disabled={ordinal>=rounds.length-1} onClick={()=>showRound(ordinal+1)}><ChevronRight/></button>
      <button className="mint" onClick={()=>replayRound(release(batch[0]),batch.at(-1).t)}><Play/>整轮慢放</button>
    </div>:<div className="shot-caption">
      <span>{mode===2?'按出手原位分区 · 命中 / 已判定':current?labelForShot(current):`命中 ${total(base.filter(e=>status(e)===1))} / ${count} · 点击投射点回看`}</span>
      {mode===0&&<button onClick={()=>showActual(!actual)}>{actual?<RotateCcw/>:<LocateFixed/>}{actual?'错开标记':'查看原位'}</button>}
    </div>}
  </section>
}

