import React,{useState,useRef,useEffect,useCallback,memo} from 'react'
import {createRoot} from 'react-dom/client'
import {Crosshair,Upload,Save,Download,ChevronDown,X,FileVideo,Database,Trash2,Check,FileJson,FileSpreadsheet,Info} from 'lucide-react'
import {types,label,clock,color,download,flag} from './data'
import {server,videoSource,openMatch,listMatches,saveMatch,deleteMatch,recognize,shareMatch,unpack} from './portable'
import {Replay,Feed} from './Replay'
import {TrackingEditor} from './TrackingEditor'
import {Calibration} from './Calibration'
import {ScoreChart,Accuracy as AccuracyPanel} from './Charts'
import {Teams as TeamsPanel,TeamEditor} from './TeamReview'
import {ShotMap,OriginPicker} from './ShotMap'
import {isShot,shotPiece,shotHive} from './scene'
import teamLogo from './img-19682.png?inline'
import './style.css'
import './replay.css'
import './review.css'
import './calibration.css'

// Keep the static panels out of the video frame update.
const Teams=memo(TeamsPanel), Accuracy=memo(AccuracyPanel)

function Scoreboard({m}){
  const last=m.scores.at(-1)
  return <div className="scoreboard" title="录像末次记录比分">
    {[0,2].map(i=><div className={'alliance '+color(i)} key={i}><h3>{i?'蓝':'红'}方联盟</h3>
      <span>＃ {label(m,i)}</span><span>＃ {label(m,i+1)}</span></div>)}
    <div className="total"><b>{last?.[1]??'—'}</b><span>:</span><b>{last?.[2]??'—'}</b></div>
  </div>
}

function Modal({title,close,children}){
  const ref=useRef(null)
  useEffect(()=>{ref.current.showModal()},[])
  return <dialog ref={ref} onCancel={e=>{e.preventDefault();close?.()}} onClick={e=>{if(e.target===ref.current)close?.()}}>
    <div className="inner"><div className="modaltitle"><h2>{title}</h2>{close&&<button className="icon" title="关闭" onClick={close}><X/></button>}</div>{children}</div>
  </dialog>
}

function Edit({m,time,modal,commit,close}){
  const {kind,index}=modal
  const info=kind==='info',score=kind==='score',edit=index!=null
  const event=m.events[index],value=m.scores[index]||m.scores.findLast(r=>r[0]<=time)
  const [error,setError]=useState('')
  const [origin,setOrigin]=useState(event?.origin)
  const [draft,setDraft]=useState({t:event?.t??time,i:event?.i??0,k:event?.k??'pollen'})
  function submit(e){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    const number=name=>form.get(name)===''?null:Number(form.get(name))
    if(info){
      const name=form.get('name').trim()
      const teams=form.getAll('team').map(s=>s.trim())
      const checks=Array.from({length:8},(_,j)=>form.get('check'+j)).map(s=>s==='待核'?null:s==='是')
      const start=number('start'),pause=number('pause'),tele=number('tele')
      if(!name)return setError('请填写场次名称')
      if(new Set(teams.filter(Boolean)).size!==teams.filter(Boolean).length)return setError('请检查重复的队号')
      if((start??0)>(pause??tele??m.duration)||(pause??0)>(tele??m.duration))return setError('请按时间顺序填写阶段')
      commit({name,teams,checks,start,pause,tele})
    }else if(score){
      const scores=m.scores.filter((r,j)=>j!==index && r[0]!==number('time'))
      scores.push([number('time'),number('red'),number('blue')])
      commit({scores:scores.sort((a,b)=>a[0]-b[0])})
    }else{
      const events=m.events.filter((r,j)=>j!==index)
      const next={t:number('time'),i:number('team'),k:form.get('kind'),n:number('n'),source:'manual'}
      if(isShot(next)){
        if(origin)next.origin=origin
        if(form.get('hive')!=='')next.hive=number('hive')
        if(form.get('hiveEnd'))next.hiveEnd=form.get('hiveEnd')
        if(event?.t===next.t&&isShot(event)&&shotHive(event)===shotHive(next)){
          for(const key of ['impact','trace','launch','estimatedOrigin'])if(event[key]!=null)next[key]=event[key]
        }
        if(form.has('piece'))next.piece=form.get('piece')
      }
      events.push(next)
      commit({events:events.sort((a,b)=>a.t-b.t)})
    }
  }
  function remove(){
    const key=score?'scores':'events'
    commit({[key]:m[key].filter((_,j)=>j!==index)})
  }
  const seconds=(name,t,required=false)=><input name={name} type="number" min="0" max={m.duration} step="any" defaultValue={t??''} required={required}/>
  return <form onSubmit={submit} onChange={e=>{
    if(!info&&!score){
      const f=new FormData(e.currentTarget)
      setDraft({t:+f.get('time'),i:+f.get('team'),k:f.get('kind')})
    }
  }}>
    {info?<><label>场次名称<input name="name" required defaultValue={m.name} maxLength={36}/></label>
      <div className="teamform"><span>联盟</span><span>队号</span><span>远离边墙</span><span>自动停泊</span>
        {m.teams.map((team,i)=><React.Fragment key={i}>
          <b className={color(i)}>{['红 1','红 2','蓝 1','蓝 2'][i]}</b>
          <input name="team" aria-label={'队号 '+(i+1)} inputMode="numeric" pattern="[0-9]{1,6}" defaultValue={team}/>
          {[i,i+4].map(j=><select key={j} name={'check'+j} aria-label={(j<4?'离墙':'停泊')+(i+1)} defaultValue={flag(m.checks[j])}>{['待核','是','否'].map(v=><option key={v}>{v}</option>)}</select>)}
        </React.Fragment>)}</div>
      <div className="split"><label>自动开始 (秒){seconds('start',m.start)}</label><label>自动结束 (秒){seconds('pause',m.pause)}</label><label>手动开始 (秒){seconds('tele',m.tele)}</label></div>
      <p className="note">队号顺序按记分牌从上到下排列。阶段时间使用视频进度，留空表示未知。</p>
    </>:<>
      <label>录像时间 (秒){seconds('time',edit?(score?value[0]:event.t):Math.min(+time.toFixed(2),m.duration),true)}</label>
      {score?<div className="split">{['red','blue'].map((s,i)=><label key={s}>{i?'蓝方':'红方'}累计分数<input type="number" name={s} required min="0" max="9999" defaultValue={value?.[i+1]??0}/></label>)}</div>:
        <><label>队伍<select name="team" defaultValue={event?.i??0}>{m.teams.map((v,i)=><option key={i} value={i}>{i<2?'红方':'蓝方'} · {label(m,i)}</option>)}</select></label>
        <label>侦察事件<select name="kind" defaultValue={event?.k}>{Object.entries(types).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        {['miss','pending'].includes(draft.k)&&<label>投射球种<select name="piece" defaultValue={shotPiece(event)}>
          <option value="pollen">花粉</option><option value="nectar">花蜜</option>
        </select></label>}
        <label>数量<input type="number" name="n" required min="1" max="999" defaultValue={event?.n??1}/></label>
        {isShot(draft)&&<>
          <div className="split">
            <label>目标蜂巢<select name="hive" defaultValue={event?.hive??''}>
              <option value="">跟随队伍联盟</option><option value="0">红方蜂巢</option><option value="1">蓝方蜂巢</option>
            </select></label>
            <label>投射端<select name="hiveEnd" defaultValue={event?.hiveEnd??''}>
              <option value="">按翻转状态</option><option value="far">远端</option><option value="near">近端</option>
            </select></label>
          </div>
          <OriginPicker {...{m,origin,setOrigin}} t={draft.t} i={draft.i}
            estimatedOrigin={event?.t===draft.t?event.estimatedOrigin:undefined}
            launch={event?.t===draft.t?event.launch:undefined}
            impact={event?.t===draft.t?event.impact:undefined}/>
        </>}
        <p className="note">投射数由命中和未命中记录相加得到。队伍统计中手动设置的数值优先，记分牌比分单独记录。</p></>}
    </>}
    {error&&<div className="error">{error}</div>}
    <div className="actions">{edit&&<button type="button" className="danger" onClick={remove}><Trash2/>删除记录</button>}<button type="button" className="outline" onClick={close}>取消</button><button className="primary"><Check/>应用</button></div>
  </form>
}

function UploadForm({load,setBusy}){
  const [progress,set]=useState(null),[error,fail]=useState(''),input=useRef()
  const [file,choose]=useState(null)
  const controller=useRef()
  function pick(file){
    if(!file)return
    if(!/\.mp4$/i.test(file.name)||file.size>2*1024**3)return fail('请选择 2 GB 以内的 MP4 视频')
    fail('');choose(file)
  }
  async function upload(calibration){
    const job=new AbortController()
    controller.current=job
    setBusy(true);set(-1);fail('')
    try{
      const {data,video}=await recognize(file,set,job.signal,calibration)
      if(!job.signal.aborted)await load({data:{...data,name:data.name||file.name.slice(0,-4)},video})
    }catch(e){if(!job.signal.aborted)fail(e.message)}finally{set(null);setBusy(false)}
  }
  return <>
    <div hidden={progress!=null}>
    {file?<Calibration file={file} start={upload} change={()=>{choose(null);fail('')}}/>:
    <button className="drop" onClick={()=>input.current.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();pick(e.dataTransfer.files[0])}}>
      <FileVideo/><b>选择视频或拖放到这里</b><span>MP4 · H.264 · 最大 2 GB</span>
    </button>}
    </div>
    {progress!=null&&<div className="working"><b>{progress<0?'正在导入视频…':'正在识别记分牌与场内动作　'+progress+'%'}</b><progress max="100" value={Math.max(0,progress)}/><span>视频仅在本机处理，请保持窗口打开</span>
      {!server&&<button className="outline" onClick={()=>controller.current.abort()}>取消分析</button>}</div>}
    <input hidden type="file" accept=".mp4,video/mp4" ref={input} onChange={e=>{pick(e.target.files[0]);e.target.value=''}}/>
    {(!file||progress!=null)&&<p className="note">选择录像后可先标记车辆和蜂巢。请使用正面固定机位，比分、阶段和翻转次数需兼容的 BIOBUZZ 记分牌。遮挡和运动模糊可能导致误判。{server?'上传的录像保存在本机 matches 目录。':'浏览器在本机分析录像。点击「保存数据」后，录像和结果保存在当前浏览器。'}</p>}
    {error&&<p className="error">{error}</p>}
  </>
}

function Library({load,current}){
  const [items,set]=useState([]),[error,fail]=useState('')
  const input=useRef()
  useEffect(()=>{listMatches().then(set).catch(e=>fail(e.message))},[])
  async function restore(e){
    const files=[...e.target.files]
    e.target.value=''
    if(!files.length)return
    try{await load(await unpack(files),true)}catch(e){fail(e.message)}
  }
  async function remove(r){
    if(!window.confirm('从此浏览器删除「'+r.name+'」及其录像？此操作无法撤销。'))return
    try{await deleteMatch(r.id);set(items.filter(v=>v.id!==r.id))}catch(e){fail(e.message)}
  }
  return <div className="library">
    {!server&&<>
      <button onClick={()=>input.current.click()}><Upload/><span><b>导入比赛包</b><small>选择 .fieldscout，或同时选择 JSON 和原始 MP4</small></span></button>
      <input type="file" hidden ref={input} multiple accept=".fieldscout,.json,.mp4" onChange={restore}/>
      <p className="note">此比赛库只保存在当前浏览器。换设备或清理浏览器数据前，请先导出比赛包。</p>
    </>}
    <button onClick={()=>load('sample')}><FileVideo/><span><b>资格赛 Q7 · 示例比赛</b><small>19705 / 19613　对阵　19682 / 19660</small></span><strong>96 : 196</strong></button>
    {items.map(r=><div className="library-row" key={r.id}><button onClick={()=>load(r.id)}><Database/><span><b>{r.name}</b><small>{r.teams.join(' / ')}<br/>{new Date(r.saved).toLocaleString('zh-CN')}</small></span><strong>{r.score.join(' : ')}</strong></button>
      {!server&&r.id!==current&&<button className="remove-match" title={'删除 '+r.name} onClick={()=>remove(r)}><Trash2/></button>}</div>)}
    {!items.length&&<p className="note">{error||'保存分析后，可以在这里重新打开比赛。'}</p>}
  </div>
}

function App(){
  const [m,update]=useState(null),[time,setTime]=useState(0),[modal,setModal]=useState(null)
  const [message,msg]=useState(''),[dirty,mark]=useState(false),[revision,bump]=useState(0)
  const [busy,setBusy]=useState(false)
  const [media,setMedia]=useState(null)
  const video=useRef(),timer=useRef(),roundEnd=useRef(null)
  const [view,setView]=useState('split'),[focus,setFocus]=useState(-1)
  const [stage,setStage]=useState(0),[rate,setRate]=useState(1)
  const endRound=useCallback(()=>{
    if(!roundEnd.current)return
    setRate(roundEnd.current.rate)
    roundEnd.current=null
  },[])
  function replayRound(start,end){
    const v=video.current
    seek(start-.21)
    roundEnd.current={t:Math.min(m.duration,end+.38),rate}
    setRate(.35)
    v.play().catch(()=>{endRound();notify('未能启动慢放，请检查视频')})
    v.closest('.player').scrollIntoView({block:'center',behavior:'smooth'})
  }
  useEffect(()=>{
    if(roundEnd.current && (time>=roundEnd.current.t||video.current.ended)){
      video.current.pause()
      endRound()
    }
  },[time])
  function notify(s){
    clearTimeout(timer.current);msg(s);timer.current=setTimeout(()=>msg(''),3500)
  }
  const seek=useCallback(t=>{
    endRound()
    const v=video.current
    const pos=Math.max(0,Math.min(t,v.duration||m.duration))
    v.currentTime=pos;setTime(pos)
  },[m?.duration,endRound])
  const open=useCallback((kind,index)=>{
    video.current?.pause()
    setModal({kind,index})
  },[])
  function close(){setModal(null)}
  async function load(item,restored=false){
    if(dirty&&!window.confirm('当前修改尚未保存，确定切换比赛吗？'))return
    try{
      const {data,video:file}=typeof item==='string'?await openMatch(item):item
      const sample=item==='sample'
      const match={...data,media:data.media||'sample'}
      setMedia({src:videoSource(match,file),file})
      update(match)
      roundEnd.current=null;setRate(1);setFocus(-1);setStage(0)
      bump(r=>r+1);setTime(sample?59.76:data.scene?.calibration?.time??0);mark(typeof item!=='string');close()
      if(!data.supported)open('info')
      else if(typeof item!=='string')notify(restored?'已导入比赛，点击保存数据加入比赛库':'分析完成，请复核估算记录')
    }catch(e){notify(e.message)}
  }
  useEffect(()=>{load('sample')},[])
  useEffect(()=>()=>{if(media?.src.startsWith('blob:'))URL.revokeObjectURL(media.src)},[media])
  useEffect(()=>{
    if(!dirty)return
    const warn=e=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  const jump=useCallback((i,t)=>{
    const v=video.current
    v.pause()
    setFocus(i)
    seek(t)
    v.closest('.player').scrollIntoView({block:'center',behavior:'smooth'})
  },[seek])
  const onNote=useCallback((i,text)=>{
    update(prev=>({...prev,notes:{...prev.notes,[i]:text}}))
    mark(true)
  },[])
  const saving=useRef(false),latest=useRef(m)
  latest.current=m
  const save=useCallback(async()=>{
    if(saving.current)return
    saving.current=true
    try{
      const ids=await saveMatch(m,media.file)
      if(latest.current.media!==m.media||latest.current.id!==m.id)return
      update(prev=>({...prev,...ids}))
      if(latest.current===m){mark(false);notify(server?'已保存到本机比赛库':'已保存到当前浏览器的比赛库')}
      else notify('上一次修改已保存，新修改仍需保存')
    }catch(e){notify(e.message)}finally{saving.current=false}
  },[m,media])
  async function share(){
    setBusy(true)
    try{await shareMatch(m,media.file);close()}catch(e){close();notify(e.message)}finally{setBusy(false)}
  }
  const titles={tracking:'校正车辆与蜂巢',library:'比赛库',upload:'上传比赛视频',export:'导出数据',info:'校正场次与队伍',event:modal?.index!=null?'校正侦察记录':'添加侦察记录',score:'记分牌比分',team:'修改队伍统计'}
  function commit(patch){update({...m,...patch});mark(true);close()}
  if(!m)return <div className="loading">{message||'正在读取比赛…'}<button className="outline" onClick={()=>load('sample')}>重新读取</button></div>
  return <>
    <header><div className="wrap nav">
      <div className="brand"><Crosshair/>FieldScout<img src={teamLogo} alt="IMG 19682" width="378" height="230"/></div>
      <button className="active" onClick={()=>window.scrollTo({top:0,behavior:'smooth'})}>比赛分析</button>
      <button onClick={()=>open('library')}>比赛库</button>
      <button className="primary" onClick={()=>open('upload')}><Upload/>上传视频</button>
    </div></header>
    <main className="wrap">
      <div className="toolbar">
        <button className="match" onClick={()=>open('library')}><h1>{m.name}</h1><ChevronDown/></button>
        <span className="badge">{dirty?'未保存':m.id?'已保存':m.media==='sample'?'示例比赛':'待复核'}</span>
        <button className="outline" onClick={save}><Save/>保存数据</button>
        <button className="outline" onClick={()=>open('export')}><Download/>导出</button>
      </div>
      <Scoreboard m={m}/>
      {!m.supported&&<p className="warn"><Info/>未识别到兼容记分牌，请校正阶段和队号后手动记录。此录像没有自动轨迹。</p>}
      {m.scene?.hasBoard===false&&<p className="warn"><Info/>已按标记追踪。未读到兼容记分牌，阶段、比分和蜂巢翻转次数需人工核对。</p>}
      <div className="grid" data-view={view} key={revision}>
        <Replay src={media.src} {...{m,time,setTime,video,seek,notify,view,setView,focus,setFocus,rate,setRate,endRound,open}}/>
        <Feed {...{m,time,seek,open}}/>
        <div className="analysis-stack">
          <ScoreChart {...{m,time,seek,open}}/>
          <Accuracy {...{m,stage,setStage,focus,setFocus}}/>
        </div>
        <ShotMap {...{m,stage,focus,setFocus,seek,time,replayRound,video}}/>
      </div>
      <Teams key={'teams-'+revision} {...{m,open,jump,onNote,save,dirty}}/>
    </main>
    {modal && <Modal title={titles[modal.kind]} close={busy?null:close}>
      {modal.kind==='library'?<Library load={load} current={m.id}/>:modal.kind==='upload'?<UploadForm load={load} setBusy={setBusy}/>:
        modal.kind==='export'?<div className="library">
          <button onClick={share} disabled={busy}><FileVideo/><span><b>{busy?'正在打包…':'比赛包 · 跨设备复盘'}</b><small>含统计、轨迹、备注及录像，Q7 示例使用内置视频。可在网页版比赛库导入。</small></span><Download/></button>
          <button onClick={()=>{download(m,'csv');close()}}><FileSpreadsheet/><span><b>CSV 电子表格</b><small>队伍统计、问题与备注、侦察记录和比分</small></span><Download/></button>
          <button onClick={()=>{download(m,'json');close()}}><FileJson/><span><b>JSON 完整数据</b><small>含阶段时间与轨迹，不含原视频</small></span><Download/></button></div>:
          modal.kind==='tracking'?<TrackingEditor {...{m,time,video,commit,close}}/>:
          modal.kind==='team'?<TeamEditor i={modal.index} {...{m,commit,close}}/>:
          <Edit {...{m,time,modal,close,commit}}/>}
    </Modal>}
    {message&&<div className="toast" role="status">{message}</div>}
  </>
}

createRoot(document.getElementById('root')).render(<App/>)

