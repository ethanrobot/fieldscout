import test from 'node:test'
import assert from 'node:assert/strict'
import {phase,phaseMarkers,timeline,preciseClock,stats,issues,teamPatch,hasEdits,exportData} from './src/data.js'
import {isShot,offsetWithinZone,shotOrigin,shotZones,release,flights} from './src/scene.js'

const match={
  duration:162.84,start:3.917,pause:33.919,tele:41.877,
  events:[{t:12,i:0,k:'pollen',n:1,source:'vision'}],
  scores:[[42,40,20]],checks:Array(8).fill(true)
}

test('manual pollen wins over stale blue detection on the camera and map',()=>{
  const e={i:3,k:'pollen',t:12,impact:[529,170,534,152,.04,2]}
  const color=props=>flights({tracks:[[0,[10,50],[20,20],[70,90],[80,80]]],events:[{...e,...props}]},11.9)[0].c
  assert.equal(color({}),0)
  assert.equal(color({k:'nectar'}),2)
  assert.equal(color({k:'miss',piece:'pollen'}),0)
  assert.equal(color({k:'pending',piece:'nectar',i:0}),1)
})

const teamMatch={...match,teams:['123','456','789','101'],notes:{0:'保持阵型，\n"蓝区"'},
  tracks:[],events:[...match.events,{t:46,i:0,k:'nectar',n:2},{t:47,i:0,k:'miss',n:1},
    {t:48,i:0,k:'miss',n:1},{t:49,i:0,k:'pending',n:3},{t:50,i:1,k:'miss',n:5}]}

test('stage summary edits affect comparison and exports without rewriting shots or losing notes',()=>{
  const m=teamMatch
  const initial={1:stats(m,0,1),2:stats(m,0,2)}
  const input={team:'234',checks:[false,false],counts:{...initial,2:{...initial[2],pollen:3,nectar:0,miss:1}}}
  const saved={...m,...teamPatch(m,0,input)}
  assert.equal(stats(saved,0,2).rate,'75.0%')
  assert.equal(stats(saved,0).rate,'80.0%')
  assert.equal(stats(saved,0,2,true).rate,'50.0%')
  assert.equal(stats(saved,1).miss,5)
  assert.equal(saved.events,m.events)
  assert.equal(saved.notes[0],m.notes[0])
  assert.equal(hasEdits(saved,0,1),false)
  assert.equal(hasEdits(saved,0,2),true)
  const csv=exportData(saved,'csv')
  assert.match(csv,/未停泊在装载区/)
  assert.match(csv,/保持阵型，\n""蓝区""/)
  assert.match(csv,/75.0%/)
  const data=JSON.parse(exportData(saved,'json'))
  assert.equal(data.review[0].note,m.notes[0])
  assert.equal(data.review[0].auto.length,2)
  assert.equal(data.review[0].tele.some(e=>e.text.includes('连续')),false)
  const restored={...saved,...teamPatch(saved,0,{...input,counts:initial})}
  assert.equal(hasEdits(restored,0),false)
  assert.equal(stats(restored,0,2).rate,'50.0%')
  assert.throws(()=>teamPatch(saved,0,{...input,counts:{...initial,1:{...initial[1],miss:-5}}}))
})

test('phase remarks keep misses, pending shots and possible stops separate',()=>{
  const m={...teamMatch,tracks:Array.from({length:100},(_,i)=>[60+i/10,[20,12]])}
  const list=issues(m,0,2)
  assert.equal(list.find(v=>v.text.includes('连续未中 2')).t,47)
  assert.equal(list.find(v=>v.text.includes('待判定')).t,49)
  assert.equal(list.find(v=>v.text.includes('疑似停留')).t,60)
  assert.equal(issues(m,0,1).length,0)
  const active={...m,events:[...m.events,{i:0,k:'pollen',t:65,n:1}]}
  assert.ok(!issues(active,0,2).some(v=>v.text.includes('疑似停留')))
  assert.ok(!issues({...m,tele:null},0,2).some(v=>v.text.includes('疑似停留')))
})

test('phase marks follow recording times and survive all feed filters',()=>{
  const {start,pause,tele,duration}=match
  const markers=phaseMarkers(match)
  assert.deepEqual(markers.map(p=>[p.t,p.end]),[[start,pause],[pause,tele],[tele,duration]])
  for(const p of markers)assert.ok(Math.abs((p.left+p.width)*duration/100-p.end)<1e-9)
  assert.deepEqual([0,start,pause-.001,pause,tele-.001,tele].map(t=>phase(match,t)),[0,1,1,0,0,2])
  assert.equal(preciseClock(pause),'00:33.919')
  for(const filter of ['all','score','vision','0','1','2','3']){
    const rows=timeline(match,filter)
    assert.deepEqual(rows.filter(e=>e.boundary).map(e=>e.t),[start,pause,tele])
    assert.equal(rows.find(e=>e.t===pause).boundary,'break')
  }
})

test('unknown phase times do not create fictitious boundaries',()=>{
  assert.deepEqual(phaseMarkers({duration:150}),[])
  assert.deepEqual(phaseMarkers({...match,pause:null}).map(p=>[p.key,p.end]),
    [['auto',match.tele],['tele',match.duration]])
  assert.deepEqual(phaseMarkers({...match,tele:null}).map(p=>p.key),['auto','break'])
})

test('moving robot and delayed miss classification near a zone edge',()=>{
  const m={tracks:[[154.59,[55,63.9]],[154.8,[55,68.4]]]}
  const hit={k:'pollen',i:0,t:155.011,impact:[533,174,532,169,.083,0]}
  const miss={k:'miss',i:0,t:155.219,impact:[564,204.5,540,178,.166,0]}
  const list=[hit,miss].map(e=>({...e,origin:shotOrigin(m,e)}))
  const middle=shotZones(list)[4]
  assert.equal(middle.hits,1)
  assert.equal(middle.shots,2)
  assert.equal(release(hit),hit.t-.42)
  assert.ok(release(miss)<miss.t-.42 && release(miss)>=miss.t-.42-.166)
  assert.deepEqual(shotOrigin(m,{...miss,origin:[18,85]}),[18,85])
  assert.equal(release({t:1}),1-.42)
  assert.equal(release({t:.1}),0)
})

test('zones use recorded counts, omit unlocated shots and exclude pending attempts',()=>{
  const origin=[50,50]
  const list=[{k:'nectar',n:2,origin},{k:'miss',n:3,origin},{k:'pending',n:4,origin},
    {k:'flowerP',n:2,origin},{k:'pollen',n:2},{k:'nectar',origin:[100,100]},
    {k:'pending',origin:[0,0]}]
  const zones=shotZones(list)
  assert.equal(isShot(list[3]),false)
  assert.deepEqual(zones.map(z=>z.shots),[0,0,0,0,5,0,0,0,1])
  assert.equal(zones[4].hits,2)
  assert.equal(zones[4].pending,4)
  assert.equal(zones[0].pending,1)
  assert.ok(offsetWithinZone(66,5)<200/3)
  assert.ok(offsetWithinZone(67,-5)>200/3)
})
