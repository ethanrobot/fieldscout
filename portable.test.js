import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {openMatch,pack,unpack} from './src/portable.js'
import {Shots,Field} from './src/vision/field.js'
import {Foreground} from './src/vision/foreground.js'
import {bounds} from './src/vision/board.js'
import {recoverShots} from './src/vision/recover.js'
import {flights,floor,positions,camera,hiveState,hiddenRobots} from './src/scene.js'
import {reviewedFile,referenceTracks,trackRobots,restoreReviewed,associate,attributeShots} from './src/vision/robots.js'
import {fieldTransform,cameraCrop} from './src/vision/geometry.js'
import {bindTeams,calibrationError,manualGeometry} from './src/vision/calibration.js'
import {frameGuides,previewCrop,numberGuides,correctedGuides} from './src/vision/guides.js'
import {correctTracking} from './src/corrections.js'
import {stats,timeline} from './src/data.js'

const {data:sample}=await openMatch('sample')

const marks={time:2,teams:['5001','5002','5003','5004'],
  robots:[[.37,.65],[.26,.88],[.71,.85],[.61,.66]],hives:[[.46,.38],[.54,.40]]}

test('guide number suggestions follow distinct robots even when detector ranking changes',()=>{
  const poses=[[375,288],[384,410],[522,401],[600,294]]
  const cars=poses.map(([x,y])=>({kind:'robot',x,y,w:52}))
  const first=numberGuides([cars[3],cars[0],cars[2],cars[1],{kind:'red'},{kind:'blue'}],0)
  assert.deepEqual(first.map(g=>g.slot),[4,5,3,0,2,1])
  const moved=cars.map(g=>({...g,x:g.x-17}))
  const second=numberGuides([moved[2],moved[3],moved[1]],.1,first)
  assert.deepEqual(second.map(g=>g.slot),[2,3,1])
  const ref=[poses[1],poses[0],poses[3],poses[2]]
  const jumped=numberGuides(cars,35,second,ref)
  assert.deepEqual(jumped.map(g=>g.slot),[1,0,3,2])
  assert.deepEqual(numberGuides([],35,second,ref),[])
})

test('manual placement takes the corrected slot and leaves remaining frame labels unique',()=>{
  const cars=[[370,286],[405,411],[516,403],[600,288]].map(([x,y],slot)=>({slot,x,y,w:60,kind:'robot'}))
  const position=i=>[cars[i].x/960,cars[i].y/448]
  const corrected=correctedGuides(cars,[position(1),null,null,position(0)])
  assert.deepEqual(corrected.map(g=>g.slot),[3,0,2,1])
  assert.deepEqual(cars.map(g=>g.slot),[0,1,2,3])
  assert.deepEqual(correctedGuides(cars,[null,null,null,null]),cars)
})

test('preview ignores a split scoreboard band when mapping the original frame',()=>{
  assert.deepEqual(previewCrop([.997,.52,2.22,14.88],960,448),[1,1,0,0])
  assert.equal(previewCrop(null,960,448),null)
})

test('frame references follow the image and never pre-seed the match or persist on a blank frame',()=>{
  const f=new Uint8ClampedArray(960*448*4).fill(152)
  const field=new Field(),crop=[1,1,0,0]
  const positions=[[395,308],[555,338],[329,345],[622,346]]
  for(const [x,y] of positions)for(let j=y-28;j<y;j++){
    const i=(x-22+j*960)*4
    f.fill(26,i,i+44*4)
  }
  for(const [i,x] of [448,516].entries())for(let n=-30;n<=30;n++)for(let d=0;d<3;d++){
    const j=154+(Math.abs(n)>>1)+d
    f.set(i?[34,100,225]:[232,43,42],(x+n+j*960)*4)
  }
  const guides=frameGuides(f,crop,field)
  assert.equal(guides.length,6)
  for(const [i,x] of [448,516].entries()){
    const p=guides.find(g=>g.kind===(i?'blue':'red'))
    assert.ok(Math.hypot(x-p.x,180-p.y)<5)
  }
  for(const [x,y] of positions)assert.ok(guides.some(g=>g.kind==='robot'&&Math.hypot(x-g.x,y-g.y)<5))
  const scaled=frameGuides(f,[.8,.75,15,20],field)
  scaled.forEach((p,i)=>{
    assert.equal(p.x,guides[i].x*.8+15)
    assert.equal(p.y,guides[i].y*.75+20)
  })
  assert.deepEqual(frameGuides(f.fill(152),crop,field),[])
  assert.equal(field.detections.length,0)
  assert.equal(field.tracks.length,0)
})

test('manual calibration rejects missing positions, repeats and invalid times',()=>{
  assert.equal(calibrationError(marks,10),'')
  for(const patch of [{time:-1},{time:10.1},{time:NaN},{teams:['1','01','2','3']},
    {teams:['1','2','3','x']},{robots:[...marks.robots.slice(1),null]},
    {robots:Array(4).fill([.4,.7])},{hives:[[.4,.4],[.401,.401]]}]){
    assert.ok(calibrationError({...marks,...patch},10))
  }
})

test('imprecise hive spacing does not move the sidelines of an identified broadcast',()=>{
  const rect=[.8,.75,96,56],w=1920,h=1080
  const convert=([x,y])=>[(96+.8*x)/960,(56+.75*y)/448]
  const robots=[[365,290],[205,415],[730,408],[565,299]]
  for(const span of [50,66,87]){
    const c={...marks,robots:robots.map(convert),hives:[[482-span/2,180],[482+span/2,180]].map(convert)}
    const r=manualGeometry(c,w,h,rect)
    assert.ok(Math.abs(r.hiveX[1]-r.hiveX[0]-span)<.001)
    assert.ok(r.robots.every(([x,y],i)=>Math.hypot(x-robots[i][0],y-robots[i][1])<.01))
  }
})

test('temporal chassis detection rejects a stationary post and a tall foreground occlusion',()=>{
  const detector=new Foreground()
  const frame=new Uint8Array(960*448*4).fill(159)
  const paint=(x,y,w,h)=>{for(let j=y;j<y+h;j++)frame.fill(23,4*(960*j+x),4*(960*j+x+w))}
  paint(515,229,24,185)
  for(let i=0;i<9;i++)detector.add(frame,i/10)
  paint(268,225,84,192)
  paint(581,348,61,49)
  detector.add(frame,1)
  const rows=detector.finish()
  assert.ok(rows.slice(0,9).every(([,b])=>!b.length))
  const boxes=rows.at(-1)[1]
  assert.ok(boxes.some(([x,y])=>Math.hypot(x-611,y-397)<14))
  assert.ok(boxes.every(([x,y])=>x>550||y<380))
})

test('both calibrated hives and four chassis map back onto original pixels, even mirrored',()=>{
  for(const width of [960,1920])for(const mirror of [false,true]){
    const height=width*.5625
    const c={...marks,hives:mirror?marks.hives.slice().reverse():marks.hives}
    const {robots,hiveX,hiveY,crop:[[sx,,dx],[,sy,dy]]}=manualGeometry(c,width,height)
    const all=robots.concat(hiveX.map((x,i)=>[x,hiveY[i]]))
    all.forEach(([x,y],i)=>{
      const [u,v]=[...c.robots,...c.hives][i]
      assert.ok(Math.hypot(u*width-sx*x-dx,v*height-sy*y-dy)<1e-6)
    })
  }
})

test('team edits take priority and checkmarks follow reordered alliance partners',()=>{
  const board={teams:['5002','5001','5003','5000'],checks:[false,true,true,true,true,false,true,true]}
  const result=bindTeams(board,marks.teams)
  assert.deepEqual(result.teams,marks.teams)
  assert.deepEqual(result.checks,[true,false,true,null,false,true,true,null])
})

test('manual identities track in both directions, retaining the exact marked timestamp once',()=>{
  const robots=[[590,305],[402,382],[550,384],[378,308]]
  const looks=robots.map((_,i)=>robots.map((_,j)=>Number(i===j)*.5))
  const detections=Array.from({length:41},(_,n)=>{
    const boxes=robots.map(([x,y],i)=>[x+(i%2?1:-1)*(n-20),y,.84,...looks[i]])
    return [n/10,n%2?boxes.reverse():boxes]
  })
  const {tracks,visibility}=trackRobots(detections,null,{time:2,robots,looks})
  assert.equal(tracks.length,41)
  assert.deepEqual(visibility,[])
  for(const t of [0,1,2,3,4])positions(tracks,t).map(camera).forEach(([x,y],i)=>{
    assert.ok(Math.abs(x-robots[i][0]-(i%2?1:-1)*(t-2)*10)<.5)
    assert.ok(Math.abs(y-robots[i][1])<.5)
  })
  const marked=trackRobots(detections,null,{time:2.055,robots,looks})
  assert.equal(marked.tracks[21][0],2.055)
  assert.equal(marked.tracks[22][0],2.1)
})

test('a marked parked chassis is not removed as background',()=>{
  const robots=[[590,305],[402,382],[550,384],[378,308]]
  const boxes=robots.map(p=>[...p,.55])
  const rows=Array.from({length:120},(_,k)=>[k/10,boxes])
  const {visibility}=trackRobots(rows,null,{time:5,robots})
  assert.deepEqual(visibility,[])
})

test('a car missing for several seconds cannot take the box of its visible neighbour',()=>{
  const robots=[[380,306],[474,304],[536,393],[638,370]]
  const boxes=robots.map(p=>[...p,.92,.1,0,.5,.1])
  const rows=Array.from({length:50},(_,k)=>[k/10,k<6||k>40?boxes:boxes.slice(1)])
  const result=trackRobots(rows,null,{time:.2,robots})
  assert.equal(hiddenRobots(result,3),1)
  assert.equal(hiddenRobots(result,4.7),0)
  for(const t of [1,3,4.7])assert.equal(Math.round(camera(positions(result.tracks,t)[1])[0]),474)
})

test('a foreground sweep cannot pull a parked chassis away from its verified stop',()=>{
  const robots=[[374,314],[542,324],[383,399],[626,382]]
  const boxes=robots.map(p=>[...p,.87,.2,0,.65,.1])
  const rows=Array.from({length:36},(_,j)=>{
    const front=j>=10&&j<18?[374+(j-9)*19,302,.91,.2,0,.65,.1]:boxes[0]
    return [j/10,[front,...boxes.slice(1)]]
  })
  for(const time of [.1,3.2]){
    const result=trackRobots(rows,null,{time,robots})
    assert.equal(hiddenRobots(result,1.4),1)
    for(const t of [.8,1.4,2])assert.equal(Math.round(camera(positions(result.tracks,t)[0])[0]),374)
    assert.equal(hiddenRobots(result,2),0)
  }
  assert.equal(rows[14][1].length,4)
})

test('manual team and field calibration survive a portable match round trip',async()=>{
  const scene={...sample.scene,calibration:marks,hiveY:[176,184]}
  const match={...sample,scene,media:'calibrated',teams:marks.teams}
  const blob=pack(match,new Blob(['video']))
  const saved=await unpack([new File([blob],'manual.fieldscout')])
  assert.deepEqual(saved.data.scene.calibration,marks)
  assert.deepEqual(saved.data.teams,marks.teams)
  assert.deepEqual(saved.data.scene.hiveY,[176,184])
})

test('one-to-one assignment avoids greedy identity theft and hides dropped targets',()=>{
  assert.deepEqual(associate([[1,2],[3,100],[99,99],[99,99]],[30,30,30,30]),[1,0,-1,-1])
  const boxes=[[375,291,.8],[601,291,.8],[422,402,.8],[530,402,.8]]
  const rows=Array.from({length:20},(_,k)=>[k*.08,k>8?boxes.slice(1):boxes])
  const tracked=trackRobots(rows)
  assert.equal(hiddenRobots(tracked,.4),0)
  assert.equal(hiddenRobots(tracked,1.5),1)
})

test('M11 identity anchors bind to original bytes and use the transformed camera',async()=>{
  const crop=cameraCrop([1,1,0,0],960,448,fieldTransform([507,142]))
  const tracks=referenceTracks(crop)
  const expected=[[369,419],[462,405],[547,413],[588,298]]
  positions(tracks,67.107).forEach(([x,y],i)=>{
    assert.ok(Math.abs(crop[0][0]*x+crop[0][1]*y+crop[0][2]-expected[i][0])<.1)
  })
  assert.equal(await reviewedFile(new File(['abc'],'M11.mp4')),false)
  const old={scene:{crop:[[1,0,0],[0,1,0]],tips:[]},tracks:[[67.107]],events:[{source:'manual'}]}
  const upgraded=restoreReviewed(old)
  assert.deepEqual(hiveState(upgraded.scene.tips,67.107),[4,3])
  assert.deepEqual(positions(upgraded.tracks,67.107).map(p=>camera(p).map(Math.round)),expected)
  assert.deepEqual(old.scene.tips,[])
  assert.equal(upgraded.events,old.events)
  const path='video_1220/M11.mp4'
  if(existsSync(path)){
    const bytes=readFileSync(path)
    assert.ok(await reviewedFile(new Blob([bytes])))
    bytes[10]^=1
    assert.equal(await reviewedFile(new Blob([bytes])),false)
  }
})

test('track and hive corrections respect the paused time, later flips and manual records',()=>{
  const p=[[10,30],[24,52],[43,82],[86,75]]
  const m={tracks:[[0,...p],[10,...p]],scene:{tips:[[0,1,2],[7,1,3],[8,2,3]]},
    events:[{t:3,i:0,source:'vision',k:'pollen'},{t:6,i:0,source:'vision',k:'pollen'},{t:6,i:0,source:'manual',k:'miss'}]}
  const patch=correctTracking(m,5,{swap:[0,3],counts:[0,2]})
  assert.deepEqual(positions(patch.tracks,4.99),p)
  assert.deepEqual(positions(patch.tracks,5)[0],p[3])
  assert.deepEqual(patch.events.map(e=>e.i),[0,3,0])
  assert.equal(patch.events[1].hive,0)
  assert.deepEqual(hiveState(patch.scene.tips,4),[1,2])
  assert.deepEqual(hiveState(patch.scene.tips,7.5),[0,3])
  assert.deepEqual(hiveState(patch.scene.tips,9),[2,3])
})

test('Q7 shows one synchronized yellow flight and one record at each reported shot',async()=>{
  const {data:m}=await unpack([new File([pack(sample)],'Q7.fieldscout')])
  for(const [t,side,dst] of [[67.28,'near',58],[74.32,'far',42]]){
    const air=flights(m,t)
    assert.equal(air.length,1)
    const {e,c,path,u}=air[0]
    assert.equal(m.teams[e.i],'19660')
    assert.equal(e.hiveEnd,side)
    assert.equal(e.k,'pollen')
    assert.equal(c,0)
    assert.deepEqual(path(1,true),[59,dst])
    if(side==='near')assert.deepEqual(path(u,false),[539.5,185])
    assert.equal(timeline(m).filter(row=>row.t===e.t&&row.i===e.i&&row.k==='pollen').length,1)
  }
  assert.ok(!m.events.some(e=>e.t>89&&e.t<90&&e.k==='nectar'))
})

const raw={tracks:[[0,...[[350,365],[435,310],[385,343],[525,305]].map(floor)]],
  start:0,pause:30,tele:38,events:[],scene:{tips:[[0,1,2]]}}
const ascent=[[1,[[529,267,0]],[]],[1.08,[[526,232,0]],[]],[1.16,[[523,195,0]],[]]]

test('a short far-side arc uses the marked rim and the shooter, independently of alliance',()=>{
  for(const side of [0,1])for(const color of [0,side?1:2]){
    const x=side?554:421,shooter=side?0:2
    const robots=[[302,387],[396,355],[595,356],[652,398]]
    robots[shooter]=[x,291]
    const scene={hiveX:[421,554],hiveY:[185,185],tips:[[0,0,1]]}
    const m={...raw,tracks:[[0,...robots.map(floor)]],scene}
    const frames=[246,197,177,193].map((y,j)=>[1+j*.09,[[x,y,color]],[]])
    assert.deepEqual(recoverShots({...m,observations:frames.slice(0,2)}).events,[])
    const result=recoverShots({...m,observations:frames})
    assert.deepEqual(result.events.map(e=>[e.i,e.hive,e.hiveEnd,e.k]),
      [[shooter,side,'far',color?'nectar':'pollen']])
    assert.equal(flights(result,1.12).length,1)
    const events=[{i:side*2,t:1.27,n:1,k:'miss',hive:side,impact:[x,193,x,177,.09,color],source:'vision'}]
    const matched=recoverShots({...m,events,observations:frames})
    assert.equal(matched.events.length,1)
    assert.equal(matched.events[0].i,shooter)
    assert.equal(matched.events[0].k,color?'nectar':'pollen')
    assert.equal(events[0].k,'miss')
  }
})

test('tiny distant components support an arc only if the observed ball drops into the mouth',()=>{
  const frames=[[1,[],[],[[525,242,0]]],[1.08,[[525,193,0]],[]],[1.16,[[525,171,0]],[]],[1.24,[[525,185,0]],[]]]
  assert.equal(recoverShots({...raw,observations:frames.slice(0,3)}).events.length,0)
  assert.equal(recoverShots({...raw,observations:frames}).events[0].k,'pollen')
})

test('from pixels to a single cross-alliance record at a shifted entrance',()=>{
  const scene={hiveX:[437,541],hiveY:[183,180]}
  const shots=new Shots(scene.hiveY,scene.hiveX),field=new Field()
  for(const [i,y] of [0,242,193,171,185].entries()){
    const f=new Uint8Array(960*448*4).fill(83)
    if(y)for(let a=540;a<540+(i===1?3:7);a++)for(let b=y-2;b<=y+2;b++)
      f.set([241,201,51,255],4*(b*960+a))
    field.step(f,i*.08)
    shots.step(f,i*.08,field)
  }
  const m={tracks:[[0,...[[543,289],[328,382],[382,343],[619,315]].map(floor)]],
    scene,events:shots.events,observations:shots.observations}
  attributeShots(m)
  const result=recoverShots(m)
  assert.equal(result.events.length,1)
  const [e]=result.events
  assert.deepEqual([e.i,e.hive,e.hiveEnd,e.k],[0,1,'far','pollen'])
  assert.equal(e.trace.length,3)
  assert.deepEqual(flights(result,.25)[0].path(1,true),[59,42])
})
test('an incomplete ascent is reviewable, without a hit or duplicate on later confirmation',()=>{
  const pending=recoverShots({...raw,observations:ascent})
  assert.equal(pending.events.length,1)
  assert.equal(pending.events[0].k,'pending')
  assert.equal(stats(pending,3).shots,0)
  assert.equal(flights(pending,1.08).length,1)
  const events=[{t:1.37,i:3,n:1,k:'pollen',source:'vision',impact:[518,189,519,174,.08,0]}]
  const m=recoverShots({...raw,events,observations:ascent})
  assert.equal(m.events.length,1)
  assert.equal(m.events[0].trace.length,3)
  assert.deepEqual(flights(m,1.08)[0].path(flights(m,1.08)[0].u,false),[526,232])
  assert.equal(stats(m,3).pollen,1)
  assert.ok(!('observations' in m))
  assert.equal(recoverShots(m),m)
  assert.equal(recoverShots({...raw,pause:.9,observations:ascent}).events.length,0)
})

test('weak far-side entries require repeated motion and settling, excluding static patches and flashes',()=>{
  const frames=Array.from({length:28},(_,j)=>[j*.04,[],[]])
  const detect=()=>recoverShots({...raw,observations:frames}).events
  frames[10][2]=[[508,189,46]]
  assert.deepEqual(detect(),[])
  frames[13][2]=[[511,188,39]]
  frames[20][2]=[[504,197,83]]
  frames[25][2]=[[500,198,27]]
  assert.deepEqual(detect().map(e=>[e.i,e.hive,e.hiveEnd,e.k]),[[3,1,'far','pollen']])
  const changed={...raw,scene:{tips:[[0,0,1]]},observations:frames}
  assert.equal(recoverShots(changed).events[0].hiveEnd,'far')
  const e={t:.36,i:3,hive:1,k:'pending',source:'vision',impact:[509,181,510,192,.04,0]}
  assert.deepEqual(recoverShots({...changed,events:[e]}).events.map(e=>e.k),['pollen'])
  const manual={...e,source:'manual',k:'miss'}
  assert.deepEqual(recoverShots({...changed,events:[manual]}).events,[manual])
  frames[6][2]=[[510,189,40]]
  assert.deepEqual(detect(),[])
})

test('distinct concurrent paths survive on one hive and red nectar can target blue',()=>{
  for(const color of [0,1]){
    const shots=new Shots(),field=new Field()
    for(const [j,y] of [0,126,140,155,174,187].entries()){
      const frame=new Uint8Array(960*448*4).fill(60)
      if(y)for(const x of (color?[515]:[496,534]))for(let b=y-4;b<=y+4;b++)for(let a=x-4;a<=x+4;a++)
        frame.set(color?[238,25,23,255]:[250,225,22,255],(b*960+a)*4)
      field.step(frame,j*.04);shots.step(frame,j*.04,field)
    }
    assert.equal(shots.events.length,color?1:2)
    if(color){
      const [e]=shots.events
      assert.ok(e.i<2)
      assert.equal(e.hive,1)
      const flight=flights({...raw,events:[e]},e.t)[0]
      assert.equal(flight.c,1)
      assert.deepEqual(flight.path(1,true),[59,42])
    }
  }
})

test('the offline example can be read without a server or any file fetch',async()=>{
  assert.equal(sample.teams[0],'19705')
  assert.deepEqual(sample.scores.at(-1).slice(1),[96,196])
  const archive=new File([pack(sample)],'Q7.fieldscout')
  const {data,video}=await unpack([archive])
  assert.equal(video,null)
  assert.equal(data.media,'sample')
  assert.equal(data.tracks.length,sample.tracks.length)
})

test('portable packages retain the exact movie bytes and metadata and import as a new match',async()=>{
  const media=new Blob([Uint8Array.of(0,1,2,239,255,0,12)])
  const m={...sample,media:'old',id:'abc',saved:1000,notes:{2:'多行备注\n检查投射'},teamEdits:{2:{1:{miss:3}}}}
  const archive=new File([pack(m,media)],'测试.fieldscout')
  const {data,video}=await unpack([archive])
  assert.notEqual(data.media,m.media)
  assert.equal(data.id,undefined)
  assert.equal(data.saved,undefined)
  assert.deepEqual(data.notes,m.notes)
  assert.deepEqual(data.teamEdits,m.teamEdits)
  assert.deepEqual(await video.arrayBuffer(),await media.arrayBuffer())
  const json=new File([JSON.stringify(m)],'result.json')
  await assert.rejects(unpack([json]),/MP4/)
  const paired=await unpack([json,new File([media],'video.mp4')])
  assert.equal(paired.video.size,media.size)
  await assert.rejects(unpack([new File([archive.slice(0,22)],'broken.fieldscout')]))
  await assert.rejects(unpack([new File(['{}'],'invalid.json')]))
})

test('browser colour tracking rejects a flashing blue hive and accepts both moving ball types',()=>{
  const paint=(frame,x,y,r,g,b)=>{
    for(let j=y-4;j<=y+4;j++)for(let i=x-4;i<=x+4;i++)frame.set([r,g,b,255],(j*960+i)*4)
  }
  for(const [color,kind] of [[[255,235,0],'pollen'],[[29,100,233],'nectar']]){
    const shots=new Shots(),field=new Field()
    const neutral=new Uint8Array(960*448*4).fill(60)
    assert.equal(bounds(neutral),null)
    paint(neutral,534,152,29,100,233)
    paint(neutral,529,170,29,100,233)
    const frames=[neutral,neutral,neutral.slice().fill(255),neutral,neutral]
    for(const y of [126,140,155,174]){
      const frame=neutral.slice()
      paint(frame,513,y,...color)
      frames.push(frame)
    }
    frames.forEach((f,i)=>{field.step(f,i*.04);shots.step(f,i*.04,field)})
    assert.deepEqual(shots.events.map(e=>e.k),[kind])
    assert.ok(field.finish().every(row=>row.length===5))
  }
})

test('both file-open builds contain the Q7 recording and no remote entry scripts',()=>{
  const single=readFileSync('index.html','utf8'),site=readFileSync('dist/index.html','utf8')
  assert.ok(!single.includes('<script type="module"')&&!single.includes('<script src='))
  assert.ok(single.includes('id="sample-mp4"'))
  const movie=readFileSync('video_1220/Q7.mp4')
  assert.ok(Buffer.from(single.split('id="sample-mp4">')[1].split('</script>')[0],'base64').equals(movie))
  assert.ok(readFileSync('dist/Q7.mp4').equals(movie))
  assert.ok(site.includes('data-mode="browser"'))
  for(const [,name] of site.matchAll(/(?:href|src)="([^"]+)"/g)){
    if(name==='data:,')continue
    assert.ok(name.startsWith('./assets/'))
    assert.ok(readFileSync('dist/'+name).length>100)
  }
})
