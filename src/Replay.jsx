import React,{useState,useEffect,useRef,useMemo} from 'react'
import {Video, Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Maximize, Minimize, ChartNoAxesColumn, Pencil, Plus, ScanLine, Columns2, Map, Film} from 'lucide-react'
import {label,clock,preciseClock,color,timeline,phaseMarkers} from './data'
import {PhaseRail} from './PhaseRail'

import {Arena,CameraEffects,snapshot} from './Arena'
import {pieces,flights,hiveState} from './scene'

export function Replay({m,src,time,setTime,video,seek,notify,view,setView,focus,setFocus,rate,setRate,endRound,open}){
  const [effects,setEffects]=useState(true)
  const data=m.scene
  const [frameTime,setFrameTime]=useState(time)
  const [ready,setReady]=useState(false)
  const model=useMemo(()=>snapshot(m,frameTime,pieces(data?.floor,frameTime),flights(m,frameTime),hiveState(data?.tips,frameTime)),[m,frameTime])
  const choose=i=>setFocus(focus===i?-1:i)
  const panel=useRef()
  const [playing,play]=useState(false),[full,setFull]=useState(false)
  const [volume,setVolume]=useState(.7)
  const [duration,setDuration]=useState(m.duration)
  useEffect(()=>{
    const onFull=()=>setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange',onFull)
    return ()=>document.removeEventListener('fullscreenchange',onFull)
  },[])
  useEffect(()=>{
    const el=video.current
    let id,animation,closed=false
    const sync=t=>{
      if(closed || el.seeking || !Number.isFinite(t))return
      if(el.readyState>=2)setReady(true)
      setFrameTime(t)
      setTime(t)
    }
    const onSeek=()=>sync(el.currentTime)
    const onFrame=(_,frame)=>{
      if(closed)return
      // Use the timestamp of the displayed frame. A queued callback from
      // before a scrub must not put the overlay back at the old position.
      if(!el.paused && Math.abs(frame.mediaTime-el.currentTime)<.16*el.playbackRate+.04)
        sync(frame.mediaTime)
      id=el.requestVideoFrameCallback(onFrame)
    }
    const tick=()=>{
      if(!el.paused)sync(el.currentTime)
      animation=requestAnimationFrame(tick)
    }
    el.addEventListener('seeked',onSeek)
    el.addEventListener('loadeddata',onSeek)
    el.addEventListener('pause',onSeek)
    if(el.readyState>=2)onSeek()
    // Hidden videos may not be composited in sandbox-only mode.
    if(el.requestVideoFrameCallback && view!=='map')id=el.requestVideoFrameCallback(onFrame)
    else if(playing)animation=requestAnimationFrame(tick)
    return ()=>{
      closed=true
      if(id!=null)el.cancelVideoFrameCallback(id)
      if(animation!=null)cancelAnimationFrame(animation)
      el.removeEventListener('seeked',onSeek)
      el.removeEventListener('loadeddata',onSeek)
      el.removeEventListener('pause',onSeek)
    }
  },[video,view,playing,setTime])
  useEffect(()=>{video.current.playbackRate=rate},[rate])
  function toggle(){
    const el=video.current
    if(el.paused)el.play().catch(()=>notify('无法播放，请检查视频是否为 H.264 编码'))
    else el.pause()
  }
  function sound(v){setVolume(v);video.current.volume=v}
  return <section className="panel player" ref={panel}>
    <div className="panelhead playhead"><h2><Video fill="currentColor"/>比赛回放</h2>
      <div className="view-tools">
        <select aria-label="聚焦车辆" value={focus} onChange={e=>setFocus(+e.target.value)}>
          <option value="-1">全部车辆</option>
          {m.teams.map((team,i)=><option key={i} value={i}>{label(m,i)}</option>)}
        </select>
        {view!=='map'&&<button aria-pressed={effects} className="effect-toggle" onClick={()=>setEffects(!effects)} title="切换机器人、地面球与发射轨迹"><ScanLine/>追踪特效</button>}
      </div>
      <div className="segments">{[['video','视频',Film],['map','沙盘',Map],['split','并排',Columns2]].map(([key,text,Icon])=>
        <button key={key} aria-pressed={view===key} className={view===key?'selected':''} onClick={()=>setView(key)}><Icon/>{text}</button>)}</div>
    </div>
    <div className={'views '+view} data-frame={frameTime} aria-busy={!ready}>
      {!ready&&<span className="replay-loading">正在同步录像和沙盘…</span>}
      <div className="screen" onClick={toggle}>
      <video ref={video} src={src} playsInline preload="auto"
        onLoadedMetadata={e=>{const v=e.target;setDuration(v.duration);v.volume=volume;v.currentTime=Math.min(time,v.duration)}}
        onPlay={()=>play(true)} onPause={()=>{endRound();play(false)}}
        onError={()=>{setReady(true);notify('视频解码失败，请使用 H.264 MP4 文件')}}
        className={m.media==='sample'?'crop':''}/>
      {effects&&view!=='map'&&<CameraEffects {...{m,model,focus,choose}}/>}
      </div>
      {view!=='video'&&<Arena {...{m,model,focus,choose,toggle}}/>}
    </div>
    <div className="controls">
      <button title="后退 5 秒" onClick={()=>seek(time-5)}><SkipBack fill="currentColor"/></button>
      <button className="mint" title={playing?'暂停':'播放'} onClick={toggle}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button>
      <button title="前进 5 秒" onClick={()=>seek(time+5)}><SkipForward fill="currentColor"/></button>
      <span>{clock(time)} <em>/</em> {clock(duration)}</span>
      <div className="seek">
        <PhaseRail {...{m,time,duration,seek}}/>
        <input type="range" aria-label="播放进度" min="0" max={duration} step=".001" value={Math.min(time,duration)} onChange={e=>seek(+e.target.value)} style={{'--fill':time/duration*100+'%'}}/>
      </div>
      <select aria-label="播放速度" value={rate} onChange={e=>{setRate(+e.target.value);video.current.playbackRate=+e.target.value}}>
        {[.25,.35,.5,1,1.5,2,3].map(n=><option key={n} value={n}>{n===1?'1.0':n}×</option>)}</select>
      <button title={volume?'静音':'恢复声音'} onClick={()=>sound(volume?0:.7)}>{volume?<Volume2/>:<VolumeX/>}</button>
      <input className="volume" type="range" aria-label="音量" min="0" max="1" step=".01" value={volume} onChange={e=>sound(+e.target.value)} style={{'--fill':volume*100+'%'}}/>
      <button title="全屏" onClick={()=>full?document.exitFullscreen():panel.current.requestFullscreen()}>{full?<Minimize/>:<Maximize/>}</button>
    </div>
    {(effects||view==='map')&&<div className="tracking-key">
      <span>花粉</span><span>红花蜜</span><span>蓝花蜜</span>
      <small>{model.hidden?'遮挡或跟踪不稳，已隐藏部分车标':m.tracks.length?'车位与球路为估算，球位仅含可见目标':'此录像无自动轨迹'}</small>
      {data?.calibration&&<button className="effect-toggle" onClick={()=>{video.current.pause();seek(data.calibration.time)}}
        title={'返回手动标记帧 '+preciseClock(data.calibration.time)}>标记帧 {clock(data.calibration.time)}</button>}
      {m.scene&&m.tracks.length>0&&<button type="button" className="effect-toggle" onClick={()=>open('tracking')}><Pencil/>校正追踪</button>}
    </div>}
  </section>
}

export function Feed({m,time,seek,open}){
  const [filter,filterBy]=useState('all')
  const rows=useMemo(()=>timeline(m,filter),[m,filter])
  const markers=useMemo(()=>phaseMarkers(m),[m])
  const current=markers.find(p=>time>=p.t && time<p.end)
  // At the exact boundary, keep the separator in view even if eight
  // checks share its timestamp.
  const boundary=rows.findLastIndex(e=>e.boundary&&e.t<=time&&time-e.t<.3)
  const active=boundary>=0?boundary:rows.findLastIndex(e=>e.t<=time)
  const list=useRef()
  useEffect(()=>{
    const el=list.current, row=el.children[active]
    const align=()=>{el.scrollTop=row?row.offsetTop-Math.floor(el.clientHeight*.38/row.offsetHeight)*row.offsetHeight:0}
    align()
    const observer=new ResizeObserver(align)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[active,filter])
  return <section className="panel feed">
    <div className="panelhead"><h2><ChartNoAxesColumn strokeWidth={3.5}/>侦察记录
      {current&&<span className={'phase-badge phase-'+current.key}>{current.short}</span>}</h2>
      <button className="icon" title="添加记录" onClick={()=>open('event')}><Plus/></button>
      <select value={filter} onChange={e=>filterBy(e.target.value)} aria-label="筛选侦察记录"><option value="all">全部</option><option value="score">比分</option><option value="vision">待复核</option>{m.teams.map((v,i)=><option key={i} value={i}>{label(m,i)}</option>)}</select></div>
    <div className="log" ref={list}>
      {useMemo(()=>rows.map((e,j)=>{
        if(e.boundary)return <button key={e.boundary} className={'row phase-row phase-'+e.boundary+(active===j?' current':'')}
          onClick={()=>seek(e.t)} title={'跳到'+e.text+' · '+preciseClock(e.t)}>
          <time>{preciseClock(e.t)}</time><b>{e.text}</b>{e.boundary==='break'&&m.tele>e.t&&<span>进入过渡期</span>}
        </button>
        const side=e.i!=null?color(e.i):e.side!=null?color(e.side*2):'neutral'
        return <div className={'row '+side+(active===j?' current':'')} key={j}>
          <button className="moment" onClick={()=>seek(e.t)} title={'跳到 '+e.t+' 秒'}>
            <time>{clock(e.t)}</time><i/>
            <b className="chip">{e.i!=null?label(m,e.i):e.side==null?'阶段':e.side?'蓝方':'红方'}</b>
            <span>{e.text}</span>
            <strong>{e.points|| (e.source==='vision'?'估':e.n?'×'+e.n:'')}</strong>
          </button>
          {e.index!=null||e.score!=null||e.check!=null?<button className="edit" title="校正记录" onClick={()=>{seek(e.t);open(e.check!=null?'info':e.score!=null?'score':'event',e.index??e.score)}}><Pencil/></button>:null}
        </div>
      }),[rows,m,active,seek,open])}
      {rows.length===markers.length && <p className="empty">没有符合条件的记录</p>}
    </div>
    <div className="feedfoot">「估」为视觉估算，点击记录跳转，点铅笔校正</div>
  </section>
}

