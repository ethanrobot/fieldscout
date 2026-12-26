import {Input,BlobSource,MP4,VideoSampleSink} from 'mediabunny'
import {Board,bounds} from './board.js'
import {Field,Shots,appearance} from './field.js'
import {Foreground} from './foreground.js'
import {bindTeams,manualGeometry,calibrationError} from './calibration.js'
import {previewCrop} from './guides.js'
import {recoverShots} from './recover.js'
import {locateHives,alignField,fieldTransform,cameraCrop} from './geometry.js'
import {reviewedFile,applyTracking} from './robots.js'

function scanner(video,reviewed,calibration){
  const canvas=document.createElement('canvas')
  canvas.width=960
  canvas.height=448
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  const width=video.videoWidth,height=video.videoHeight
  let seed=calibration&&manualGeometry(calibration,width,height)
  const board=new Board(),field=new Field()
  const foreground=reviewed?null:new Foreground()
  // Keep the temporal background under ~110 MB for long recordings.
  const stride=Math.max(1,Math.ceil(video.duration/(3600*.075)))
  function sampleFloor(f,t){
    field.step(f,t)
    if(field.last===t&&(field.detections.length-1)%stride===0)foreground?.add(f,t)
  }
  let shots=new Shots(seed?.hiveY,seed?.hiveX)
  let nearest=Infinity,lastBoardSearch=-1
  let crop,last=-1,transform,calibrated=false
  const opening=[],peaks=[]
  function observe(f,t){
    const aligned=alignField(f,transform)
    sampleFloor(aligned,t)
    if(field.last===t)board.readTips(f,t)
    shots.step(aligned,t,field)
  }
  function calibrate(){
    if(peaks.length>=3){
      const median=i=>peaks.map(p=>p[i]).sort((a,b)=>a-b)[peaks.length>>1]
      const x=median(0),y=median(1)
      if(peaks.filter(p=>Math.abs(p[0]-x)<6).length>=3)transform=fieldTransform([x,y])
    }
    calibrated=true
    for(const [f,t] of opening)observe(f,t)
    opening.length=0
  }
  function markedFrame(t,draw){
    // The scoreboard is a separate broadcast layer. Never stretch or
    // mirror it with the arena, and never gate tracking on successful OCR.
    if(crop||t-lastBoardSearch>=.5){
      ctx.resetTransform()
      if(!crop){
        lastBoardSearch=t
        draw(ctx)
        crop=previewCrop(bounds(ctx.getImageData(0,0,960,448).data),width,height)
      }
      if(crop){
        const [sx,sy,x,y]=crop
        ctx.setTransform(1/sx,0,0,1/sy,-x/sx,-y/sy)
        draw(ctx)
        const frame=ctx.getImageData(0,0,960,448).data
        if(board.read(frame,t)){
          if(field.last<0&&crop[3]+426*crop[1]>Math.max(...calibration.hives.map(p=>448*p[1]))+80){
            seed=manualGeometry(calibration,width,height,crop)
            shots=new Shots(seed.hiveY,seed.hiveX)
          }
          if(t-field.last>=.075)board.readTips(frame,t)
        }else crop=null
      }
    }
    const [[sx,,x],[,sy,y]]=seed.crop
    ctx.resetTransform()
    ctx.fillStyle='#888'
    ctx.fillRect(0,0,960,448)
    ctx.setTransform(width/(960*sx),0,0,height/(448*sy),-x/sx,-y/sy)
    draw(ctx)
    const aligned=ctx.getImageData(0,0,960,448).data
    if(Math.abs(t-seed.time)<nearest){
      nearest=Math.abs(t-seed.time)
      seed.looks=seed.robots.map(p=>appearance(aligned,p))
    }
    sampleFloor(aligned,t)
    shots.step(aligned,t,field)
  }
  function frame(t,draw){
    t=Math.max(0,Math.round(t*1000)/1000)
    if(t-last<.038)return
    last=t
    if(seed)return markedFrame(t,draw)
    if(!crop){
      ctx.resetTransform()
      draw(ctx)
      crop=bounds(ctx.getImageData(0,0,960,448).data)
      if(!crop)return
      if(width===960&&height===448&&Math.abs(crop[2])<3&&Math.abs(crop[3])<3)crop=[1,1,0,0]
      const [sx,sy,x,y]=crop
      ctx.setTransform(1/sx,0,0,1/sy,-x/sx,-y/sy)
    }
    draw(ctx)
    const f=ctx.getImageData(0,0,960,448).data
    const valid=board.read(f,t)
    if(!board.valid){crop=null;return}
    if(!valid&&!board.scores.length)return
    if(calibrated)return observe(f,t)
    const peak=locateHives(f)
    if(peak)peaks.push(peak)
    opening.push([f,t])
    if(opening.length>=8||peaks.length>=5)calibrate()
  }
  function finish(){
    if(!seed&&!calibrated)calibrate()
    const duration=video.duration
    const summary=board.summary()
    const m={...seed?bindTeams(summary,calibration.teams):summary,duration,tracks:[],events:[]}
    if(seed&&!summary.supported)Object.assign(m,{supported:true,name:'',start:null,pause:null,tele:null,
      checks:Array(8).fill(null),scores:[]})
    if(!m.supported)return {duration,supported:false,teams:Array(4).fill(''),checks:Array(8).fill(null),
      name:'',start:null,pause:null,tele:null,scores:[],events:[],tracks:[]}
    field.finish(false)
    m.scene={version:2,size:[width,height],floor:field.floor,tips:summary.supported?board.tips:[],
      crop:seed?.crop??cameraCrop(crop,width,height,transform),
      ...seed&&{calibration,hiveX:seed.hiveX,hiveY:seed.hiveY,hasBoard:summary.supported}}
    const start=m.start??0,tele=m.tele??(duration+1),pause=m.pause??tele
    m.events=shots.events.filter(e=>e.t>=start&&e.t<pause||e.t>=tele)
    const moving=foreground?.finish()
    const detections=moving?.some(([,boxes])=>boxes.length>=2)?moving:field.detections
    applyTracking(m,detections,reviewed,seed)
    return recoverShots({...m,observations:shots.observations})
  }
  return {frame,finish}
}

function waitFor(el,event,signal){
  return new Promise((resolve,reject)=>{
    const events=new AbortController()
    const done=err=>{
      clearTimeout(timer)
      events.abort()
      signal.removeEventListener('abort',stop)
      if(err)reject(err)
      else resolve()
    }
    const stop=()=>done(signal.reason)
    const error=()=>done(new Error('浏览器无法读取视频，请使用 H.264 编码的 MP4 文件'))
    const timer=setTimeout(error,30000)
    signal.addEventListener('abort',stop,{once:true})
    el.addEventListener(event,()=>done(),{signal:events.signal})
    el.addEventListener('error',error,{signal:events.signal})
    if(signal.aborted)stop()
  })
}

// Read presentation timestamps, not a calculated frame index. Broadcast
// recordings can have a variable frame rate and an audio offset.
async function decode(file,video,progress,signal,reviewed,calibration){
  const input=new Input({source:new BlobSource(file),formats:[MP4]})
  try{
    const track=await input.getPrimaryVideoTrack()
    if(!track||!await track.canDecode())return
    const scan=scanner(video,reviewed,calibration)
    const sink=new VideoSampleSink(track)
    let next=performance.now()+42,last=-1
    for await(const sample of sink.samples()){
      try{
        signal.throwIfAborted()
        const t=sample.timestamp
        if(t>1201)break
        scan.frame(t,ctx=>sample.draw(ctx,0,0,960,448))
        last=t
        if(performance.now()>=next){
          progress(Math.max(0,Math.min(99,Math.floor(t/video.duration*100))))
          await new Promise(resolve=>setTimeout(resolve,0))
          next=performance.now()+42
        }
      }finally{sample.close()}
    }
    if(last>=0)return scan.finish()
  }finally{input.dispose()}
}

export async function analyze(file,progress,signal,calibration){
  const video=document.createElement('video')
  video.preload='auto'
  video.muted=true
  video.playsInline=true
  const url=URL.createObjectURL(file)
  try{
    const ready=waitFor(video,'loadedmetadata',signal)
    video.src=url
    await ready
    if(!Number.isFinite(video.duration)||video.duration<=0||!video.videoWidth)
      throw Error('未读到有效的视频画面或时长')
    if(video.duration>1200)throw Error('请先剪辑为 20 分钟内的单场录像')
    if(calibration){
      const problem=calibrationError(calibration,video.duration)
      if(problem)throw Error(problem)
    }
    progress(0)
    const reviewed=!calibration&&await reviewedFile(file)
    if(typeof VideoDecoder!=='undefined'){
      try{
        const result=await decode(file,video,progress,signal,reviewed,calibration)
        if(result)return result
      }catch(error){
        signal.throwIfAborted()
        console.info('切换到浏览器兼容解码',error)
      }
    }
    // Also usable from browser contexts without a WebCodecs decoder.
    const scan=scanner(video,reviewed,calibration)
    for(let i=0;i/20<video.duration;i++){
      signal.throwIfAborted()
      const t=i/20
      const ready=waitFor(video,'seeked',signal)
      video.currentTime=t
      await ready
      scan.frame(t,ctx=>ctx.drawImage(video,0,0,960,448))
      if(i%5===0)progress(Math.floor(t/video.duration*100))
    }
    return scan.finish()
  }finally{
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
