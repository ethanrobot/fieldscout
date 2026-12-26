import {Board,bounds} from './board.js'
import {Field} from './field.js'
import {previewRoofs,fieldTransform,alignField} from './geometry.js'
import {associate} from './robots.js'

export function previewCrop(rect,width,height){
  if(!rect)return null
  const [sx,sy,x,y]=rect
  // The white checks in tele-op can split the board's colour bands.
  // Recover its height from the full-width scale and visible top edge.
  const expected=sx*width*448/(height*960)
  const scale=sy<expected*.78?expected:sy
  const top=y+31*(sy-scale)
  if(Math.abs(x)<3&&Math.abs(top)<3&&Math.abs(sx-1)<.02&&Math.abs(scale-1)<.04)
    return [1,1,0,0]
  return [sx,scale,x,top]
}

// Preview only measured candidates. A single frame cannot establish the
// identity of a robot and should never fall back to synthetic start poses.
export function frameGuides(frame,crop,field){
  const [sx,sy,ox,oy]=crop
  const pair=previewRoofs(frame)
  const guides=[]
  function add(kind,x,y,w,h,look){
    const px=x*sx+ox,py=y*sy+oy
    if(px>0&&px<960&&py>0&&py<448)guides.push({kind,x:px,y:py,w:w*Math.abs(sx),h:h*sy,look})
  }
  let transform
  if(pair){
    const [[rx,ry],[bx,by]]=pair
    const roof=Math.min(ry,by)
    transform=fieldTransform([(rx+bx)/2,roof])
    // The second roof edge can be stronger on the transparent rim.
    const entrance=roof+26-(roof>162?16:0)
    add('red',rx,entrance,58,32)
    add('blue',bx,entrance,58,32)
  }
  const [skew,dx,scale,dy]=transform??[0,0,1,0]
  const boxes=field.findChassis(alignField(frame,transform))
  const kept=[]
  for(const b of boxes){
    if(b.quality<.46)continue
    // The foreground rail can split one chassis into two detections.
    const i=kept.findIndex(p=>Math.abs(b.x-p.x)<26&&Math.abs(b.y-p.y)<53&&Math.min(b.y,p.y)>360)
    if(i<0)kept.push(b)
    else if(b.y>kept[i].y&&b.quality>kept[i].quality-.16)kept[i]=b
  }
  for(const {x,y,w,h,appearance} of kept.slice(0,4))
    add('robot',x+dx+skew*y,y*scale+dy,w*2.45,h*1.32*scale,appearance)
  return guides
}

// Detections are sorted by visual quality, not scoreboard order. Match
// them jointly so a team can never be proposed on two different chassis.
const startPositions=[[368,290],[394,410],[535,410],[607,290]]
export function numberGuides(guides,t,previous=[],reference){
  const cars=guides.filter(g=>g.kind==='robot')
  const costs=startPositions.map(([x,y],slot)=>{
    const p=previous.find(g=>g.slot===slot)
    const dt=p?t-p.time:Infinity
    const nearby=dt>=0&&dt<.55
    const target=reference?.[slot]??(nearby?[p.x+p.vx*dt,p.y+p.vy*dt]:[x,y])
    return cars.map(g=>{
      const distance=Math.hypot(g.x-target[0],g.y-target[1])
      if(reference)return distance
      const appearance=p?.look&&g.look?p.look.reduce((s,v,i)=>s+Math.abs(v-g.look[i]),0):0
      return distance+appearance*(nearby?22:48)
    })
  })
  const ids=associate(costs,[2000,2000,2000,2000])
  const numbered=cars.map((g,i)=>{
    const slot=ids.indexOf(i),p=previous.find(g=>g.slot===slot)
    const dt=p?t-p.time:Infinity
    const speed=key=>dt>.015&&dt<.45?Math.max(-300,Math.min(300,(g[key]-p[key])/dt)):0
    return {...g,slot,time:t,vx:speed('x'),vy:speed('y')}
  })
  return [...guides.filter(g=>g.kind!=='robot').map(g=>({...g,slot:g.kind==='red'?4:5})),...numbered]
}

// If the scout corrects a swapped identity, move the remaining suggestion
// to the free box. Points already confirmed always take precedence.
export function correctedGuides(guides,points){
  const cars=guides.filter(g=>g.kind==='robot')
  const ids=associate(points.slice(0,4).map(p=>cars.map(g=>p?
    Math.hypot(960*p[0]-g.x,448*p[1]-g.y)/Math.max(24,g.w*.7):Infinity)),[1,1,1,1])
  const slots=cars.map(g=>g.slot)
  ids.forEach((j,i)=>{
    if(j<0)return
    const old=slots.indexOf(i)
    if(old>=0)slots[old]=slots[j]
    slots[j]=i
  })
  return guides.map(g=>g.kind==='robot'?{...g,slot:slots[cars.indexOf(g)]}:g)
}

// Reuse the same canvas and integral images while scrubbing. None of these
// observations enter the match tracker or the scout's six confirmed points.
export function createPreview(){
  const canvas=document.createElement('canvas')
  canvas.width=960;canvas.height=448
  const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false})
  const field=new Field()
  let previous=[]
  return (v,readTeams,showGuides,reference)=>{
    ctx.resetTransform()
    ctx.drawImage(v,0,0,960,448)
    const raw=ctx.getImageData(0,0,960,448).data
    const crop=previewCrop(bounds(raw),v.videoWidth,v.videoHeight)
    let frame=raw
    const board=readTeams&&crop?new Board():null
    if(crop){
      const [sx,sy,x,y]=crop
      if(sx!==1||sy!==1||x!==0||y!==0){
        ctx.fillStyle='#888'
        ctx.fillRect(0,0,960,448)
        ctx.setTransform(1/sx,0,0,1/sy,-x/sx,-y/sy)
        ctx.drawImage(v,0,0,960,448)
        frame=ctx.getImageData(0,0,960,448).data
      }
      board?.read(frame,v.currentTime)
    }
    const guides=showGuides?numberGuides(frameGuides(frame,crop??[1,1,0,0],field),v.currentTime,previous,reference):[]
    if(showGuides)previous=guides.filter(g=>g.kind==='robot')
    return {teams:board?.summary().teams,guides}
  }
}
