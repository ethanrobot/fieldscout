// The scoreboard and the field camera are independent video layers.
// Find a matching pair of red/blue pitched roofs above the centre pivot.
export function locateHives(f){
  const w=260,mask=new Uint8Array(w*100)
  for(let y=0,k=0;y<100;y++)for(let x=0,j=((y+118)*960+350)*4;x<w;x++,j+=4,k++){
    const r=f[j],g=f[j+1],b=f[j+2]
    if(r>100&&r-g>34&&r-b>18)mask[k]=1
    if(b>90&&b-g>23&&b-r>28)mask[k]=2
  }
  const roofs=[[],[]]
  for(let i=0;i<2;i++){
    for(let y=10;y<62;y++)for(let x=32+i*65;x<163+i*65;x++){
      let score=0
      for(let dx=-28;dx<=28;dx+=2){
        const j=(y+(Math.abs(dx)>>1))*w+x+dx
        if(mask[j]===i+1)score+=2
        else if(mask[j-w]===i+1||mask[j+w]===i+1)score++
        if(mask[j-5*w]===i+1)score--
      }
      if(score>=19)roofs[i].push([x,y,score])
    }
    roofs[i].sort((a,b)=>b[2]-a[2])
  }
  let best=0,peak
  for(const [l,y,r] of roofs[0].slice(0,60))for(const [h,v,b] of roofs[1].slice(0,60)){
    if(h-l<57||h-l>86||Math.abs(y-v)>14)continue
    const score=r+b-Math.abs(y-v)*.55-Math.abs(h-l-71)*.45
    if(score>best){best=score;peak=[350+(l+h)/2,118+Math.min(y,v)]}
  }
  return best>48?peak:null
}

// During manual setup we only have one frame, so we cannot vote across
// time. Measure local colour contrast on both slopes of each roof. A
// solid patch of jersey or banner colour should have little response.
export function previewRoofs(f){
  const w=260,tone=[new Uint8Array(w*100),new Uint8Array(w*100)]
  for(let y=0,k=0;y<100;y++)for(let x=0,j=((y+118)*960+350)*4;x<w;x++,j+=4,k++){
    const r=f[j],g=f[j+1],b=f[j+2]
    tone[0][k]=Math.max(0,Math.min(52,r-(g+b)/2-8))
    tone[1][k]=Math.max(0,Math.min(52,b-(r+g)/2-8))
  }
  const candidates=tone.map((m,i)=>{
    const list=[]
    for(let y=12;y<62;y++)for(let x=32+i*65;x<163+i*65;x++){
      let a=0,b=0
      for(let dx=-28;dx<=28;dx+=2){
        const j=(y+(Math.abs(dx)>>1))*w+x+dx
        const score=Math.max(m[j],m[j+w],m[j-w])-.6*m[j-6*w]-.4*m[j+6*w]
        if(dx<0)a+=score
        else b+=score
      }
      const score=Math.min(a,b)+.3*(a+b)
      if(score>=160)list.push([350+x,118+y,score])
    }
    return list.sort((a,b)=>b[2]-a[2]).slice(0,80)
  })
  let best=0,pair
  for(const [l,y,r] of candidates[0])for(const [h,v,b] of candidates[1]){
    if(h-l<57||h-l>86||Math.abs(y-v)>15)continue
    const score=r+b-Math.abs(y-v)*14-Math.abs(h-l-71)*16
    if(score>best){best=score;pair=[[l,y],[h,v]]}
  }
  // On a transparent hive the rear rim can be stronger. Look for a
  // second edge directly above it before estimating the entry height.
  return pair?.map(([a,b],i)=>{
    const upper=candidates[i].find(([x,y])=>Math.abs(x-a)<10&&b-y>10&&b-y<24)
    return upper?upper.slice(0,2):[a,b]
  })
}

export function fieldTransform(peak){
  if(!peak)return
  let dx=Math.round(peak[0]-482),dy=Math.round(peak[1]-154)
  // The two roof lines project about 16 pixels apart. Small lateral
  // differences are caused by tipping, not by camera motion.
  if(Math.abs(dx)<13)return
  if(dy>8)dy-=16
  if(Math.abs(dy)<8)dy=0
  if(!dx&&!dy||Math.abs(dx)>64||Math.abs(dy)>30)return
  // Keep the near rail fixed vertically. The skew accounts for increasing
  // horizontal parallax from the far to the near edge.
  const skew=dx/560,scale=1-dy/272
  return [skew,dx-180*skew,scale,426*(1-scale)]
}

export function alignField(frame,transform){
  if(!transform)return frame
  const [skew,x,scale,y]=transform
  const out=new Uint32Array(960*448),src=new Uint32Array(frame.buffer,frame.byteOffset,960*448)
  for(let j=109;j<435;j++){
    const row=Math.max(0,Math.min(447,Math.round(scale*j+y)))
    const a=row*960+Math.round(x+skew*j)+100
    out.set(src.subarray(a,a+750),j*960+100)
  }
  return new Uint8ClampedArray(out.buffer)
}

export function cameraCrop([sx,sy,x,y],width,height,transform=[0,0,1,0]){
  const [skew,offset,scale,dy]=transform
  return [[sx*width/960,skew*sx*width/960,(x+sx*offset)*width/960],
          [0,sy*scale*height/448,(y+sy*dy)*height/448]]
}
