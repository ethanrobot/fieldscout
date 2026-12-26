import {clamp,hiddenRobots,hiveState,isShot,lerp,nearHigh,positions,shotHive} from './scene.js'

// A correction applies from the paused frame. The next independently
// observed change on that side ends the correction to a hive count.
export function correctTracking(m,t,{swap,marks={},counts}){
  const scene={...m.scene,trackingVersion:3}
  const original=scene.tips||[],before=hiveState(original,t)
  const corrected=counts.map((v,i)=>v!=null&&v!==before[i])
  const until=before.map((n,i)=>original.find(row=>row[0]>t&&row[i+1]!==n)?.[0]??Infinity)
  const at=(s,i)=>corrected[i]&&s>=t&&s<until[i]
  if(corrected.some(Boolean)){
    const stamps=new Set([0,t,...original.map(r=>r[0])])
    scene.tips=[...stamps].sort((a,b)=>a-b).map(s=>[s,...hiveState(original,s).map((n,i)=>at(s,i)?counts[i]:n)])
  }
  const remap=i=>swap&&swap.includes(i)?swap[0]+swap[1]-i:i
  const patch={scene}
  const bots=Object.keys(marks).map(Number)
  if(swap||bots.length){
    const stamps=new Set([...m.tracks.map(row=>row[0]),t])
    if(swap&&t>.001)stamps.add(t-.001)
    patch.tracks=[...stamps].sort((a,b)=>a-b).map(s=>{
      const points=positions(m.tracks,s)
      return [s,...points.map((_,i)=>{
        const p=points[s>=t?remap(i):i]
        if(!marks[i]||swap&&s<t)return p
        const weight=clamp(1-Math.abs(s-t)/.75,0,1)
        return p.map((v,k)=>lerp(v,marks[i][k],weight))
      })]
    })
    scene.visibility=[]
    for(const [s] of patch.tracks){
      const old=hiddenRobots(m.scene,s)
      let mask=0
      for(let i=0;i<4;i++){
        if(marks[i]&&Math.abs(s-t)<.35)continue
        if(old&(1<<(s>=t?remap(i):i)))mask|=1<<i
      }
      if(mask!==(scene.visibility.at(-1)?.[1]??0))scene.visibility.push([s,mask])
    }
    if(swap)scene.cuts=[...(scene.cuts||[]),t]
  }
  patch.events=m.events.map(e=>{
    if(e.source!=='vision')return e
    const i=e.t>=t?remap(e.i):e.i
    const next={...e,i}
    if(isShot(e)){
      const side=shotHive(e)
      next.hive=side
      if(at(e.t,side))next.hiveEnd=nearHigh(counts[side],side)?'near':'far'
      if(marks[i]&&Math.abs(e.t-t)<.75)delete next.estimatedOrigin
    }
    return next
  })
  return patch
}
