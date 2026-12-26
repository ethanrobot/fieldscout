// The same calibrated scoreboard coordinates and glyphs as broadcast.py.
// Input pixels are RGBA on a 960 × 448 canvas.
import templates from './templates.json' with {type:'json'}

const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const digits=templates.digits.map(decode), teams=templates.teams.map(a=>a.map(decode))
const phases=templates.phases.map(decode),sep=decode(templates.sep)
const mean=a=>a.reduce((s,b)=>s+b,0)/a.length
const avgSep=mean(sep)
const sdev=Math.sqrt(sep.reduce((s,p)=>s+(p-avgSep)**2,0))
const best=a=>a.indexOf(Math.min(...a))
const boxes=[[294,46],[294,79],[614,46],[614,79]]
const round=t=>Math.round(t*1000)/1000

export function bounds(frame){
  const rows=[],hits=new Uint16Array(960)
  for(let y=0;y<190;y++){
    let red=0,blue=0
    for(let x=0,j=y*3840;x<960;x++,j+=4){
      if(x<440&&frame[j]>90&&frame[j+1]<80&&frame[j+2]<90)red++
      if(x>=520&&frame[j+2]>90&&frame[j]<70&&frame[j+1]>46)blue++
    }
    if(red<=155||blue<=155)continue
    if(rows.length&&y-rows.at(-1)>4)break
    rows.push(y)
    for(let x=0,j=y*3840;x<960;x++,j+=4){
      if(x<400&&frame[j]>90&&frame[j+1]<80&&frame[j+2]<90||
          x>=560&&frame[j+2]>90&&frame[j]<70&&frame[j+1]>46)hits[x]++
    }
  }
  if(rows.length<22)return null
  let left=hits.findIndex(v=>v>rows.length*.45),right=hits.findLastIndex(v=>v>rows.length*.45)+1
  if(right-left<490)return null
  if(left<=4&&right>=956){left=0;right=960}
  const sx=(right-left)/788,sy=(rows.at(-1)-rows[0]+1)/75
  if(sy<.45||sy>1.3)return null
  return [sx,sy,left-86*sx,rows[0]-31*sy]
}

// Eight-connected components. Callers may reuse the masks after traversal.
let queue=new Int32Array(0)
export function components(mask,w,visit){
  const n=mask.length
  if(queue.length<n)queue=new Int32Array(n)
  for(let p=0;p<n;p++){
    const c=mask[p]
    if(!c)continue
    let lo=w,hi=-1,top=(p/w)|0,bottom=top,end=1
    queue[0]=p
    mask[p]=0
    for(let i=0;i<end;i++){
      const q=queue[i],x=q%w,y=(q/w)|0
      lo=Math.min(lo,x);hi=Math.max(hi,x);bottom=Math.max(bottom,y)
      for(let row=q-w;row<=q+w;row+=w){
        if(row<0||row>=n)continue
        const limit=row+(x<w-1?1:0)
        for(let k=row-(x>0?1:0);k<=limit;k++)if(mask[k]===c){
          mask[k]=0;queue[end++]=k
        }
      }
    }
    visit(lo,top,hi-lo+1,bottom-top+1,end,c,queue)
  }
}

function grayTile(frame,x,y,w,h){
  const a=new Uint8Array(w*h)
  for(let i=0,k=0;i<h;i++){
    for(let j=0,p=((y+i)*960+x)*4;j<w;j++,p+=4)
      a[k++]=(77*frame[p]+150*frame[p+1]+29*frame[p+2]+128)>>8
  }
  return a
}

function glyph(mask,stride,x,y,w,h){
  const tile=new Uint8Array(504)
  for(let i=0;i<28;i++){
    const v=Math.min(h-1,Math.max(0,(i+.5)*h/28-.5)),iy=v|0,dy=v-iy
    const a=(iy+y)*stride+x,b=a+(iy<h-1?stride:0)
    for(let j=0;j<18;j++){
      const u=Math.min(w-1,Math.max(0,(j+.5)*w/18-.5)),l=u|0,r=Math.min(w-1,l+1),dx=u-l
      tile[i*18+j]=Math.round(255*((1-dy)*((1-dx)*mask[a+l]+dx*mask[a+r])+dy*((1-dx)*mask[b+l]+dx*mask[b+r])))
    }
  }
  return tile
}

function diff(a,b){
  let error=0
  for(let i=0;i<a.length;i++)error+=Math.abs(a[i]-b[i])
  return error/a.length
}
function number(gray,width,minHeight,light=false,team=false){
  const mask=gray.map(p=>light?+(p>149):+(p<128))
  const chars=[]
  components(mask.slice(),width,(x,y,w,h)=>{
    if(h>=minHeight&&w<=h&&w>=h*.23)chars.push([x,glyph(mask,width,x,y,w,h)])
  })
  if(!chars.length||chars.length>6)return null
  let n=0
  for(const [,g] of chars.sort((a,b)=>a[0]-b[0])){
    const err=team?teams.map(group=>Math.min(...group.map(d=>diff(d,g)))):digits.map(d=>diff(d,g))
    if(team&&best(err)===8&&err[3]-err[8]<.085*255){
      let left=0
      for(let y=9;y<20;y++)for(let x=0;x<4;x++)left+=g[18*y+x]
      if(left<.18*44*255)err[8]=255
    }
    const k=best(err)
    if(err[k]>.29*255)return null
    n=10*n+k
  }
  return n
}

function qualification(f){
  let max=.68,at=0
  for(let x=626;x<=680;x++){
    const area=grayTile(f,x,7,19,17),avg=mean(area)
    let sum=0,norm=0
    for(let i=0;i<area.length;i++){
      const d=area[i]-avg
      sum+=d*(sep[i]-avgSep)
      norm+=d*d
    }
    const score=sum/(Math.sqrt(norm)*sdev)
    if(score>max){max=score;at=x}
  }
  if(!at)return null
  const n=number(grayTile(f,at-26,7,26,17),26,10,true)
  return n>0&&n<=999?n:null
}

const vote=(m,k)=>{if(k!=null)m.set(k,(m.get(k)||0)+1)}
const winner=m=>[...m].sort((a,b)=>b[1]-a[1])[0]?.[0]??null

// Locate the white number panel next to the hive icon. Both panels
// move when the autonomous checkmarks appear. Playoffs omit the "/4".
function hiveNumber(f,side){
  const start=side?728:117,w=125
  const gray=grayTile(f,start,63,w,20)
  let run=0
  for(let i=0;i<=w;i++){
    let sum=0
    for(const y of [0,1,2,17,18,19])sum+=gray[y*w+i]||0
    if(i<w&&sum>157*6){run++;continue}
    if(run>=22&&run<=36){
      const tile=grayTile(f,start+i-run+1,63,run-2,20)
      if(mean(tile)>152){
        const n=number(tile,run-2,10)
        if(n!=null&&n<=40)return n
      }
    }
    run=0
  }
  return null
}

export class Board {
  constructor(){
    this.votes=Array.from({length:13},()=>new Map())
    this.valid=0
    this.times=[]
    this.scores=[]
    this.pending=[]
    this.tips=[]
    this.candidates=[]
  }
  read(f,t){
    const tile=(...args)=>grayTile(f,...args)
    if(mean(tile(439,33,82,69))<165||mean(tile(273,41,73,59))<149)return false
    if(this.valid++%10===0){
      boxes.forEach(([x,y],i)=>{
        const n=number(tile(x,y,51,20),51,8,false,true)
        if(n>=100&&n<=99999)vote(this.votes[i],String(n))
      })
      vote(this.votes[4],qualification(f))
    }
    const icon=tile(468,32,25,22)
    const stage=best(phases.map(p=>diff(p,icon)))
    if(stage)this.times[stage]??=t
    if(stage===3&&this.valid%3===1){
      for(const [i,x] of [124,143,839,857].entries())for(const [j,y] of [63,84].entries()){
        const area=tile(x-9,y-8,18,16)
        if(mean(area)>146)vote(this.votes[5+j*4+i],area.reduce((s,v)=>s+(v<100),0)>13)
      }
    }
    for(const [i,x] of [393,568].entries()){
      const n=number(tile(x-42,65,84,37),84,19,true)
      if(n==null||n>999){this.pending[i]=null;continue}
      const last=this.pending[i]
      if(last?.n!==n){this.pending[i]={n,t};continue}
      const prev=this.scores.at(-1)
      if(prev?.[i+1]===n)continue
      const row=[Math.max(prev?.[0]??0,last.t),prev?.[1]??null,prev?.[2]??null]
      row[i+1]=n
      if(prev?.[0]===row[0])this.scores.pop()
      this.scores.push(row)
    }
    return true
  }
  readTips(f,t){
    const counts=this.tips.at(-1)?.slice(1)??[null,null]
    let changed=false
    for(let i=0;i<2;i++){
      const n=hiveNumber(f,i)
      if(n==null||n<=(counts[i]??-1)){this.candidates[i]=null;continue}
      const p=this.candidates[i]
      if(p?.n!==n||t-p.last>.35)this.candidates[i]={n,t,last:t}
      else if(t-p.t>=(counts[i]==null||n===counts[i]+1?.18:.65)){
        counts[i]=n;changed=true;this.candidates[i]=null
      }else p.last=t
    }
    if(changed)this.tips.push([Math.max(0,round(t-.18)),...counts])
  }
  summary(){
    const votes=this.votes.map(winner)
    const [start,pause,tele]=this.times.slice(1)
    return {name:votes[4]?'资格赛 Q'+votes[4]:'',teams:votes.slice(0,4).map(s=>s??''),
      scores:this.scores,start:start??null,pause:pause??null,tele:tele??null,
      checks:votes.slice(5),supported:this.valid>=3&&this.scores.length>0}
  }
}
