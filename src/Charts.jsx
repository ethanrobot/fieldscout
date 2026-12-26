import React,{useState} from 'react'
import {TrendingUp,Plus,Crosshair} from 'lucide-react'
import {label,clock,color,stats,phases,hasEdits,phaseMarkers} from './data'
import {PhaseRail} from './PhaseRail'

export function ScoreChart({m,time,seek,open}){
  const [hover,setHover]=useState(null)
  const max=Math.ceil(Math.max(20,...m.scores.flatMap(r=>r.slice(1)))/40)*40
  const x=t=>t/m.duration*100
  const y=n=>100-n/max*100
  const current=hover??time
  const values=m.scores.findLast(row=>row[0]<=current)
  function at(e){
    const rect=e.currentTarget.getBoundingClientRect()
    return Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*m.duration
  }
  return <section className="panel trend">
    <div className="panelhead"><h2><TrendingUp/>比分走势</h2>
      <button className="subtle" onClick={()=>open('score')}><Plus/>记录比分</button>
    </div>
    {m.scores.length?<><div className="plot" onMouseMove={e=>setHover(e.target.closest('.phase-rail')?null:at(e))} onMouseLeave={()=>setHover(null)} onClick={e=>seek(at(e))}>
      <PhaseRail m={m} time={current} seek={seek}/>
      {Array.from({length:6},(_,i)=><div className="hgrid" key={i} style={{top:i*20+'%'}}><span>{max-i*max/5}</span></div>)}
      {Array.from({length:9},(_,i)=><div className={'vgrid '+(i%2?'odd':'')} key={i} style={{left:i*12.5+'%'}}><span>{clock(m.duration*i/8)}</span></div>)}
      {phaseMarkers(m).map(p=><div key={p.key} className={'phase-guide phase-'+p.key} style={{left:p.left+'%',width:p.width+'%'}}/>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="联盟比分随录像时间变化">
        {['red','blue'].map((c,i)=>{
          const pts=m.scores.filter(p=>p[i+1]!=null)
          if(!pts.length)return null
          const line=pts.map(([t,...v],j)=>(j?'H'+x(t)+'V':'M'+x(t)+' ')+y(v[i])).join(' ')+' H100'
          return <g key={c}>
            <defs><linearGradient id={c} x1="0" x2="0" y1="0" y2="1"><stop stopColor={`var(--${c})`} stopOpacity=".32"/><stop offset="1" stopColor={`var(--${c})`} stopOpacity=".025"/></linearGradient></defs>
            <path d={line+' V100 H'+x(pts[0][0])+' Z'} fill={`url(#${c})`}/>
            <path d={line} fill="none" stroke={`var(--${c})`} strokeWidth="2.8" vectorEffect="non-scaling-stroke"/>
          </g>
        })}
      </svg>
      {['red','blue'].map((c,i)=>{
        const last=m.scores.at(-1)[i+1]
        return last!=null && <b key={c} className={'end '+c} style={{top:y(last)+'%',right: i&& Math.abs(last-m.scores.at(-1)[1])<max*.15?'30px':'-24px'}}>{last}</b>
      })}
      <div className="cursor" style={{left:x(current)+'%'}}>
        {hover!=null && <div className={'tip '+(x(current)>70?'flip':'')}>{clock(current)}　{values?.[1]??'—'} : {values?.[2]??'—'}</div>}
      </div>
    </div><div className="legend"><span className="red">红方联盟</span><span className="blue">蓝方联盟</span></div></>:<>
      <PhaseRail {...{m,time,seek}}/><div className="empty">尚无比分，点击「记录比分」补录</div>
    </>}
  </section>
}

export function Accuracy({m,stage,setStage,focus,setFocus}){
  return <section className="panel accuracy">
    <div className="panelhead"><h2><Crosshair/>命中率对比</h2>
      <span className="muted">阶段</span><select aria-label="命中率阶段" value={stage} onChange={e=>setStage(+e.target.value)}>{phases.map((s,i)=><option key={i} value={i}>{s}</option>)}</select>
    </div>
    <div className="bars">{m.teams.map((team,i)=>{
      const s=stats(m,i,stage)
      return <button type="button" key={i} className={'bar '+color(i)} aria-pressed={focus===i} onClick={()=>setFocus(focus===i?-1:i)} title="聚焦此队的沙盘、视频和投射点">
        <b className="chip">{label(m,i)}</b>
        <div><div style={{width:s.shots?s.rate:0}}/></div>
        <b>{s.rate}</b><span>{s.hits} / {s.shots}</span>
      </button>
    })}</div>
    <div className="note">{m.teams.some((_,i)=>hasEdits(m,i,stage))?'含手动校正的汇总数 · 投射图只展示已定位的逐球记录':'点击队伍聚焦 · 阶段筛选同步至投射图'}</div>
  </section>
}

