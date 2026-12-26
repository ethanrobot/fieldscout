// Store points as fractions of the uncropped source frame. The analysis
// canvas and video overlays use inverse transforms of the same mapping.
export function calibrationError(c,duration){
  if(!Number.isFinite(c?.time)||c.time<0||c.time>duration)return '请先选择一个有效的标记画面'
  if(!Array.isArray(c.teams)||c.teams.length!==4||
    c.teams.some(s=>typeof s!=='string'||!/^\d{1,6}$/.test(s)||Number(s)===0))return '请填写四个有效队号'
  if(new Set(c.teams.map(Number)).size!==4)return '队号有重复，请核对四辆车的队号'
  if(!Array.isArray(c.robots)||c.robots.length!==4||!Array.isArray(c.hives)||c.hives.length!==2)
    return '请标记四辆车和两个蜂巢'
  const points=[...c.robots,...c.hives]
  if(points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)))
    return '请在视频内标记六个位置'
  const [[x,y],[u,v]]=c.hives
  if(Math.abs(u-x)<.018||Math.abs(u-x)>.27||Math.abs(v-y)>.15||Math.max(y,v)>.84)
    return '请分别点击红、蓝蜂巢上层入口的中心'
  for(const [i,[a,b]] of c.robots.entries()){
    if(b<=Math.max(y,v))return '车底应在蜂巢入口下方，请核对标记或换用正面固定机位'
    if(c.robots.slice(0,i).some(([p,q])=>Math.hypot(a-p,b-q)<.012))return '有两辆车的标记重叠，请分别标出车底中心'
  }
  return ''
}

export function manualGeometry(c,width,height,viewport){
  const [[rx,ry],[bx,by]]=c.hives
  // A few pixels of tapping error at the hives must not shift the sidelines
  // by an entire robot width. Prefer the full broadcast frame for scale.
  const [sw,sh,left,top]=viewport??[1,1,0,0]
  const direction=Math.sign(bx-rx)
  const spacing=Math.abs(bx-rx)*960/68
  const zoom=viewport?sw:spacing<.75||spacing>1.35?spacing:1
  const sx=direction*zoom*width/960
  const cx=(rx+bx)*480,cy=(ry+by)*224
  const normal=left+sw*(direction>0?482:478)
  const mid=Math.abs(cx-normal)<12*sw?normal:cx
  const dx=mid*width/960-sx*482
  const rail=viewport?top+426*sh:Math.max(426,...c.robots.map(p=>p[1]*448+5))
  const pivot=Math.abs(cy-top-180*sh)<8*sh?top+180*sh:cy
  const sy=(rail-pivot)*height/(448*246),dy=pivot*height/448-sy*180
  const map=([x,y])=>[(x*width-dx)/sx,(y*height-dy)/sy]
  return {crop:[[sx,0,dx],[0,sy,dy]],robots:c.robots.map(map),time:c.time,
    hiveX:c.hives.map(p=>map(p)[0]),hiveY:c.hives.map(p=>map(p)[1])}
}

// Keep auto period checks attached to the right team when a scout enters
// alliance partners in a different order from the scoreboard.
export function bindTeams(summary,teams){
  const checks=teams.map((id,i)=>{
    const side=i&2
    const j=summary.teams.slice(side,side+2).indexOf(id)
    return j<0?-1:side+j
  })
  return {...summary,teams,checks:[0,4].flatMap(k=>checks.map(j=>j<0?null:summary.checks[k+j]))}
}
