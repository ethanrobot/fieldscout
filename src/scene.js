// Replay clock is always in seconds of the original recording.
export const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
export const lerp=(a,b,u)=>a+(b-a)*u
export const paint=['#ff5669','#ff7560','#47acff','#36ddff']
export const ballColors=['#ffe397','#ff796e','#67c3ff']
export const isShot=e=>['pollen','nectar','miss','pending'].includes(e.k)
export const shotHive=e=>e.hive??Number(e.i>=2)
export const shotPiece=e=>e?.k==='pollen'||e?.k==='nectar'?e.k:
  e?.piece??(e?.impact?.[5]?'nectar':'pollen')
// The detector reports a shot when it can classify it. A miss can be
// classified much later in its descent than a hit. Reference both to
// the same height at the hive entrance in the 960 × 448 camera frame.
const RIM_Y=180
const FLIGHT_TO_RIM=.42
export function release(e){
  if(e.launch!=null)return e.launch
  const [,y,,previousY,dt]=e.impact||[]
  const delay=y>previousY && dt>0 && dt<=.21
    ? dt*clamp((y-RIM_Y)/(y-previousY),0,1) : 0
  return Math.max(0,e.t-delay-FLIGHT_TO_RIM)
}

export function indexAt(samples,t){
  let lo=0,hi=samples.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(samples[mid][0]<=t)lo=mid+1
    else hi=mid
  }
  return Math.max(0,lo-1)
}

export function positions(tracks,t){
  if(!tracks?.length)return []
  const i=indexAt(tracks,t),a=tracks[i],b=tracks[i+1]
  if(!b)return a.slice(1)
  const u=clamp((t-a[0])/(b[0]-a[0]||1),0,1)
  return a.slice(1).map(([x,y],k)=>[lerp(x,b[k+1][0],u),lerp(y,b[k+1][1],u)])
}

// Project between the four field corners calibrated in vision.py (960×448)
// and the normalized 0–100 square. Use bottom contacts for floor objects.
export function camera([x,y]){
  const d=254*y/(65800-404*y)
  return [357-206*d+(254+404*d)*x/100,274+152*d]
}
export function floor([x,y]){
  const d=(y-274)/152,w=254+404*d
  return [clamp((x-357+206*d)*100/w,1,99),clamp(658*d*100/w,1,99)]
}
export function pieces(samples,t){
  if(!samples?.length)return []
  const i=indexAt(samples,t),[stamp,list]=samples[i],next=samples[i+1]
  // Choose visibility from the closest measured frame, then interpolate
  // only identical track IDs. Never connect across cuts or long dropouts.
  const span=next?next[0]-stamp:0
  const u=span>0?clamp((t-stamp)/span,0,1):0
  const useNext=u>=.5
  if(Math.abs((useNext?next[0]:stamp)-t)>.19)return []
  const nearby=new Map(span<=.25?(useNext?list:next?.[1]||[]).map(p=>[p[0],p]):[])
  const weight=useNext?1-u:u
  return (useNext?next[1]:list).map(([id,x,y,c])=>{
    const q=nearby.get(id)
    const px=q?lerp(x,q[1],weight):x,py=q?lerp(y,q[2],weight):y
    const r=clamp(2.675+(py-280)*.029,2.6,7)*(c?1.21:1)
    return {id,px,py,r,c,point:floor([px,py+r*.65])}
  })
}

export function hiveState(tips,t){
  if(!tips?.length)return [null,null]
  const row=tips[indexAt(tips,t)]
  return row.slice(1)
}
export function hiddenRobots(scene,t){
  const rows=scene?.visibility
  return !rows?.length||t<rows[0][0]?0:rows[indexAt(rows,t)][1]
}
export const nearHigh=(n,i)=>n!=null && n%2===i

// Place labels above the targets. Try both sides, then underneath if
// projected positions are clustered on the same scan line.
export function badges(points,w,h,limits,obstacles=[],balls=[]){
  const boxes=obstacles.slice()
  return points.map(([x,y,offset])=>{
    const choices=[]
    for(const dy of [-offset,offset,-offset-h*1.25])for(const dx of [0,-w*.93,w*.93,-w*1.65,w*1.65]){
      const tx=clamp(x+dx,limits[0]+w/2,limits[2]-w/2)
      const ty=clamp(y+dy,limits[1]+h/2,limits[3]-h/2)
      const hits=boxes.filter(([a,b])=>Math.abs(tx-a)<w*1.04 && Math.abs(ty-b)<h*1.09).length
      const covers=points.filter(([a,b])=>Math.abs(tx-a)<w*.7 && Math.abs(ty-b)<h*1.01).length
      const pieces=balls.filter(([a,b])=>Math.abs(tx-a)<w*.57&&Math.abs(ty-b)<h*.7).length
      choices.push([tx,ty,100*hits+20*covers+1.5*pieces+Math.abs(dx)/w+(dy>0?1.3:dy<-offset?2.2:0)])
    }
    const best=choices.sort((a,b)=>a[2]-b[2])[0]
    boxes.push(best)
    return best.slice(0,2)
  })
}

export function shotOrigin(m,e){
  return e.origin||e.estimatedOrigin||positions(m.tracks,release(e))[e.i]
}

// Map points use original field coordinates, never their display offsets.
const third=v=>clamp(Math.floor(v*3/100),0,2)
export function shotZones(list){
  const zones=Array.from({length:9},()=>({hits:0,shots:0,pending:0,first:null}))
  for(const e of list){
    if(!isShot(e)||!e.origin?.every(Number.isFinite)||e.origin.length!==2)continue
    const [x,y]=e.origin
    const zone=zones[third(y)*3+third(x)]
    const count=e.n??1
    if(e.k==='pending'){
      zone.pending+=count
      continue
    }
    zone.first??=e
    zone.shots+=count
    if(e.k==='pollen'||e.k==='nectar')zone.hits+=count
  }
  return zones
}

export function offsetWithinZone(value,delta){
  const start=third(value)*100/3
  return clamp(value+delta,start+1.4,start+100/3-1.4)
}

export function flights(m,t){
  if(!m.tracks?.length)return []
  return m.events.filter(e=>isShot(e)&&t>=release(e)&&t<=e.t+.27).map(e=>{
    const origin=shotOrigin(m,e),right=shotHive(e)
    const cx=m.scene?.hiveX?.[right]??(right?516:448)
    const end=e.impact?.slice(0,2)||[cx,(m.scene?.hiveY?.[right]??180)+10]
    const near=e.hiveEnd?e.hiveEnd==='near':nearHigh(hiveState(m.scene?.tips,e.t)[right],right)
    const dst=[right?59:41,near?58:42]
    if(e.k==='miss'){
      const side=end[0]<cx?-1:1
      dst[0]+=side*10
      if(!e.impact)end[0]+=side*40
    }
    const [x,y]=camera(origin)
    const start=release(e)
    const u=e.t>start?clamp((t-start)/(e.t-start),0,1):1
    const launchY=y-38
    const measured=e.trace?.length?[[start,x,launchY],...e.trace,[e.t,...end]]:null
    const apexY=e.hiveEnd==='far'&&e.impact?.[4]===0?end[1]-5:
      clamp((e.impact?.[3]??end[1])-15,121,end[1]-14)
    // Smooth ballistic interpolation from the estimated launch point to
    // the observation, constraining the apex to the field camera region.
    const arcHeight=(Math.sqrt(launchY-apexY)+Math.sqrt(end[1]-apexY))**2
    function path(progress,overhead){
      if(overhead)return [lerp(origin[0],dst[0],progress),lerp(origin[1],dst[1],progress)]
      if(measured){
        const stamp=lerp(start,e.t,progress),j=indexAt(measured,stamp)
        const [t0,a,b]=measured[j],next=measured[j+1]
        if(!next)return end
        const k=clamp((stamp-t0)/(next[0]-t0||1),0,1)
        return [lerp(a,next[1],k),lerp(b,next[2],k)]
      }
      return [lerp(x,end[0],progress),lerp(launchY,end[1],progress)-arcHeight*progress*(1-progress)]
    }
    const c=shotPiece(e)==='nectar'?(e.i>=2?2:1):0
    return {e,u,path,alpha:clamp(1-(t-e.t)/.27,0,1),c}
  })
}

