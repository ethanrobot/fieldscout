import {api,types} from './data.js'
import example from '../sample.json' with {type:'json'}
import {analyze} from './vision/analyze.js'
import {calibrationError} from './vision/calibration.js'
import {recoverShots} from './vision/recover.js'
import {reviewedFile,referenceTracks,restoreReviewed,applyTracking} from './vision/robots.js'
import {camera,positions} from './scene.js'

// Only the Flask entry point opts in. Static hosts never probe a backend.
export const server=typeof document!=='undefined'&&document.documentElement.dataset.mode==='server'
const sample=recoverShots({...example,media:'sample'})
const unique=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')

let preview
function bundledVideo(){
  if(preview)return preview
  const tag=document.getElementById('sample-mp4')
  if(!tag)return './Q7.mp4'
  const encoded=tag.textContent.trim()
  const bytes=atob(encoded),view=new Uint8Array(bytes.length)
  for(let i=0;i<bytes.length;i++)view[i]=bytes.charCodeAt(i)
  preview=new Blob([view],{type:'video/mp4'})
  tag.remove()
  return preview
}

export function videoSource(m,video){
  if(server)return '/api/video/'+m.media
  const src=m.media==='sample'?bundledVideo():video
  if(!src)throw Error('这场比赛缺少录像，请重新导入比赛包')
  return typeof src==='string'?src:URL.createObjectURL(src)
}

// The index stays small. Do not read all videos or detailed tracks to list games.
let connection
function connect(){
  if(connection)return Promise.resolve(connection)
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('fieldscout-local',1)
    request.onupgradeneeded=()=>{
      for(const store of ['library','matches','videos'])request.result.createObjectStore(store)
    }
    request.onsuccess=()=>{
      connection=request.result
      connection.onversionchange=()=>{connection.close();connection=null}
      resolve(connection)
    }
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(new Error('本地比赛库正在使用中'))
  })
}
async function transaction(names,mode,commands){
  try{
    const db=await connect()
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(names,mode)
      tx.onabort=()=>reject(tx.error)
      const requests=commands(...names.map(n=>tx.objectStore(n)))
      tx.oncomplete=()=>resolve(requests.map(q=>q.result))
    })
  }catch(err){
    if(err?.name==='QuotaExceededError')throw Error('浏览器存储空间不足，请导出比赛包备份')
    throw Error('浏览器无法访问本地比赛库，请使用普通窗口或导出比赛包')
  }
}

export async function listMatches(){
  if(server)return api('library')
  const [rows]=await transaction(['library'],'readonly',index=>[index.getAll()])
  return rows.sort((a,b)=>b.saved-a.saved)
}
export async function openMatch(id){
  if(server){
    const {verifiedPlayoff,...m}=await api('match/'+id)
    return {data:recoverShots(verifiedPlayoff?restoreReviewed(m):m)}
  }
  if(id==='sample')return {data:sample}
  const [data,video]=await transaction(['matches','videos'],'readonly',(m,v)=>[m.get(id),v.get(id)])
  if(!data)throw Error('这场比赛已从浏览器移除')
  return restoreOverlays(data,video)
}
async function restoreOverlays(data,video){
  if(data.scene&&!(data.scene.trackingVersion>=3)&&await reviewedFile(video))
    data=restoreReviewed(data)
  return {data,video}
}
export async function saveMatch(m,video){
  if(server)return api('save',m)
  const {name,teams,scores}=m,id=m.id||unique(),saved=Date.now()
  if(m.media!=='sample'&&!video)throw Error('缺少录像，请导出 JSON 备份')
  await transaction(['library','matches','videos'],'readwrite',(index,records,files)=>{
    const ops=[index.put({name,teams,id,saved,score:scores.at(-1)?.slice(1)??[]},id),
      records.put({...m,id,saved},id)]
    if(video){
      // A different tab may have deleted this record since it was opened.
      const existing=files.getKey(id)
      existing.onsuccess=()=>{
        if(existing.result===undefined)files.put(video.slice(0,video.size,'video/mp4'),id)
      }
    }
    return ops
  })
  return {id,saved}
}
export async function deleteMatch(id){
  if(!server)await transaction(['library','matches','videos'],'readwrite',(...stores)=>stores.map(s=>s.delete(id)))
}

async function isExample(file){
  if(typeof __Q7_BYTES__==='undefined'||file.size!==__Q7_BYTES__||!crypto.subtle)return false
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')===__Q7_DIGEST__
}

// A reviewed recording may help label measured boxes in the preview.
// Never use its coordinates to place a point or replace a manual edit.
export async function previewReference(file){
  if(await isExample(file))return t=>positions(sample.tracks,t).map(camera)
  if(await reviewedFile(file)){
    const tracks=referenceTracks([[1,0,0],[0,1,0]])
    return t=>positions(tracks,t)
  }
}

export async function recognize(file,progress,signal,calibration){
  // A scout's own markings always take precedence over reviewed examples.
  if(calibration){
    const result=await analyze(file,progress,signal,calibration)
    signal.throwIfAborted()
    if(!server)return {data:{...result,media:unique()},video:file}
    const body=new FormData()
    body.append('video',file)
    body.append('tracked','1')
    const {media}=await api('analyze',body)
    return {data:{...result,media}}
  }
  if(server){
    const body=new FormData()
    body.append('video',file)
    const {job}=await api('analyze',body)
    while(true){
      const state=await api('job/'+job)
      if(state.result){
        const {detections,...data}=state.result
        applyTracking(data,detections,await reviewedFile(file))
        return {data:recoverShots(data)}
      }
      progress(state.progress)
      await new Promise(r=>setTimeout(r,650))
    }
  }
  // Reuse the hand-reviewed demonstration only on a byte-identical upload.
  if(await isExample(file))return {data:sample}
  const result=await analyze(file,progress,signal)
  return {data:{...result,media:unique()},video:file}
}

// A FieldScout file contains a short header, a UTF-8 JSON record and the MP4.
// Keep the movie as a Blob slice, avoiding Base64 and a multi-GB ArrayBuffer.
const magic='FSCT0001'
export function pack(m,video){
  const data=new TextEncoder().encode(JSON.stringify({...m,id:undefined,saved:undefined}))
  if(m.media!=='sample'&&!video)throw Error('缺少视频文件')
  return new Blob([magic,String(data.length).padStart(10,'0'),data,...(m.media==='sample'?[]:[video])],
    {type:'application/octet-stream'})
}

export async function shareMatch(m,video){
  if(server&&m.media!=='sample'){
    const response=await fetch('/api/video/'+m.media)
    if(!response.ok)throw Error('未能读取录像')
    video=await response.blob()
  }
  const url=URL.createObjectURL(pack(m,video))
  const link=document.createElement('a')
  link.href=url
  link.download=m.name+'.fieldscout'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}

const numbers=a=>Array.isArray(a)&&a.every(Number.isFinite)
const point=p=>numbers(p)&&p.length===2
function validate(m){
  const valid=typeof m?.name==='string'&&m.duration>0&&m.duration<=1201&&Number.isFinite(m.duration)&&
    [m.start,m.pause,m.tele].every(t=>t==null||Number.isFinite(t))&&
    Array.isArray(m.teams)&&m.teams.length===4&&m.teams.every(v=>typeof v==='string')&&
    Array.isArray(m.checks)&&m.checks.length===8&&m.checks.every(v=>v==null||typeof v==='boolean')&&
    Array.isArray(m.events)&&m.events.every(e=>Number.isFinite(e?.t)&&[0,1,2,3].includes(e.i)&&
      Object.hasOwn(types,e.k)&&Number.isSafeInteger(e.n)&&e.n>0&&(!e.origin||point(e.origin))&&
      (!e.estimatedOrigin||point(e.estimatedOrigin))&&
      (!e.impact||numbers(e.impact)&&e.impact.length===6)&&
      (e.hive==null||[0,1].includes(e.hive))&&(e.hiveEnd==null||['near','far'].includes(e.hiveEnd))&&
      (e.launch==null||Number.isFinite(e.launch)&&e.launch>=0&&e.launch<e.t)&&
      (e.trace==null||Array.isArray(e.trace)&&e.trace.every((p,j)=>numbers(p)&&p.length===3&&
        p[0]>(j?e.trace[j-1][0]:e.launch)&&p[0]<e.t)))&&
    Array.isArray(m.scores)&&m.scores.every(r=>Array.isArray(r)&&r.length===3&&Number.isFinite(r[0])&&r.every(v=>v==null||Number.isFinite(v)))&&
    Array.isArray(m.tracks)&&m.tracks.every(r=>Array.isArray(r)&&r.length===5&&Number.isFinite(r[0])&&r.slice(1).every(point))&&
    Object.values(m.notes??{}).every(n=>typeof n==='string')&&
    Object.values(m.teamEdits??{}).every(team=>Object.values(team).every(stage=>
      Object.entries(stage).every(([k,v])=>Object.hasOwn(types,k)&&Number.isSafeInteger(v)&&v>=0)))
  if(!valid)throw Error('无效的比赛记录')
  const scene=m.scene
  if(scene&&!(point(scene.size)&&scene.crop?.length===2&&scene.crop.every(r=>numbers(r)&&r.length===3)&&
    (!scene.visibility||Array.isArray(scene.visibility)&&scene.visibility.every(r=>numbers(r)&&r.length===2))&&
    (!scene.cuts||numbers(scene.cuts))&&(!scene.hiveX||point(scene.hiveX))&&
    (!scene.hiveY||point(scene.hiveY))&&(!scene.calibration||!calibrationError(scene.calibration,m.duration))&&
    scene.floor.every(([t,items])=>Number.isFinite(t)&&items.every(p=>numbers(p)&&p.length===4))&&
    scene.tips.every(row=>row.length===3&&row.every(n=>n==null||Number.isFinite(n)))))throw Error('场地数据无效')
}

export async function unpack(files){
  const bundle=files.find(f=>/\.fieldscout$/i.test(f.name))
  const json=files.find(f=>/\.json$/i.test(f.name))
  let video=files.find(f=>/\.mp4$/i.test(f.name)),record=json
  if(bundle){
    const head=await bundle.slice(0,18).text()
    const size=Number(head.slice(8))
    if(!head.startsWith(magic)||!Number.isSafeInteger(size)||size<=0||size+18>bundle.size)throw Error('比赛包不完整')
    record=bundle.slice(18,18+size)
    video=bundle.size>size+18?bundle.slice(18+size,bundle.size,'video/mp4'):null
  }
  if(!record||record.size>64*1024*1024)throw Error('请选择比赛包或有效的 JSON 文件')
  let data
  try{
    data=JSON.parse(await record.text())
    validate(data)
  }catch{throw Error('比赛数据无效，请检查文件格式和完整性')}
  if(data.media==='sample')video=null
  else if(!video)throw Error('请同时选中 JSON 文件和对应的 MP4 录像')
  delete data.id
  delete data.saved
  delete data.review
  data.media=video?unique():'sample'
  return restoreOverlays(data,video)
}
