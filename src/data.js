export const types = {pollen:'花粉射入蜂房',nectar:'花蜜射入蜂房',miss:'投射未命中',pending:'投射待定',flowerP:'花朵放入花粉',flowerN:'花朵放入花蜜'}
export function eventLabel(e){
  if(!['pollen','nectar'].includes(e.k)||(!e.hiveEnd&&(e.hive==null||e.hive===Number(e.i>=2))))return types[e.k]
  const end=e.hiveEnd==='far'?'远端':e.hiveEnd==='near'?'近端':'蜂房'
  return (e.k==='pollen'?'花粉':'花蜜')+'入'+((e.hive??Number(e.i>=2))?'蓝':'红')+end
}
export const phases=['全场','自动阶段','手动阶段']
export const color=i=>i<2?'red':'blue'
export const label=(m,i)=>m.teams[i] || ['红 1','红 2','蓝 1','蓝 2'][i]
export const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
export const preciseClock=t=>{
  const ms=Math.round(t*1000)
  return clock(ms/1000)+'.'+String(ms%1000).padStart(3,'0').replace(/0$/,'')
}
export const flag=b=>b==null?'待核':b?'是':'否'
export const phase=(m,t)=>m.tele!=null && t>=m.tele ? 2 :
  m.pause!=null && t>=m.pause || m.start!=null && t<m.start || m.tele==null && m.pause==null ? 0 : 1

// One set of recording timestamps drives the player, score chart and feed.
// Keep the transition separate from both scoring phases.
export function phaseMarkers(m,duration=m.duration){
  if(!(duration>0))return []
  return [
    {key:'auto',t:m.start,end:m.pause??m.tele,short:'自动',text:'自动阶段开始'},
    {key:'break',t:m.pause,end:m.tele,short:'过渡',text:'自动阶段结束'},
    {key:'tele',t:m.tele,end:duration,short:'手动',text:'手动阶段开始'}
  ].filter(p=>Number.isFinite(p.t)&&p.t>=0&&p.t<=duration).map(p=>({
    ...p,left:p.t/duration*100,
    width:Math.max(0,Math.min(duration,p.end??p.t)-p.t)/duration*100
  }))
}

const emptyCounts=()=>({pollen:0,nectar:0,miss:0,pending:0,flowerP:0,flowerN:0})
export function totals(counts){
  const hits=counts.pollen+counts.nectar
  const shots=hits+counts.miss
  return {...counts,hits,shots,rate:shots?(hits/shots*100).toFixed(1)+'%':'—'}
}

// Summary edits never create unobserved shots, timestamps or coordinates.
export function stats(m,i,stage=0,raw=false){
  const groups=[emptyCounts(),emptyCounts(),emptyCounts()]
  for(const e of m.events)if(e.i===i)groups[phase(m,e.t)][e.k]+=e.n??1
  if(!raw)for(const s of [1,2])Object.assign(groups[s],m.teamEdits?.[i]?.[s])
  if(stage)return totals(groups[stage])
  const counts=groups[0]
  for(const k of Object.keys(counts))counts[k]+=groups[1][k]+groups[2][k]
  return totals(counts)
}

export function hasEdits(m,i,stage=0){
  return (stage?[stage]:[1,2]).some(s=>Object.keys(m.teamEdits?.[i]?.[s]??{}).length>0)
}

export function teamPatch(m,i,{team,checks,counts}){
  const teams=[...m.teams], flags=[...m.checks]
  teams[i]=team
  flags[i]=checks[0]
  flags[i+4]=checks[1]
  const teamEdits={...m.teamEdits},changes={}
  for(const s of [1,2]){
    const current=stats(m,i,s,true)
    const diff={}
    for(const key of Object.keys(emptyCounts())){
      const value=counts[s][key]
      if(!Number.isSafeInteger(value)||value<0)throw Error('请填写非负整数')
      if(value!==current[key])diff[key]=value
    }
    if(Object.keys(diff).length)changes[s]=diff
  }
  if(Object.keys(changes).length)teamEdits[i]=changes
  else delete teamEdits[i]
  return {teams,checks:flags,teamEdits}
}

// Report observations, never infer a mechanical failure from a stationary track.
function stops(m,i,stage,events){
  const episodes=[]
  let first,last
  function finish(){
    if(first&&last[0]-first[0]>=(stage===1?5:8)&&
        !events.some(e=>e.t>=first[0]&&e.t<=last[0])){
      episodes.push({t:first[0],length:last[0]-first[0]})
    }
    first=null
  }
  for(const row of m.tracks??[]){
    if(phase(m,row[0])!==stage||!row[i+1]){finish();continue}
    const [x,y]=row[i+1]
    if(first&&(row[0]-last[0]>.5||Math.hypot(x-first[i+1][0],y-first[i+1][1])>4))finish()
    first??=row
    last=row
  }
  finish()
  return episodes.sort((a,b)=>b.length-a.length)
}

export function issues(m,i,s){
  const list=[]
  const add=(text,t)=>list.push({text,t})
  if(s===1){
    if(m.checks[i]===false)add('未远离边墙',m.start)
    if(m.checks[i+4]===false)add('未停泊在装载区',m.pause)
    if(m.checks[i]==null||m.checks[i+4]==null)
      add([m.checks[i]==null&&'离墙',m.checks[i+4]==null&&'停泊'].filter(Boolean).join('、')+'待核实',m.pause)
  }
  const known=s===1?m.start!=null&&(m.pause??m.tele)!=null:m.tele!=null
  if(!known)add('阶段时间不完整，请补录')
  const counts=stats(m,i,s),edits=m.teamEdits?.[i]?.[s]??{}
  const events=known?m.events.filter(e=>e.i===i&&phase(m,e.t)===s).sort((a,b)=>a.t-b.t):[]
  if(counts.miss){
    add('未命中 '+counts.miss+' 球，共投 '+counts.shots+' 球',edits.miss==null?events.find(e=>e.k==='miss')?.t:null)
    if(!['miss','pollen','nectar','pending'].some(k=>k in edits)){
      let start,run=0,longest=0,at
      for(const e of events){
        if(e.k==='miss'){
          if(!run)start=e.t
          run+=e.n??1
          if(run>longest){longest=run;at=start}
        }else if(!['flowerP','flowerN'].includes(e.k))run=0
      }
      if(longest>=2)add('最长连续未中 '+longest+' 球',at)
    }
  }
  if(counts.pending)add('有 '+counts.pending+' 球待判定',edits.pending==null?events.find(e=>e.k==='pending')?.t:null)
  if(known&&!counts.shots&&!counts.pending&&!counts.flowerN&&!counts.flowerP)add('未记录到投射或放置，建议复核')
  if(known){
    const pauses=stops(m,i,s,events)
    if(pauses.length)add('疑似停留 '+pauses.length+' 段，最长 '+pauses[0].length.toFixed(1)+' 秒',pauses[0].t)
  }
  return list
}

export function timeline(m,filter='all'){
  const rows=phaseMarkers(m).map(p=>({t:p.t,text:p.text,boundary:p.key}))
  rows.push(...m.events.map((e,index)=>({...e,index,text:eventLabel(e)})))
  m.scores.forEach(([t,r,b],index)=>{
    const prev=m.scores[index-1]||[0,0,0]
    for(const [side,value] of [r,b].entries()){
      if(value==null || prev[side+1]===value)continue
      const delta=value-(prev[side+1]??0)
      rows.push({t,side,text:'记分牌更新',score:index,points:(delta>0?'+':'')+delta})
    }
  })
  if(m.duration!=null)rows.push({t:m.duration,text:'录像结束'})
  m.checks.forEach((value,j)=>{
    const t=j<4?m.start:m.pause
    if(value!=null && t!=null)rows.push({t:j<4?(m.pause??m.tele??t):t,i:j%4,text:(j<4?'远离边墙':'停泊装载区')+' · '+flag(value),check:j})
  })
  return rows.filter(e=>filter==='all'||e.boundary||filter==='score'&&e.side!=null||
      filter==='vision'&&e.source==='vision'||String(e.i)===filter)
    .sort((a,b)=>a.t-b.t)
}

export function exportData(m,format){
  const review=m.teams.map((team,i)=>({team,auto:issues(m,i,1),tele:issues(m,i,2),note:m.notes?.[i]??'',
    counts:{auto:stats(m,i,1),tele:stats(m,i,2),all:stats(m,i)}}))
  if(format!=='csv')return JSON.stringify({...m,review},null,2)
  const rows=[['场次','队号','联盟','远离边墙','自动蜂房命中','自动投射','自动停泊','手动花粉','手动花蜜','花朵花粉','花朵花蜜','手动投射','自动命中率','手动命中率','全场命中率','统计口径','自动花粉','自动花蜜','自动未中','自动待定','手动未中','手动待定','自动阶段问题','手动阶段问题','侦察员备注']]
  const summary=list=>list.map(v=>v.text+(v.t!=null?'（'+preciseClock(v.t)+'）':'')).join('、')||'暂无明显问题'
  m.teams.forEach((team,i)=>{
    const {auto:a,tele:b,all}=review[i].counts
    rows.push([m.name,team,i<2?'红':'蓝',flag(m.checks[i]),a.hits,a.shots,flag(m.checks[i+4]),b.pollen,b.nectar,b.flowerP,b.flowerN,b.shots,a.rate,b.rate,all.rate,
      hasEdits(m,i)?'含手动校正的汇总数':'逐球统计，含视觉估算',a.pollen,a.nectar,a.miss,a.pending,b.miss,b.pending,summary(review[i].auto),summary(review[i].tele),review[i].note])
  })
  rows.push([],['录像秒数','队伍或联盟','侦察事件','数量','分数变化','来源'])
  for(const e of timeline(m)) rows.push([e.t,e.i!=null?label(m,e.i):e.side==null?'':e.side?'蓝方':'红方',e.text,e.n,e.points,e.source==='vision'?'估算':e.source==='manual'?'人工':'场次数据'])
  rows.push([],['录像秒数','红方比分','蓝方比分'],...m.scores)
  return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
}

export function download(m,format){
  const content=exportData(m,format)
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([content],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}))
  link.download=m.name+'.'+format
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}

export async function api(url,body){
  const form=body instanceof FormData
  const r=await fetch('/api/'+url,body?{method:'POST',headers:{'X-FieldScout':'local',...form?{}:{'Content-Type':'application/json'}},body:form?body:JSON.stringify(body)}:{cache:'no-store'})
  if(!r.ok)throw Error(r.status===413?'视频超过 2 GB，请先压缩或剪辑':'无法读取或写入数据，请检查本地服务与文件')
  const data=await r.json()
  if(data.error)throw Error(data.error)
  return data
}
