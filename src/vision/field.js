import {components} from './board.js'
import {camera,clamp,floor} from '../scene.js'

const flowers=[[279,285],[446,250],[635,266],[574,329]]
const at=(x,y)=>y*960+x
const size=(y,c)=>(5.35+(y-280)*.058)*(c?1.21:1)
const round=n=>Math.round(n*100)/100
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

// OpenCV hue scale (0..180). Leave unsaturated pixels out of the three masks.
function hue(r,g,b,v,d){
  const h=30*(v===r?(g-b)/d:v===g?2+(b-r)/d:4+(r-g)/d)
  return Math.round(h<0?h+180:h)%180
}
function changed(p,q,j,limit){
  return Math.abs(p[j]-q[j])>limit||Math.abs(p[j+1]-q[j+1])>limit||Math.abs(p[j+2]-q[j+2])>limit
}

export class Shots{
  constructor(hiveY=[180,180],hiveX=[448,516]){
    this.mask=new Uint8Array(413*236)
    this.centers=hiveX
    this.middle=(hiveX[0]+hiveX[1])/2
    this.left=Math.max(255,Math.floor(hiveX[0]-38))
    this.width=Math.min(668,Math.ceil(hiveX[1]+38))-this.left
    this.offset=hiveY.map(y=>y-180)
    this.top=Math.max(109,149+Math.floor(Math.min(...this.offset)))
    this.bottom=Math.min(300,203+Math.ceil(Math.max(...this.offset)))
    this.rim=new Uint8Array(this.width*(this.bottom-this.top))
    this.observations=[]
    this.expanded=new Uint8Array(this.mask.length)
    this.recent=[]
    this.events=[]
    this.cool=new Map()
  }
  // Far-side shots can be almost white behind the clear hive wall. Keep
  // weak components separate: a single bright patch is never a shot.
  rimPoints(f){
    const points=[]
    for(let y=this.top,k=0;y<this.bottom;y++)for(let x=this.left,j=at(x,y)*4;x<this.left+this.width;x++,k++,j+=4){
      const r=f[j],g=f[j+1],b=f[j+2]
      if(r-b>=12&&g-b>=6&&r-g<56&&r>148&&g>121)this.rim[k]=1
    }
    components(this.rim,this.width,(x,y,w,h,n)=>{
      if(w>=4&&w<=16&&h>=3&&h<=16&&n>=14&&n<=160&&w/h>.35&&w/h<3&&n>w*h*.28)
        points.push([this.left+x+w/2,this.top+y+h/2,n])
    })
    return points
  }
  closeGaps(){
    // 3x3 closing, independently by colour. Compression often splits a
    // single moving ball into two disconnected groups of bright pixels.
    const {mask,expanded}=this,w=413
    expanded.fill(0)
    for(let p=w+1;p<mask.length-w-1;p++){
      if(!mask[p]||p%w===0||p%w===w-1)continue
      const bit=1<<(mask[p]-1)
      for(let j=p-w;j<=p+w;j+=w){
        expanded[j-1]|=bit;expanded[j]|=bit;expanded[j+1]|=bit
      }
    }
    for(let p=w+1;p<mask.length-w-1;p++){
      if(mask[p]||!expanded[p])continue
      let bits=expanded[p]
      for(let j=p-w;bits&&j<=p+w;j+=w)bits&=expanded[j-1]&expanded[j]&expanded[j+1]
      if(bits)mask[p]=bits&1?1:bits&2?2:3
    }
  }
  step(f,t,tracker){
    if(!this.prev){this.prev=f;return}
    const {mask,prev,older}=this
    for(let y=109,k=0;y<345;y++){
      for(let x=255,j=at(255,y)*4;x<668;x++,j+=4,k++){
        if(!changed(f,prev,j,33))continue
        const r=f[j],g=f[j+1],b=f[j+2],v=Math.max(r,g,b),d=v-Math.min(r,g,b)
        if(v<110||d<.18*v)continue
        const h=hue(r,g,b,v,d),s=255*d/v
        if(h>=14&&h<=41&&s>=48&&v>=155)mask[k]=1
        else if(!older||changed(f,older,j,24)){
          if(h>=160&&s>=83&&v>=130||h<=7&&s>=95&&v>=148)mask[k]=2
          else if(h>=91&&h<=127&&s>=91)mask[k]=3
        }
      }
    }
    this.older=prev
    this.prev=f
    this.closeGaps()
    const visible=[],small=[]
    components(mask,413,(l,top,w,h,n,color)=>{
      if(w<3||w>22||h<3||h>26||n<9||n>240||w/h<=.25||w/h>=3)return
      const x=255+l+w/2,y=109+top+h/2,c=color-1
      const side=+(x>=this.middle)
      const offset=this.offset[side]
      if(n<19||w<4||h<4){
        // Distant balls can be only 3-4 pixels wide. Let them extend a
        // measured ascent, never create a score from tiny specks alone.
        if(Math.abs(x-this.centers[side])<85&&y>191+offset&&y<282&&n>=w*h*.4)small.push([x,y,c])
        return
      }
      visible.push([x,y,c,t])
      const near=flowers.findIndex(([fx,fy])=>Math.abs(x-fx)<10&&Math.abs(y-fy)<9)
      if(near<0&&(Math.abs(x-this.centers[side])>=57||y<166+offset||y>=205+offset))return
      const key=near<0?side:near+2
      if(near>=0&&t-(this.cool.get(key)??-1)<.8)return
      let best=Infinity,link
      for(const p of this.recent){
        const [u,v,b,time]=p,dy=y-v,dt=t-time
        if(c!==b||dt<=.02||dt>=.21||dy<=4||dy>=49||dy/dt<=48||Math.abs(x-u)>=34)continue
        // Reject flashes on a hive border. Require an earlier observation
        // above the rim with matching colour and horizontal velocity.
        if(near<0&&c&&!this.recent.some(([a,b,k,ts])=>k===c&&b<153+offset&&v-b>2&&v-b<49&&
          time-ts>.02&&time-ts<.16&&t-ts<=.24&&Math.abs(a-x)<48&&Math.abs(a-u+(x-u)*(time-ts)/dt)<=6+45*(time-ts)))continue
        const cost=Math.abs(x-u)+dy*.25
        if(cost<best){best=cost;link=p}
      }
      if(!link)return
      const [u,v,,time]=link,dt=t-time,vx=(x-u)/dt
      let i,k
      if(near<0){
        const landing=x+vx*Math.min(.1,(198+offset-y)*dt/(y-v))
        k=Math.abs(landing-this.centers[side])<30?(c?'nectar':'pollen'):'miss'
        // Suppress repeated observations of the same descent, but keep
        // two balls arriving simultaneously on different paths.
        if(this.events.some(e=>e.hive===side&&t-e.t<.145&&e.impact[5]===c&&
          (time<=e.t&&Math.abs(u-e.impact[0])<18||Math.abs(x-e.impact[0])<22)))return
        i=tracker.shooter(t,x-vx*.38,c?c-1:side)
      }else{
        const [fx,fy]=flowers[near],target=floor([fx,fy+49])
        const distances=tracker.pos.map(p=>dist(p,target))
        if(Math.min(...distances)>17.5||Math.abs(x-u)>10)return
        i=distances.indexOf(Math.min(...distances))
        k=c?'flowerN':'flowerP'
      }
      this.cool.set(key,t)
      this.events.push({t,i,k,n:1,source:'vision',...(near<0?{hive:side}:{}),impact:[x,y,u,v,Math.round(dt*1000)/1000,c]})
    })
    this.observations.push([t,visible.filter(p=>p[1]<304).map(p=>p.slice(0,3)),this.rimPoints(f),small])
    this.recent=this.recent.filter(p=>t-p[3]<.24).concat(visible)
  }
}

// Integral images for perspective-scaled chassis detection and colour plates.
const grid=[]
for(let y=289;y<422;y+=3)for(let x=170;x<732;x+=3){
  if(x<=369-(y-282)*1.33||x>=596+(y-282)*1.19)continue
  const w=Math.round(14+.13*(y-280))
  grid.push([x,y,w,Math.round(w*1.28)])
}
const count=(im,x,y,r,b)=>im[at(r,b)]+im[at(x,y)]-im[at(r,y)]-im[at(x,b)]
// Use the same descriptor for the marked frame and detector candidates.
export function appearance(frame,[x,y],w=Math.round(clamp(14+.13*(y-280),12,35)),h=Math.round(w*1.28)){
  const look=[0,0,0,0]
  let pixels=0
  for(let a=Math.max(0,Math.round(y-h));a<Math.min(y,448);a+=2)
    for(let b=Math.max(0,Math.round(x-w));b<Math.min(x+w,960);b+=2){
      const j=at(b,a)*4,r=frame[j],g=frame[j+1],v=frame[j+2]
      if(r>g+20&&r>v+12)look[0]++
      if(v>r+20&&v>g+16)look[1]++
      if(r+g+v<148)look[2]++
      if(r+g+v>540)look[3]++
      pixels++
    }
  return pixels?look.map(n=>round(Math.sqrt(n/pixels))):null
}
function chassis(dark,blue,frame){
  const ranked=[]
  for(const [x,y,w,h] of grid){
    const a=x-w,b=x+w,top=y-h
    const body=count(dark,a,top,b,y),below=count(dark,a,y,b,y+9)
    const edges=count(dark,a-w,top,a,y)+count(dark,b,top,b+w,y)
    const quality=(body-.28*edges)/(2*w*h)-.18*below/(18*w)
    if(quality>.35)ranked.push({x,y,w,h,quality})
  }
  const seen=[]
  for(const box of ranked.sort((a,b)=>b.quality-a.quality)){
    const {x,y,w,h}=box
    if(seen.some(p=>Math.abs(x-p.x)<p.w*1.92&&Math.abs(y-p.y)<p.h*1.18))continue
    box.point=floor([x,y])
    box.blue=Math.min(1,count(blue,x-w,y-h,x+w,y)/35)
    // Colour and lightness are appearance cues, not alliance labels.
    // LEDs and bumpers can be the opposite of the scoreboard colour.
    box.appearance=appearance(frame,[x,y],w,h)
    seen.push(box)
    if(seen.length===9)break
  }
  return seen
}

function inPlay(x,y,c){
  if(y<278||y>424)return false
  const d=(y+size(y,c)*.37-274)/152
  if(x<359-206*d||x>609+198*d)return (c===1&&x>=286&&x<=306||c===2&&x>=658&&x<=678)&&y>=310&&y<=326
  if(Math.abs(x-279)<9&&y<346||Math.abs(x-574)<11&&y<411||
     Math.abs(x-446)<6&&y<285||Math.abs(x-636)<7&&y<310)return false
  return !(c===2&&y>344&&y<382&&Math.abs(x-(657+.77*(y-348)))<6)
}

// Split touching pieces by finding the centres furthest from the background.
function cores(q,n,x,y,w,h,d){
  if(Math.max(w,h)<1.46*d)return [[x+(w-1)/2,y+(h-1)/2]]
  const stride=w+2,depth=new Uint8Array(stride*(h+2))
  for(let i=0;i<n;i++)depth[1+q[i]%674-x+((q[i]/674|0)-y+1)*stride]=255
  for(let i=stride;i<depth.length-stride;i++)if(depth[i])depth[i]=1+Math.min(depth[i-1],depth[i-stride])
  for(let i=depth.length-stride-1;i>=stride;i--)if(depth[i])depth[i]=Math.min(depth[i],1+Math.min(depth[i+1],depth[i+stride]))
  const found=[]
  let threshold=Math.max(1.5,.19*d)
  while(found.length<9){
    let peak=0
    for(let i=1;i<depth.length;i++)if(depth[i]>depth[peak])peak=i
    if(depth[peak]<threshold)break
    threshold=Math.max(threshold,depth[peak]*.57)
    const a=peak%stride,b=peak/stride|0
    found.push([x+a-1,y+b-1])
    for(let i=0;i<depth.length;i++)if((i%stride-a)**2+((i/stride|0)-b)**2<(.8*d)**2)depth[i]=0
  }
  return found
}

export class Field{
  constructor(){
    this.dark=new Int32Array(960*448)
    this.blue=new Int32Array(960*448)
    this.mat=new Uint8Array(674*159)
    this.warm=new Uint8Array(this.mat.length)
    this.pos=[[8,18],[38,85],[54,85],[91,18]]
    this.vel=this.pos.map(()=>[0,0])
    this.tracks=[]
    this.detections=[]
    this.floor=[]
    this.moving=[]
    this.id=0
    this.last=-1
  }
  findChassis(f,includePieces=false){
    const {dark,blue,mat,warm}=this
    for(let y=236;y<431;y++){
      let row=0,plate=0
      for(let x=100,p=at(100,y);x<850;x++,p++){
        const r=f[p*4],g=f[p*4+1],b=f[p*4+2],gray=(77*r+150*g+29*b)>>8
        if(gray<99&&(y<375||y>=384)&&!(x>=269&&x<289&&y>=280&&y<350||
          x>=564&&x<584&&y>=320&&y<406||x>=436&&x<456&&y<290||x>=625&&x<645&&y<313))row++
        if(b-r>49&&b>105&&g>70)plate++
        dark[p+961]=dark[p+1]+row
        blue[p+961]=blue[p+1]+plate
        if(!includePieces||x<144||x>=818||y<272)continue
        const j=(y-272)*674+x-144
        if(gray>=203)warm[j]=1
        const v=Math.max(r,g,b),d=v-Math.min(r,g,b)
        if(v<69||d<v*.12)continue
        const h=hue(r,g,b,v,d),s=255*d/v
        if(h>=13&&h<=39&&s>=32&&v>=98&&g-b>=12)mat[j]=1
        else if(h>=161&&s>=65&&v>=91||h<=7&&s>=88&&v>=111)mat[j]=2
        else if(h>=98&&h<=130&&s>=67&&b-g>=24)mat[j]=3
      }
    }
    return chassis(dark,blue,f)
  }
  step(f,t){
    if(t-this.last<.075)return
    const {dark,mat,warm}=this
    const boxes=this.findChassis(f,true)
    this.detections.push([t,boxes.map(b=>[b.x,b.y,round(b.quality),...b.appearance])])
    this.move(boxes,t)
    const pieces=[]
    const onMat=(x,y,d)=>{
      const r=d<8.5?8:d<12?13:19
      return y<=286||y>396||count(dark,x-r,y-r,x+r,y+r)<.53*4*r*r
    }
    components(mat,674,(l,top,w,h,n,k,q)=>{
      const c=k-1,d=size(272+top+h*.5,c)
      if(Math.min(w,h)<.29*d||w>5.7*d||h>3.3*d||Math.max(w,h)<.49*d||
        n<.24*w*h||w*h<(c&&d<8?.12:.21)*d*d)return
      if(c?h>2.7*d||w>2.8*d||h<.35*d&&w>1.25*d:h>1.85*d&&w>1.36*d)return
      for(const [u,v] of cores(q,n,l,top,w,h,d)){
        const x=144+Math.round(u),y=272+Math.round(v)
        if(!inPlay(x,y,c)||!onMat(x,y,d)&&!(y>=310&&y<=326&&(x<=300||x>=664)))continue
        let sat=0,light=0,num=0
        for(let i=0;i<n;i++){
          const a=144+q[i]%674,b=272+(q[i]/674|0)
          if(Math.abs(x-a)>.54*d||Math.abs(y-b)>.54*d)continue
          const j=at(a,b)*4,hi=Math.max(f[j],f[j+1],f[j+2]),lo=Math.min(f[j],f[j+1],f[j+2])
          sat=Math.max(sat,255*(hi-lo)/hi);light=Math.max(light,hi);num++
        }
        if(num<(c&&d<8?.095:.19)*d*d)continue
        if(!c&&(sat<51||light<(y<300?172:y<376?199:y<=390?118:185)))continue
        if(c&&(sat<(d<8?76:93)||light<(c===1?133:104)))continue
        if(c===2&&x>660&&y>=310&&y<=326&&pieces.some(([a,b,k])=>a>660&&b>=310&&b<=326&&k===2))continue
        pieces.push([x,y,c])
      }
    })
    components(warm,674,(l,top,w,h,n,c,q)=>{
      const d=size(top+272,0)
      if(w<.38*d||w>1.35*d||h<.21*d||h>d||w<h*.85||n<Math.max(4,.095*d*d))return
      const x=144+Math.round(l+(w-1)/2),y=272+Math.round(top+(h-1)/2+.18*d)
      if(!inPlay(x,y,0)||!onMat(x,y,d)||pieces.some(([a,b])=>(a-x)**2+(b-y)**2<(.72*d)**2))return
      let r=0,g=0,b=0,light=0
      for(let i=0;i<n;i++){
        const j=4*at(144+q[i]%674,272+(q[i]/674|0))
        r+=f[j];g+=f[j+1];b+=f[j+2]
        light=Math.max(light,f[j],f[j+1])
      }
      if(light<219||g-b<n*(y<318?-6:4)||r-b<n*(y<318?0:4))return
      let shade=0
      for(let a=x-1;a<=x+1;a++)shade+=f[4*at(a,273+top+h)+1]
      if(g/n>shade/3+34)pieces.push([x,y,0])
    })
    this.link(pieces,t)
    this.last=t
  }
  move(boxes,t){
    const dt=clamp(t-this.last,.04,.3),pairs=[]
    this.pos.forEach((point,i)=>{
      const prediction=point.map((v,j)=>v+this.vel[i][j]*dt)
      boxes.forEach(b=>pairs.push({i,b,cost:dist(prediction,b.point)+Math.max(0,.75-b.quality)*24+b.blue*(i<2?14:-7)}))
    })
    const used=new Set(),targets=[]
    for(const {i,b,cost} of pairs.sort((a,b)=>a.cost-b.cost)){
      if(cost>44||targets[i]||used.has(b))continue
      targets[i]=b.point;used.add(b)
    }
    this.pos=this.pos.map((p,i)=>p.map((v,j)=>{
      const delta=clamp((targets[i]?.[j]??v)-v,-13,13)
      this.vel[i][j]=clamp(.48*this.vel[i][j]+.52*delta/dt,-80,80)
      return round(clamp(v+.78*delta,4,96))
    }))
    this.tracks.push([t,...this.pos])
  }
  shooter(t,x,side){
    const recent=this.tracks.slice(-10)
    const row=recent.reduce((p,q)=>Math.abs(q[0]-t+.38)<Math.abs(p[0]-t+.38)?q:p)
    const i=side*2
    return i+Number(Math.abs(camera(row[i+1])[0]-x)>Math.abs(camera(row[i+2])[0]-x))
  }
  link(found,t){
    this.moving=this.moving.filter(p=>t-p.t<.265)
    const edges=[]
    for(const [i,[x,y,c]] of found.entries())for(const p of this.moving){
      if(p.c!==c)continue
      const d=(x-p.x)**2+(y-p.y)**2
      if(d<(4+Math.min(13,100*(t-p.t)))**2)edges.push({i,p,cost:d+80*(t-p.t)})
    }
    const assigned=[],used=new Set()
    for(const {i,p} of edges.sort((a,b)=>a.cost-b.cost))if(!assigned[i]&&!used.has(p)){
      assigned[i]=p;used.add(p)
    }
    this.floor.push([t,found.map(([x,y,c],i)=>{
      const p=assigned[i]??{id:this.id++}
      if(!assigned[i])this.moving.push(p)
      Object.assign(p,{x,y,c,t})
      return [p.id,x,y,c]
    })])
  }
  finish(smooth=true){
    const lengths=new Uint32Array(this.id),seen=[]
    for(const [,points] of this.floor)for(const [id] of points)lengths[id]++
    for(const [i,row] of this.floor.entries()){
      const t=row[0]
      row[1]=row[1].filter(([id])=>lengths[id]>=2)
      for(const [id,x,y,c] of row[1]){
        const p=seen[id]
        if(p&&i-p.i>1&&i-p.i<=3&&t-p.t<.265&&Math.hypot(p.x-x,p.y-y)<.8*size(y,c)){
          for(let j=p.i+1;j<i;j++){
            const [stamp,list]=this.floor[j],u=(stamp-p.t)/(t-p.t)
            const a=Math.round(p.x+u*(x-p.x)),b=Math.round(p.y+u*(y-p.y))
            if(!list.some(([,v,w])=>Math.hypot(a-v,b-w)<.55*size(b,c)))list.push([id,a,b,c])
          }
        }
        seen[id]={x,y,t,i}
      }
    }
    if(!smooth)return
    return this.tracks.map(([t,...points],j)=>[t,...points.map((p,i)=>p.map((v,k)=>
      round(((this.tracks[j-1]?.[i+1][k]??v)+2*v+(this.tracks[j+1]?.[i+1][k]??v))/4)))])
  }
}
