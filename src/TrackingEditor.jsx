import React,{useEffect,useRef,useState} from 'react'
import {Check} from 'lucide-react'
import {label,preciseClock} from './data'
import {positions,paint,camera,floor,hiveState} from './scene'
import {correctTracking} from './corrections'

export function TrackingEditor({m,time,video,commit,close}){
  const canvas=useRef()
  const [a,select]=useState(0),[b,exchange]=useState(-1),[marks,mark]=useState({})
  const [w,h]=m.scene.size
  const [[sx,kx,dx],[,sy,dy]]=m.scene.crop
  const counts=hiveState(m.scene.tips,time)
  const points=positions(m.tracks,time)
  const swap=b>=0&&a!==b?[a,b]:null
  useEffect(()=>{
    const v=video.current
    const paint=()=>canvas.current?.getContext('2d').drawImage(v,0,0,w,h)
    if(!v.seeking)paint()
    v.addEventListener('seeked',paint)
    return ()=>v.removeEventListener('seeked',paint)
  },[w,h,video])
  function pick(e){
    const r=e.currentTarget.getBoundingClientRect()
    const y=((e.clientY-r.top)*h/r.height-dy)/sy
    const x=((e.clientX-r.left)*w/r.width-dx-y*kx)/sx
    if(y>=260&&y<=440)mark({...marks,[a]:floor([x,y])})
  }
  function submit(e){
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const values=counts.map((v,i)=>f.get('tips'+i)===''?v:+f.get('tips'+i))
    commit(correctTracking(m,time,{swap,marks,counts:values}))
  }
  const teams=m.teams.map((v,i)=><option key={i} value={i}>{i<2?'红方':'蓝方'} · {label(m,i)}</option>)
  return <form className="tracking-editor" onSubmit={submit}>
    <div className="calibration-view" onClick={pick}>
      <canvas ref={canvas} width={w} height={h}/>
      {points.map((p,i)=>{
        const from=swap?.includes(i)?a+b-i:i
        const [x,y]=camera(marks[i]||points[from])
        return <b key={i} style={{left:(sx*x+kx*y+dx)*100/w+'%',top:(sy*y+dy)*100/h+'%',borderColor:paint[i],color:paint[i]}}>{label(m,i)}</b>
      })}
    </div>
    <div className="split">
      <label>选择车辆<select value={a} onChange={e=>{select(+e.target.value);exchange(-1)}}>{teams}</select></label>
      <label>从此处互换队号<select value={b} onChange={e=>exchange(+e.target.value)}>
        <option value="-1">不互换</option>{teams.filter((_,i)=>i!==a)}
      </select></label>
    </div>
    <p className="note">暂停于 {preciseClock(time)}。点击画面中车底中心可微调附近车位。互换会同步调整此后的轨迹和自动识别记录，保留人工记录。</p>
    <div className="split">{counts.map((n,i)=><label key={i}>{i?'蓝':'红'}方蜂巢翻转次数
      <input name={'tips'+i} type="number" min="0" max="99" placeholder="待识别" defaultValue={n??''}/>
    </label>)}</div>
    <p className="note">次数校正持续到该侧下一次识别到翻转。</p>
    <div className="actions"><button type="button" className="outline" onClick={close}>取消</button>
      <button className="primary"><Check/>应用</button></div>
  </form>
}
