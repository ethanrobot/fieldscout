import {camera,clamp,floor,hiddenRobots,hiveState,nearHigh,positions,isShot,shotHive} from '../scene.js'

const center=(m,side)=>m.scene?.hiveX?.[side]??(side?516:448)
const round=t=>Math.round(t*1000)/1000
const piece=c=>c?'nectar':'pollen'
const active=(m,t)=>t>=(m.start??0)&&(t<(m.pause??m.tele??Infinity)||t>=(m.tele??Infinity))

// Observations are [video time, moving balls [x,y,colour], weak rim
// components [x,y,area]]. Link by elapsed time, including dropped frames.
function rising(frames,j,x,y,c,offset){
  const t=frames[j][0],trace=[[t,x,y]]
  let strong=1
  for(let k=j-1;k>=0;k--){
    const [stamp,balls,,small]=frames[k],[last,u,v]=trace[0],dt=last-stamp
    if(dt>.14||t-stamp>.4)break
    if(dt<.019)continue
    let best=Infinity,point,weak=false
    for(const p of small?.length?balls.concat(small):balls){
      const [a,b,color]=p
      const dy=b-v
      if(color!==c||dy<5||dy>75||dy/dt<95||dy/dt>1000||Math.abs(a-u)>6+.65*dy)continue
      const error=trace.length===1?Math.abs(a-x):Math.abs(u-(x+(a-x)*(v-y)/(b-y)))
      if(trace.length>1&&error>7)continue
      const tiny=small?.includes(p)
      const cost=error+Math.abs(dy/dt-390)/110+(tiny?4:0)
      if(cost<best){best=cost;point=[stamp,a,b];weak=tiny}
    }
    if(point){trace.unshift(point);if(!weak)strong++}
  }
  const [start,,bottom]=trace[0]
  if(strong>=3&&bottom>=224&&bottom-y>=45&&t-start>=.075)return {trace,short:false}
  // The far launcher may be hidden for most of the ascent. A short arc
  // is a hypothesis only, until we observe its descent inside the rim.
  if(trace.length>=2&&bottom>=216+offset&&bottom-y>=25&&t-start>=.035)return {trace,short:true}
}

// Follow the ball into the mouth even when its colour fades. Use strong
// detections for nectar, never a blue or red edge of the hive as pollen.
function follow(frames,j,trace,c,offset){
  const [t,x,y]=trace.at(-1)
  const [first,a]=trace[0],vx=clamp((x-a)/(t-first),-280,280)
  const background=[]
  for(let k=j-1;k>=0&&t-frames[k][0]<.4;k--){
    if(t-frames[k][0]>.1)background.push(...frames[k][2])
  }
  for(let k=j+1;k<frames.length;k++){
    const [stamp,balls,rim]=frames[k],[last,u,v]=trace.at(-1)
    if(stamp-t>.44||stamp-last>.17)break
    let best=Infinity,point
    function consider(a,b,penalty){
      if(b<118||b>204+offset||Math.abs(a-x)>85)return
      const error=Math.abs(a-u-vx*(stamp-last)*.76)
      const d=Math.hypot(a-u,b-v)
      const cost=error+.3*d+penalty
      if(error>8+85*(stamp-last)||d>9+(v>200&&b<v?520:275)*(stamp-last)||cost>=best)return
      if(penalty&&background.some(([px,py])=>Math.abs(a-px)<4&&Math.abs(b-py)<4))return
      if(penalty&&trace.length>2&&d<2&&Math.hypot(a-trace.at(-2)[1],b-trace.at(-2)[2])<2)return
      best=cost;point=[stamp,a,b]
    }
    for(const [a,b,color] of balls)if(color===c)consider(a,b,0)
    if(!c)for(const [a,b,n] of rim)if(n>=20)consider(a,b,2)
    if(point)trace.push(point)
  }
}

function launcher(m,side,c,trace,short){
  const [first,x,y]=trace[0],[last,u,v]=trace.at(-1)
  const slope=(x-u)/(y-v),speed=clamp((y-v)/(last-first),200,650)
  const candidates=[]
  for(const [i,p] of positions(m.tracks,first-.1).entries()){
    if(c&&Math.floor(i/2)!==c-1)continue
    const [,base]=camera(p)
    const launch=round(Math.max(0,first-clamp((base-38-y)/speed,.04,.26)))
    const [a,b]=camera(positions(m.tracks,launch)[i])
    const projected=x+slope*(b-38-y),dx=Math.abs(a-projected)
    const hidden=hiddenRobots(m.scene,launch)&(1<<i)
    const cross=!c&&Math.floor(i/2)!==side
    const cost=dx+Math.max(0,y+24-b)*1.6+Math.max(0,b-y-62)*.24+(cross?9:0)+(hidden?32:0)
    if(short&&(hidden||b>327||dx>34||b-y>92))continue
    if(b>y+3&&(dx<93||trace.length>=4&&y-v>=66)){
      // If tracking drifts off the shooting lane during a crossing, the
      // first observed segment gives a better origin than that stale box.
      const origin=dx>46?floor([projected,b]).map(round):null
      // Use the projected launch point for either alliance. A ball's
      // destination is not necessarily the alliance that released it.
      if(!cross||dx<38&&b-y<103||m.reviewedTracks)
        candidates.push({i,launch,cost,origin,far:b<316,clear:!hidden&&dx<33&&b-y<100})
    }
  }
  return candidates.sort((a,b)=>a.cost-b.cost)[0]
}

// Washed-out far-side pollen is often visible only behind the clear
// panel. Require a new patch, repeat observation, then a lower, persistent
// cluster. A static ball, flash or hive flip alone cannot add a score.
function farEntry(frames,j,x,y,offset){
  const t=frames[j][0]
  for(let k=j-1;k>=0&&t-frames[k][0]<.48;k--){
    if(frames[k][2].some(([a,b])=>Math.abs(a-x)<8&&b>=y-5))return false
  }
  let repeat=false,settled
  for(let k=j+1;k<frames.length&&frames[k][0]-t<=.66;k++){
    const [stamp,,points]=frames[k]
    for(const [a,b,n] of points){
      if(n<20||Math.abs(a-x)>14)continue
      if(stamp-t<.185&&Math.abs(b-y)<5)repeat=true
      if(stamp-t<.075||b<Math.max(y+5,193+offset)||b>201+offset)continue
      if(settled&&stamp>settled[0]&&Math.abs(a-settled[1])<7&&repeat)return true
      settled=[stamp,a]
    }
  }
  return false
}

function farLauncher(m,side,launch,x){
  // On the far side a robot can disappear behind the frame and the
  // tracker can jump to the next chassis. Look back along its approach.
  const candidates=[]
  const cx=center(m,side)
  for(let dt=0;dt<=1.12;dt+=.16){
    for(const [i,p] of positions(m.tracks,launch-dt).entries()){
      const [a,b]=camera(p)
      if(b>=328||Math.abs(a-cx)>=85||hiddenRobots(m.scene,launch-dt)&(1<<i))continue
      // With only a faint landing there is no reliable horizontal speed.
      // Prefer a deep approach to the mouth over a passer in front of it.
      const cost=Math.abs(a-(cx*.75+x*.25))+Math.max(0,b-290)*1.25+dt*10+(Math.floor(i/2)===side?0:18)
      candidates.push({i,cost,dt,p})
    }
  }
  return candidates.filter(b=>b.cost<83).sort((a,b)=>a.cost-b.cost)[0]
}

export function recoverShots(data){
  if(!data.observations)return data
  const {observations:frames,...m}=data
  if(!m.tracks?.length||!frames.length)return m
  const events=m.events.slice(),added=[]
  const rimOffset=side=>(m.scene?.hiveY?.[side]??180)-180
  const middle=(center(m,0)+center(m,1))/2
  const seen=new Set()
  const shots=events.filter(isShot)
  for(const [j,[t,balls]] of frames.entries()){
    if(!active(m,t))continue
    for(const [x,y,c] of balls){
      const initial=Number(x>=middle),offset=rimOffset(initial)
      if(Math.abs(x-center(m,initial))>57||y<143+offset||y>214+offset)continue
      const candidate=rising(frames,j,x,y,c,offset)
      if(!candidate)continue
      const {trace,short}=candidate
      if(!active(m,trace[0][0])||trace.some(p=>seen.has(p.join())))continue
      if(y>202+offset&&!short&&(trace.length<4||trace[0][2]-y<61))continue
      // Rotating coloured rims produce several moving blobs. A nectar
      // shot must also be seen below the entire pivot assembly.
      if(c&&trace[0][2]<240+offset)continue
      const length=trace.length
      follow(frames,j,trace,c,offset)
      const [end,a,b]=trace.at(-1),[prev,u,v]=trace.at(-2)
      if(!active(m,end))continue
      const side=Number(a>=middle)
      const bot=launcher(m,side,c,trace.slice(0,length),short)
      if(!bot)continue
      const drop=b-Math.min(...trace.map(p=>p[2]))
      const hit=trace.length>length&&b>=176+rimOffset(side)&&b<201+rimOffset(side)&&Math.abs(a-center(m,side))<28&&drop>=3
      if((short||c&&trace[0][2]<252)&&(!hit||drop<6||trace.length<4||b<=v))continue
      for(let k=0;k<length;k++)seen.add(trace[k].join())
      // Match a descent to its ascent before adding a second event.
      const existing=shots.filter(e=>shotHive(e)===side&&e.t>=t-.06&&e.t<=Math.max(end+.21,t+.4)
        &&(!e.impact||e.impact[5]===c&&Math.abs(e.impact[0]-a)<38))
        .sort((p,q)=>Math.abs(p.t-end)-Math.abs(q.t-end))[0]
      if(existing){
        if(existing.source==='vision'&&!existing.trace&&existing.launch==null){
          const measured=trace.filter(([s])=>s<existing.t)
          const i=!m.reviewedTracks&&(bot.clear||bot.cost<25)?bot.i:existing.i
          const updated={...existing,i,hive:side,launch:bot.launch,trace:measured}
          if(bot.far&&bot.i===i)updated.hiveEnd='far'
          if(existing.k==='miss'&&hit&&drop>=6&&Math.abs(a-center(m,side))<22)updated.k=piece(c)
          if(bot.origin&&bot.i===i)updated.estimatedOrigin=bot.origin
          events[events.indexOf(existing)]=updated
          shots[shots.indexOf(existing)]=updated
        }
        continue
      }
      if(added.some(e=>e.hive===side&&Math.abs(e.t-end)<.16&&Math.abs(e.impact[0]-a)<20))continue
      const tips=hiveState(m.scene?.tips,end)[side]
      added.push({t:end,i:bot.i,k:hit?piece(c):'pending',n:1,source:'vision',hive:side,
        ...(bot.origin?{estimatedOrigin:bot.origin}:{}),
        ...(bot.far?{hiveEnd:'far'}:tips==null?{}:{hiveEnd:nearHigh(tips,side)?'near':'far'}),
        launch:bot.launch,trace:trace.slice(0,-1),impact:[a,b,u,v,round(end-prev),c]})
    }
  }

  for(const [j,[t,,rim]] of frames.entries()){
    if(j<4||!active(m,t))continue
    for(const [x,y,n] of rim){
      const side=Number(x>=middle),cx=center(m,side),offset=rimOffset(side)
      if(n<27||y<164+offset||y>191+offset||Math.abs(x-cx)>23||!farEntry(frames,j,x,y,offset))continue
      const existing=shots.find(e=>shotHive(e)===side&&Math.abs(e.t-t)<.39)
        ??added.find(e=>e.hive===side&&Math.abs(e.t-t)<.5)
      if(existing&&(existing.source!=='vision'||existing.k==='nectar'||existing.impact?.[5]))continue
      const launch=round(Math.max(0,t-.3))
      const bot=farLauncher(m,side,launch,x)
      if(!bot)continue
      if(existing){
        // An inconclusive ascent and a later through-panel landing are
        // two views of one ball. Never change a scout's own record.
        if(existing.impact&&Math.abs(existing.impact[0]-x)<23&&
           (existing.k==='pending'||existing.k==='miss')&&Math.abs(existing.t-t)<.27){
          const updated={...existing,k:'pollen',hiveEnd:'far',hive:side}
          if(added.includes(existing))added[added.indexOf(existing)]=updated
          else{
            events[events.indexOf(existing)]=updated
            shots[shots.indexOf(existing)]=updated
          }
        }
        continue
      }
      added.push({t,i:bot.i,k:'pollen',n:1,source:'vision',hive:side,hiveEnd:'far',
        ...(bot.dt?{estimatedOrigin:bot.p.map(round)}:{}),
        launch,impact:[x,y,x,y,0,0]})
    }
  }
  m.events=events.concat(added).sort((a,b)=>a.t-b.t)
  return m
}
