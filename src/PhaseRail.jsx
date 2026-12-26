import React from 'react'
import {clock,preciseClock,phaseMarkers} from './data'

export function PhaseRail({m,time,duration=m.duration,seek}){
  const markers=phaseMarkers(m,duration)
  if(!markers.length)return null
  return <div className="phase-rail" role="group" aria-label="比赛阶段">
    {markers.map(p=>{
      const active=time>=p.t && time<(p.end??p.t)
      const title=p.text+' · '+preciseClock(p.t)
      return <div key={p.key} className={'phase-slice phase-'+p.key} style={{left:p.left+'%',width:p.width+'%'}}>
        <button type="button" title={'跳到'+title} aria-label={title} aria-current={active?'time':undefined}
          onClick={e=>{e.stopPropagation();seek(p.t)}}>
          <span>{p.short}{p.key!=='break'&&<span className="suffix">阶段</span>}</span>
          <time>{clock(p.t)}{p.end!=null&&<span className="until"> – {clock(p.end)}</span>}</time>
        </button>
      </div>
    })}
  </div>
}
