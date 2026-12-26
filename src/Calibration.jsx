import React,{useEffect,useRef,useState} from 'react'
import {Check,Crosshair,LockKeyhole,Pause,Play,RotateCcw,ScanLine,StepBack,StepForward,Undo2} from 'lucide-react'
import {preciseClock} from './data'
import {badges,paint} from './scene'
import {createPreview,correctedGuides} from './vision/guides'
import {previewReference} from './portable'
import {calibrationError} from './vision/calibration'

const names=['红方 1','红方 2','蓝方 1','蓝方 2','红方蜂巢','蓝方蜂巢']
const colors=[...paint,paint[0],paint[2]]
const empty=()=>Array(6).fill(null)

function GuideLayer({guides,points,teams,manual,confirm}){
  const layer=useRef()
  const [scale,resize]=useState(1)
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>resize(Math.min(2.2,Math.max(1,690/entry.contentRect.width))))
    observer.observe(layer.current)
    return ()=>observer.disconnect()
  },[])
  const items=correctedGuides(guides,points)
  const pending=items.filter(g=>g.kind==='robot'&&!points[g.slot])
  const labelW=68*scale,labelH=23*scale
  const labels=badges(pending.map(g=>[g.x,g.y-g.h/2,g.h/2+labelH*.77]),labelW,labelH,[3,3,957,444],
    points.filter(Boolean).map(([u,v])=>[u*960,v*448-labelH]))
  // Wide labels on a phone can be pushed past a neighbour. Preserve the
  // left-to-right order within each row so the leader lines don't cross.
  for(let j=0;j<labels.length;j++)for(let i=0;i<j;i++){
    if(Math.abs(labels[i][1]-labels[j][1])<labelH&&
      (pending[i].x-pending[j].x)*(labels[i][0]-labels[j][0])<0){
      const a=labels[i];labels[i]=labels[j];labels[j]=a
    }
  }
  return <svg ref={layer} className="mark-references" viewBox="0 0 960 448" preserveAspectRatio="none"
    aria-label="自动识别候选位置">
    {items.map(g=>{
      const {kind,x,y,w,h,slot}=g
      const car=kind==='robot'
      const marked=!!points[slot],clickable=!marked&&!manual
      const text=car&&teams[slot]?teams[slot]:names[slot]
      const label=labels[pending.indexOf(g)]
      const tone=car?'#51ffdc':kind==='red'?'#ff6173':'#5ebeff'
      const accept=e=>{
        e.preventDefault();e.stopPropagation()
        confirm(g)
      }
      return <g key={slot} data-kind={kind} data-slot={slot} transform={`translate(${x} ${y})`}
        opacity={marked ? .24 : .83} stroke={tone} role={clickable?'button':undefined}
        tabIndex={clickable?0:undefined} aria-label={clickable?'确认'+text:undefined}
        className={marked&&!manual?'guide-confirmed':undefined}
        onClick={manual?undefined:accept} onKeyDown={clickable?e=>{
          if((e.key==='Enter'||e.key===' ')&&!e.repeat)accept(e)
        }:undefined}>
        <rect x={-w/2} y={car?-h:-h/2} width={w} height={h} rx="6"
          strokeDasharray="6 4" fill={tone} fillOpacity=".14" strokeWidth="2"/>
        <circle r="6.5" fill="#05131e" fillOpacity=".55" strokeWidth="1.7"/>
        <path d="M-3.5 0h7M0-3.5v7" strokeWidth="1.7"/>
        {label&&<>
          <path d={`M0 ${-h} L${label[0]-x} ${label[1]-y}`} stroke={colors[slot]} strokeWidth="1.5" pointerEvents="none"/>
          <g className="guide-tag" transform={`translate(${label[0]-x} ${label[1]-y}) scale(${scale})`}>
            <rect x="-34" y="-11.5" width="68" height="23" rx="5" fill="#071423" stroke={colors[slot]} strokeWidth="1.5"/>
            <rect x="-29" y="-6" width="4" height="12" rx="2" fill={colors[slot]} stroke="none"/>
            <text x="3" y=".5" textAnchor="middle" dominantBaseline="central" fill="white" stroke="none"
              fontSize={text.length===6?13:15} fontWeight="750">{text}</text>
          </g>
        </>}
      </g>
    })}
  </svg>
}

export function Calibration({file,start,change}){
  const video=useRef(),zoom=useRef(),edited=useRef(new Set())
  const reference=useRef(),frozen=useRef(false),inputs=useRef([])
  const [manual,setManual]=useState(false)
  const preview=useRef(),[showGuides,setShowGuides]=useState(true),[guides,setGuides]=useState([])
  const [teams,setTeams]=useState(['','','',''])
  const [points,setPoints]=useState(empty),[active,select]=useState(0)
  const [history,setHistory]=useState([])
  const [time,setTime]=useState(0),[duration,setDuration]=useState(0)
  const [playing,setPlaying]=useState(false),[ready,setReady]=useState(false)
  const [error,fail]=useState('')
  const count=points.filter(Boolean).length,locked=count>0
  const config={time,teams,robots:points.slice(0,4),hives:points.slice(4)}
  const problem=calibrationError(config,duration)
  const title=i=>i<4?names[i]+(teams[i]?' · '+teams[i]:''):names[i]
  useEffect(()=>{
    const v=video.current,url=URL.createObjectURL(file)
    v.src=url
    let closed=false
    previewReference(file).then(lookup=>{
      if(closed||!lookup)return
      reference.current=lookup
      if(!frozen.current)inspect(false,true)
    }).catch(()=>{ /* Unverified files use the live frame detector. */ })
    return ()=>{closed=true;v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(url)}
  },[file])
  function inspect(readTeams,show){
    const v=video.current
    if(!v||v.seeking||v.readyState<2||!readTeams&&!show)return
    preview.current??=createPreview()
    const result=preview.current(v,readTeams,show,reference.current?.(v.currentTime))
    if(show)setGuides(result.guides)
    if(result.teams)setTeams(old=>old.map((s,i)=>edited.current.has(i)?s:result.teams[i]||s))
  }
  useEffect(()=>{
    if(!showGuides||!playing)return
    const timer=setInterval(()=>{if(!frozen.current)inspect(false,true)},110)
    return ()=>clearInterval(timer)
  },[showGuides,playing])
  function updateFrame(){
    const v=video.current
    if(frozen.current||v.seeking||v.readyState<2)return
    setReady(true)
    setTime(v.currentTime)
    inspect(edited.current.size<4,showGuides)
  }
  function seek(t){
    const v=video.current
    if(locked||!duration)return
    v.pause()
    v.currentTime=Math.max(0,Math.min(duration,t))
    setReady(!v.seeking&&v.readyState>=2)
    setTime(v.currentTime)
  }
  function mark(slot,point){
    const v=video.current
    if(!ready||v.seeking||error||slot<0)return
    frozen.current=true
    zoom.current.hidden=true
    v.pause()
    setTime(v.currentTime)
    const next=points.map((p,i)=>slot===i?point:p)
    setHistory([...history,{points,active,manual}])
    setPoints(next)
    setManual(false)
    select(next.indexOf(null))
  }
  function confirm({slot,x,y}){
    if(points[slot]||manual)return
    mark(slot,[x/960,y/448])
    if(slot<4&&!teams[slot])inputs.current[slot]?.focus()
  }
  function place(e){
    const r=e.currentTarget.getBoundingClientRect()
    mark(active,[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height])
  }
  function magnify(e){
    const v=video.current,canvas=zoom.current
    if(!ready||active<0||!v.paused||v.seeking||e.pointerType==='touch'||e.target.closest('[role=button]')){
      canvas.hidden=true
      return
    }
    const r=e.currentTarget.getBoundingClientRect()
    const u=(e.clientX-r.left)/r.width,w=(e.clientY-r.top)/r.height
    const ctx=canvas.getContext('2d')
    const width=54*v.videoWidth/r.width,height=54*v.videoHeight/r.height
    canvas.style.left=u>.5?'12px':'auto'
    canvas.style.right=u>.5?'auto':'12px'
    canvas.hidden=false
    ctx.fillStyle='#07121f';ctx.fillRect(0,0,144,144)
    ctx.drawImage(v,u*v.videoWidth-width/2,w*v.videoHeight-height/2,width,height,0,0,144,144)
    ctx.strokeStyle=colors[active];ctx.lineWidth=2
    ctx.beginPath();ctx.arc(72,72,8,0,Math.PI*2);ctx.stroke()
    ctx.fillStyle='white';ctx.fillRect(70,70,4,4)
  }
  function undo(){
    const last=history.at(-1)
    if(!last)return
    frozen.current=last.points.some(Boolean)
    setPoints(last.points);select(last.active);setManual(last.manual);setHistory(history.slice(0,-1))
  }
  function clear(){
    frozen.current=false
    setPoints(empty());select(0);setManual(false);setHistory([])
  }
  return <section className="calibration">
    <div className="mark-header">
      <span title={file.name}>{file.name}</span>
      <button onClick={change}>更换视频</button>
      <button className="mark-guide-toggle" aria-pressed={showGuides} aria-label="自动识别参考"
        title="点击虚线框或队号确认建议位置" onClick={()=>{
          if(!showGuides)inspect(false,true)
          setShowGuides(!showGuides)
        }}><ScanLine/>自动识别参考<i/></button>
    </div>
    <div className="mark-grid">
      <div className="mark-main">
        <div className="mark-guide" aria-live="polite">
          {active<0?<><Check/>位置已标好，点击列表中的项目可以重新定位</>:showGuides&&!manual&&guides.length?
            <><ScanLine/>点框确认位置和队号，或点击列表手动定位</>:<>
            <Crosshair/><strong style={{color:colors[active]}}>{title(active)}</strong>
            {manual&&'手动定位 · '}{active<4?'点击车底与地面接触处的中心':'点击蜂巢上层入口的中心'}
            {manual&&<button onClick={()=>{setManual(false);select(points.indexOf(null))}}>退出手动</button>}
          </>}
        </div>
        <div className="mark-frame" onClick={e=>{zoom.current.hidden=true;place(e)}} data-placing={active>=0&&ready}
          onPointerMove={magnify} onPointerLeave={()=>{zoom.current.hidden=true}}>
          <video ref={video} muted playsInline preload="auto" aria-label="标记画面"
            onLoadedMetadata={e=>{
              const d=e.currentTarget.duration
              if(!Number.isFinite(d)||d<=0||d>1200)fail('请选择时长在 20 分钟以内的单场录像')
              else setDuration(d)
            }}
            onLoadedData={updateFrame} onSeeked={updateFrame} onCanPlay={updateFrame}
            onError={()=>fail('无法预览录像，请使用 H.264 编码的 MP4 文件')}
            onPlay={()=>setPlaying(true)} onPause={()=>{setPlaying(false);updateFrame()}}
            onTimeUpdate={e=>{if(!locked)setTime(e.currentTarget.currentTime)}}/>
          {showGuides&&ready&&!error&&<GuideLayer {...{guides,points,teams,manual,confirm}}/>}
          {points.map((p,i)=>p&&<div key={i} className={'mark-dot'+(i>=4?' hive-dot':'')+(i===active?' chosen':'')}
            style={{left:p[0]*100+'%',top:p[1]*100+'%','--tone':colors[i]}}>
            <b>{i<4?teams[i]||names[i]:i===4?'红巢':'蓝巢'}</b>
          </div>)}
          <canvas className="mark-zoom" width="144" height="144" ref={zoom} hidden aria-hidden="true"/>
        </div>
        <div className="mark-scrub">
          <button title="后退 0.04 秒" disabled={locked||!duration} onClick={()=>seek(time-.04)}><StepBack/></button>
          <button title={playing?'暂停选帧':'播放选帧'} disabled={locked||!duration}
            onClick={()=>playing?video.current.pause():video.current.play().catch(()=>{})}>{playing?<Pause/>:<Play/>}</button>
          <button title="前进 0.04 秒" disabled={locked||!duration} onClick={()=>seek(time+.04)}><StepForward/></button>
          <time>{preciseClock(time)}</time>
          <input type="range" aria-label="选择标记画面" min="0" step=".001" max={duration} value={time}
            style={{'--fill':(duration?time/duration*100:0)+'%'}} disabled={locked||!duration} onChange={e=>seek(+e.target.value)}/>
          <time>{preciseClock(duration)}</time>
        </div>
        {!error&&<div className="mark-legend">
          {!showGuides?<small>自动参考已关闭，请手动标记位置</small>:!ready?<small>正在读取画面…</small>:
            guides.length?<><span>车辆 {guides.filter(g=>g.kind==='robot').length}</span>
            <span>蜂巢 {guides.filter(g=>g.kind!=='robot').length}</span>
            <small>{manual?'点击画面任意位置重新标记':'框上队号为推测，可在列表修改'}</small></>:
            <small>当前画面未识别到目标，仍可手动标记</small>}
        </div>}
        {error?<p className="error">{error}</p>:<p className="mark-help">{locked?
          <><LockKeyhole/>画面已锁定。重选画面会清除位置，保留队号。</>:
          '拖动进度条，选择四辆车和两个蜂巢都清晰可见的一帧。首次标记后画面会锁定。'}</p>}
      </div>
      <div className="mark-side">
        <h3>追踪标记 <span>{count} / 6</span></h3>
        {names.map((name,i)=><div key={i} className="mark-row" style={{'--tone':colors[i]}}>
          <button aria-pressed={active===i} aria-label={'标记'+name} title="手动定位" onClick={()=>{select(i);setManual(true)}}>
            <span>{points[i]?<Check/>:i+1}</span>{name}
          </button>
          {i<4&&<input ref={el=>{inputs.current[i]=el}} value={teams[i]} aria-label={name+' 队号'} inputMode="numeric" placeholder="输入队号"
            maxLength={6} onChange={e=>{
              const n=e.target.value.replace(/\D/g,'')
              edited.current.add(i)
              setTeams(teams.map((s,j)=>i===j?n:s))
            }}/>}
        </div>)}
        <div className="mark-tools">
          <button disabled={!locked} onClick={undo}><Undo2/>撤销</button>
          <button disabled={!locked} onClick={clear}><RotateCcw/>重选画面</button>
        </div>
      </div>
    </div>
    <div className="mark-bottom">
      <p className={count===6&&problem?'error':'mark-help'} aria-live="polite">{count===6&&problem?problem:
        '请核对队号和联盟。程序会从标记帧向前、向后追踪整场。'}</p>
      <button className="outline" onClick={()=>{video.current.pause();start()}}>跳过标记，自动识别</button>
      <button className="primary" disabled={!!problem||!!error||!ready} onClick={()=>start(config)}><ScanLine/>开始追踪</button>
    </div>
  </section>
}
