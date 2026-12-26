import {camera,clamp,floor,hiddenRobots,indexAt,lerp,positions,release,isShot,shotHive} from '../scene.js'
import playoff from './m11.json' with {type:'json'}

const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const mix=(a,b,k)=>[lerp(a[0],b[0],k),lerp(a[1],b[1],k)]
const round=x=>Math.round(x*100)/100

// Absolute video coordinates in a reviewed recording. Never select these
// by file name, team number, match time or position on the field.
export async function reviewedFile(blob){
  if(blob?.size!==playoff.bytes||!globalThis.crypto?.subtle)return false
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')===playoff.sha256
}
export function referenceTracks(crop){
  const [[sx,kx,dx],[,sy,dy]]=crop
  return playoff.anchors.map(([t,...row])=>[t,...[0,2,4,6].map(k=>{
    const y=(row[k+1]-dy)/sy
    return [(row[k]-dx-kx*y)/sx,y]
  })])
}

// Upgrade only derived overlays on old, byte-verified M11 saves. Do not
// change the stored original, scouting records, notes or corrected totals.
export function restoreReviewed(m){
  if(!m.scene||m.scene.trackingVersion>=3||m.reviewedTracks)return m
  const ref=referenceTracks(m.scene.crop)
  const tracks=m.tracks.map(([t])=>[t,...positions(ref,t).map(p=>floor(p).map(round))])
  const tips=m.scene.tips?.length?m.scene.tips:playoff.tips
  return {...m,tracks,reviewedTracks:true,scene:{...m.scene,tips,hiveX:[473,550],trackingVersion:3}}
}

export function applyTracking(m,detections,reviewed,seed){
  if(m.reviewedTracks||!detections?.length||!m.scene)return
  const ref=reviewed&&!seed?referenceTracks(m.scene.crop):null
  const {tracks,visibility}=trackRobots(detections,ref,seed)
  m.tracks=tracks
  m.scene.visibility=visibility
  m.scene.trackingVersion=3
  if(ref)m.reviewedTracks=true
  attributeShots(m)
}

// Assign the four identities jointly. One detection may belong to only one
// robot. A missing observation is cheaper than jumping across the field.
export function associate(costs,skip){
  let dp=Array(16)
  dp[0]={cost:0,ids:Array(4).fill(-1)}
  for(let j=0;j<costs[0].length;j++){
    for(let mask=14;mask>=0;mask--){
      if(!dp[mask])continue
      for(let i=0;i<4;i++){
        const target=mask|(1<<i)
        if(mask===target||costs[i][j]>=skip[i])continue
        const cost=dp[mask].cost+costs[i][j]-skip[i]
        if(dp[target]&&dp[target].cost<=cost)continue
        const ids=dp[mask].ids.slice()
        ids[i]=j;dp[target]={cost,ids}
      }
    }
  }
  return dp.reduce((p,q)=>p.cost<=q.cost?p:q).ids
}

// Reject field furniture by persistence at the same camera pixel, not
// just by colour. Preserve parked robots at the start/end of a match.
function clearBackground(rows,seed){
  const fixed=new Map()
  const key=([x,y])=>x+1000*y
  for(const [t,boxes] of rows)for(const b of boxes){
    const k=key(b)
    const item=fixed.get(k)||{first:t,count:0}
    item.last=t;item.count++
    fixed.set(k,item)
  }
  const span=rows.length?rows.at(-1)[0]-rows[0][0]:0
  return rows.map(([t,boxes])=>{
    const kept=[]
    const candidates=boxes.filter(b=>{
      const {count,first,last}=fixed.get(key(b))
      const persistent=count>Math.max(45,rows.length*.15)&&last-first>span*.6
      return b[2]>=.36&&(!persistent||b[2]>=.65||seed?.robots.some(p=>dist(p,b)<36))
    })
    for(const b of candidates){
      const [x,y]=b
      // A foreground chassis can be split by the safety rail.
      const j=kept.findIndex(p=>Math.abs(x-p[0])<24&&y>=365&&p[1]>=365&&Math.abs(y-p[1])<55)
      if(j>=0){if(y>kept[j][1]&&b[2]>kept[j][2]-.2)kept[j]=b}
      else kept.push(b)
    }
    return [t,kept]
  })
}

// A passer-by may sweep across several stopped robots. Check for a
// stable body on BOTH sides of a short gap before running either motion
// filter. The inferred observations are private to the tracker.
function bridgeStops(rows){
  const recent=[],out=rows.map(([t,boxes])=>[t,boxes.slice()])
  const radius=12,frames=6,maxGap=1.8
  for(const [j,[t,boxes]] of rows.entries()){
    for(let k=recent.length-1;k>=0;k--){
      if(t-rows[recent[k].last][0]>maxGap)recent.splice(k,1)
    }
    for(const b of boxes){
      if(b.length<7)continue
      const stop=recent.find(s=>s.last<j&&dist(s.anchor,b)<=radius)
      if(!stop){
        recent.push({anchor:b,seen:b,last:j,run:1})
        continue
      }
      if(stop.last===j-1)stop.run++
      else{
        if(stop.run>=frames){stop.prev=stop.last;stop.from=stop.seen}
        stop.run=1
      }
      stop.last=j
      stop.seen=b
      if(stop.prev==null||stop.run<frames)continue
      const start=stop.prev,end=j-frames+1
      stop.prev=null
      const delta=b.slice(3).reduce((s,v,k)=>s+Math.abs(v-stop.from[k+3]),0)
      if(delta>.65||t-rows[start][0]>maxGap)continue
      for(let k=start+1;k<end;k++){
        if(out[k][1].some(p=>dist(p,b)<radius))continue
        const estimate=[b[0],b[1],.63,...b.slice(3)]
        estimate.occluded=Math.min(rows[k][0]-rows[start][0],rows[end][0]-rows[k][0])>.24
        out[k][1].unshift(estimate)
      }
    }
  }
  return out
}

function seeds(rows){
  const initial=[[8,18],[38,85],[54,85],[91,18]].map(camera)
  const first=rows.slice(0,18).filter(([,b])=>b.length>=4)
    .sort((p,q)=>q[1][3][2]-p[1][3][2])[0]
  if(!first)return initial
  const top=first[1].slice(0,4).sort((p,q)=>p[1]-q[1])
  if(top[2][1]-top[1][1]<24)return initial
  const left=(p,q)=>p[0]-q[0]
  const [farLeft,farRight]=top.slice(0,2).sort(left)
  const [nearLeft,nearRight]=top.slice(2).sort(left)
  return [farLeft,nearLeft,...[nearRight,farRight].sort(left)].map(p=>p.slice(0,2))
}

function walk(rows,anchors,seed){
  const robots=(seed?.robots??seeds(rows)).map((point,i)=>({
    point,v:[0,0],age:0,look:seed?.looks?.[i]??null,seen:!!seed
  }))
  const samples=[]
  let last=seed?.time??-1
  for(const [t,boxes] of rows){
    const dt=clamp(Math.abs(t-last),.03,.24)
    last=t
    const ref=anchors&&positions(anchors,t)
    const predicted=robots.map(({point,v,age},i)=>{
      const p=point.map((x,j)=>x+v[j]*dt)
      return ref?mix(p,ref[i],samples.length?clamp(.27+age,.27,.95):1):p
    })
    // Include the extra marked-appearance cost in the missing-box budget.
    const base=seed?.looks?70:55
    // A long dropout must not buy an assignment on the opposite sideline.
    const search=robots.map(r=>ref?48:clamp(base+r.age*180,base,180))
    const costs=robots.map(({look,age},i)=>boxes.map(b=>{
      const dy=b[1]-predicted[i][1]
      const d=Math.hypot(b[0]-predicted[i][0],dy*1.3)
      const appearance=look&&b.length>3?look.reduce((s,v,k)=>s+Math.abs(v-b[k+3]),0):0
      const penalty=Math.max(0,.69-b[2])*42
      if(ref)return .65*d+.35*dist(b,ref[i])+penalty
      const original=seed?.looks?.[i]
      const marked=original&&b.length>3?original.reduce((s,v,k)=>s+Math.abs(v-b[k+3]),0):0
      return d+penalty+appearance*(age>.22?21:9)+marked*(age>.22?34:12)
    }))
    // Allow a wider search after an occlusion, but give each vehicle the
    // same budget for skipping a frame. A lost car cannot steal another
    // car's exact detection just because its search radius grew.
    const chosen=associate(costs.map((row,i)=>row.map(c=>c/search[i])),[1,1,1,1]),points=[]
    let hidden=0
    robots.forEach((r,i)=>{
      const box=boxes[chosen[i]]
      let point=predicted[i]
      if(box){
        r.seen=true
        if(box.length>3){
          const next=box.slice(3)
          r.look=r.look?r.look.map((v,k)=>lerp(v,next[k],.2)):next
        }
        point=mix(point,box,clamp(box[2]+.21,.55,.94))
        if(ref){
          const a=anchors[indexAt(anchors,t)],b=anchors[indexAt(anchors,t)+1]
          const gap=Math.min(t-a[0],(b?.[0]??Infinity)-t)
          const weight=clamp(gap*4,.06,.93)*clamp(1-dist(box,ref[i])/88,.32,1)
          point=mix(ref[i],point,weight)
        }
      }else if(ref)point=ref[i]
      const lost=!box&&!ref
      const jump=r.age>.28&&box&&dist(point,r.point)>65
      r.v=point.map((v,k)=>lost?r.v[k]*.56:jump||!samples.length?0:
        clamp(.4*r.v[k]+.6*(v-r.point[k])/dt,-320,320))
      r.age=lost?r.age+dt:0
      if(!ref&&(!r.seen||r.age>.38||jump||box?.occluded))hidden|=1<<i
      r.point=point
      points.push(point)
    })
    if(!ref)for(let i=0;i<4;i++)for(let k=0;k<i;k++){
      if(dist(points[i],points[k])<21)hidden|=1<<(robots[i].age<robots[k].age?k:i)
    }
    samples.push([t,points,hidden,seed&&chosen.map(k=>boxes[k]?.slice(3))])
  }
  return samples
}

const permutations=[]
function orders(ids,left){
  if(!left.length)permutations.push(ids)
  else for(const i of left)orders([...ids,i],left.filter(j=>j!==i))
}
orders([],[0,1,2,3])

// A track can survive a crossing but emerge with the wrong identity. Work
// over all 24 assignments, using later frames as evidence for which robot
// emerged. A dropout alone is not evidence of an identity swap.
function resolveCrossings(samples,profiles){
  if(!samples.length||!profiles.every(Boolean))return samples
  let costs=permutations.map((_,k)=>k?Infinity:0)
  const back=[]
  for(const [j,[,points,hidden,looks]] of samples.entries()){
    const prev=samples[j-1]
    const change=points.map((p,i)=>points.map((q,k)=>{
      if(i===k)return 0
      if(!prev)return Infinity
      const occluded=(hidden|prev[2])&((1<<i)|(1<<k))
      const d=Math.min(dist(p,q),dist(prev[1][i],prev[1][k]))
      if(d>24)return Infinity
      return occluded?2+Math.min(5,d/65):2.5+(d/28)**2
    }))
    const emission=profiles.map(profile=>looks.map((look,k)=>{
      if(!look?.length||hidden&(1<<k))return 0
      return Math.abs(look[0]-profile[0])+Math.abs(look[1]-profile[1])+
        .35*Math.abs(look[2]-profile[2])+.25*Math.abs(look[3]-profile[3])
    }))
    const parent=new Uint8Array(24)
    costs=permutations.map((a,k)=>{
      let best=Infinity
      for(let l=0;l<24;l++){
        if(costs[l]>=best)continue
        const b=permutations[l]
        const cost=costs[l]+change[b[0]][a[0]]+change[b[1]][a[1]]+change[b[2]][a[2]]+change[b[3]][a[3]]
        if(cost<best){best=cost;parent[k]=l}
      }
      // Changing lighting or orientation is weaker evidence than motion.
      return best+.2*(emission[0][a[0]]+emission[1][a[1]]+emission[2][a[2]]+emission[3][a[3]])
    })
    back.push(parent)
  }
  let k=costs.indexOf(Math.min(...costs))
  for(let j=samples.length-1;j>=0;j--){
    const [t,points,hidden]=samples[j],order=permutations[k]
    samples[j]=[t,order.map(i=>points[i]),order.reduce((mask,i,n)=>mask|((hidden>>i&1)<<n),0)]
    k=back[j][k]
  }
  return samples
}

function fromMarker(rows,seed){
  // Read the appearance on a detected body, not on the floor under a tap.
  // Keep the original team order and exact user anchors, even on a miss.
  const nearest=rows.reduce((a,b)=>!a||Math.abs(b[0]-seed.time)<Math.abs(a[0]-seed.time)?b:a,null)
  if(nearest&&Math.abs(nearest[0]-seed.time)<.14){
    const boxes=nearest[1]
    const costs=seed.robots.map(p=>boxes.map(b=>dist(p,b)))
    const chosen=associate(costs,seed.robots.map(([,y])=>21+Math.max(0,y-280)*.12))
    seed={...seed,looks:chosen.map((k,i)=>boxes[k]?.length>=7?boxes[k].slice(3):seed.looks?.[i])}
  }
  const before=walk(rows.filter(r=>r[0]<seed.time).reverse(),null,seed)
  const after=walk(rows.filter(r=>r[0]>seed.time),null,seed)
  const vicinity=before.slice(0,10).concat(after.slice(0,10))
  const profiles=seed.robots.map((_,i)=>{
    const base=seed.looks?.[i]
    if(!base)return null
    const views=vicinity.filter(([t,,hidden,a])=>Math.abs(t-seed.time)<.85&&!(hidden&(1<<i))&&a[i]?.length)
    return base.map((v,k)=>(v*4+views.reduce((n,r)=>n+r[3][i][k],0))/(4+views.length))
  })
  return [...resolveCrossings(before,profiles).reverse(),[seed.time,seed.robots,0],...resolveCrossings(after,profiles)]
}

export function trackRobots(detections,anchors,seed){
  const rows=clearBackground(seed?bridgeStops(detections):detections,seed)
  // Run two independent motion filters from the scout's frame. Velocity
  // and learned appearance in one direction must not leak into the other.
  const samples=seed?fromMarker(rows,seed):walk(rows,anchors)
  const tracks=[],visibility=[]
  for(const [j,[t,points,hidden]] of samples.entries()){
    if(hidden!==(visibility.at(-1)?.[1]??0))visibility.push([t,hidden])
    tracks.push([t,...points.map((p,i)=>{
      const a=samples[j-1],b=samples[j+1]
      const clean=t!==seed?.time&&a&&b&&!((hidden|a[2]|b[2])&(1<<i))
      const xy=clean?mix(p,mix(a[1][i],b[1][i],.5),.46):p
      return floor(xy).map(v=>round(seed?v:clamp(v,3,97)))
    })])
  }
  return {tracks,visibility}
}

// Re-evaluate the original vision guesses against the final tracks.
// A manually attributed shot always keeps its team and marked origin.
export function attributeShots(m){
  m.events=m.events.map(e=>{
    if(e.source!=='vision'||!e.impact)return e
    const [x,y,prevX,prevY,dt,c]=e.impact
    if(m.scene?.calibration&&(e.k==='flowerN'||e.k==='flowerP')){
      const target=floor([x,y+49])
      const distances=positions(m.tracks,e.t).map(p=>dist(p,target))
      return {...e,i:distances.indexOf(Math.min(...distances))}
    }
    if(!isShot(e))return e
    if(!dt||y<=prevY)return e
    const side=c?c-1:shotHive(e)
    const line=x-clamp((x-prevX)/dt,-360,360)*.38
    const stamp=release(e),hidden=hiddenRobots(m.scene,stamp)
    const bots=positions(m.tracks,stamp).map(camera)
    // With a descent alone use a conservative margin. Prefer the usual
    // alliance unless a different, visible chassis clearly fits the lane.
    const costs=bots.map(([a],i)=>{
      const cross=Math.floor(i/2)!==side,dx=Math.abs(a-line)
      if(cross&&(c||m.reviewedTracks||dx>32||hidden&(1<<i)))return Infinity
      return dx+(cross?34:0)+(hidden&(1<<i)?55:0)
    })
    const i=costs.indexOf(Math.min(...costs))
    return {...e,i,hive:shotHive(e),...(!m.reviewedTracks&&bots[i][1]<316&&costs[i]<52&&{hiveEnd:'far'})}
  })
}
