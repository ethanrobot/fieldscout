// Sample only the floor band. A temporal background lets us separate
// dark chassis from permanent shadows, support legs and perimeter rails.
const W=180,H=54,N=W*H
const index=(x,y)=>y*W+x
const grey=(r,g,b)=>(77*r+150*g+29*b)>>8
const square=(x,y,w,h)=>[index(x,y),index(x+w,y),index(x,y+h),index(x+w,y+h)]
const windows=[]
for(let y=15;y<=49;y++){
  const py=226+4*y,d=(py-274)/152
  const w=Math.round(3.6+.033*(py-280)),h=Math.round(w*1.42)
  for(let x=w*2+1;x<W-2*w-1;x++){
    const px=122+4*x
    if(px<357-206*d+3.2*w||px>611+198*d-3.2*w)continue
    windows.push({x,y,w,h,px,py,body:square(x-w,y-h,2*w,h),
      high:square(x-w,0,2*w,y-h),
      above:square(x-w,y-h*2,2*w,h),below:square(x-w,y,2*w,4),
      left:square(x-w*2,y-h,w,h),right:square(x+w,y-h,w,h)})
  }
}
const sum=(im,r)=>im[r[0]]+im[r[3]]-im[r[1]]-im[r[2]]

export class Foreground{
  constructor(){
    this.frames=[]
    this.hist=new Uint16Array(N*16)
    this.bg=new Uint8Array(N)
    this.integral=new Float32Array(N)
    this.shadow=new Uint16Array(N)
  }
  add(f,t){
    const rgb=new Uint8Array(N*3)
    for(let y=0,k=0;y<H;y++)for(let x=0,j=((226+4*y)*960+122)*4;x<W;x++,j+=16){
      rgb[k++]=f[j];rgb[k++]=f[j+1];rgb[k++]=f[j+2]
    }
    this.store(rgb,t)
  }
  store(rgb,t){
    this.frames.push([t,rgb])
    for(let j=0,i=0;j<N;j++,i+=3)this.hist[j*16+(grey(rgb[i],rgb[i+1],rgb[i+2])>>4)]++
  }
  finish(){
    for(let j=0;j<N;j++){
      let n=0
      for(let k=0;k<16;k++){
        n+=this.hist[16*j+k]
        if(n>=this.frames.length*.76){this.bg[j]=k*16+8;break}
      }
    }
    const detections=this.frames.map(([t,rgb])=>[t,this.find(rgb)])
    this.frames.length=0
    return detections
  }
  find(rgb){
    const {bg,integral:im,shadow}=this
    for(let y=0,j=0,i=0;y<H;y++){
      let line=0,dark=0
      for(let x=0;x<W;x++,j++,i+=3){
        const r=rgb[i],g=rgb[i+1],b=rgb[i+2],l=grey(r,g,b)
        if(l<128&&bg[j]-l>26)line+=Math.min(1,(bg[j]-l)/65)
        if(l<80)dark++
        shadow[j]=dark+(y?shadow[j-W]:0)
        im[j]=line+(y?im[j-W]:0)
      }
    }
    const ranked=[]
    for(const win of windows){
      const {body,left,right,above,below,w,h}=win
      const fill=sum(im,body)/(2*w*h)
      if(fill<.27)continue
      const sides=(sum(im,left)+sum(im,right))/(2*w*h)
      const tall=sum(im,above)/(2*w*h),foot=sum(im,below)/(8*w)
      const q=fill-.26*sides-.32*tall-.25*foot
      if(q>.24)ranked.push({win,q})
    }
    const boxes=[],matched=[]
    for(const {win,q} of ranked.sort((a,b)=>b.q-a.q)){
      const {x,y,w,h,px,py}=win
      if(boxes.some(b=>Math.abs(px-b[0])<w*7.4&&Math.abs(py-b[1])<h*4.6))continue
      const look=[0,0,0,0]
      for(let v=y-h;v<y;v++)for(let u=x-w;u<x+w;u++){
        const i=index(u,v)*3,r=rgb[i],g=rgb[i+1],b=rgb[i+2]
        if(r>g+20&&r>b+12)look[0]++
        if(b>r+20&&b>g+16)look[1]++
        if(r+g+b<148)look[2]++
        if(r+g+b>540)look[3]++
      }
      boxes.push([px,py,Math.min(.98,q+.14),...look.map(n=>Math.sqrt(n/(2*w*h)))])
      matched.push(win)
      if(boxes.length===8)break
    }
    // Reject tall silhouettes crossing the front rail after non-maximum
    // suppression, so their edges cannot turn into extra detections. At
    // the back of the field, spectators are often visible above real cars.
    return boxes.filter(([,py],i)=>{
      if(py<380)return true
      const {high,above,w,h,y}=matched[i]
      return sum(shadow,high)<=.73*2*w*(y-h)||sum(shadow,above)<=.58*2*w*h
    })
  }
}
