import React,{useMemo,useState,useRef} from 'react'
import {Check,NotebookPen,Pencil,RotateCcw,Save,Users,Plus,Play} from 'lucide-react'
import {clock,label,flag,color,stats,phases,issues,totals,teamPatch,hasEdits} from './data'

const fields={pollen:'射入花粉',nectar:'射入花蜜',miss:'投射未中',pending:'投射待定',flowerP:'花朵花粉',flowerN:'花朵花蜜'}
const checksText=['远离边墙','自动停泊']
const stages=[1,2]

export function TeamEditor({m,i,commit,close}){
  const raw=useMemo(()=>({1:stats(m,i,1,true),2:stats(m,i,2,true)}),[m,i])
  const [counts,setCounts]=useState(()=>({1:stats(m,i,1),2:stats(m,i,2)}))
  const [team,setTeam]=useState(m.teams[i])
  const [checks,setChecks]=useState([m.checks[i],m.checks[i+4]])
  const [error,fail]=useState('')
  function change(s,k,v){
    setCounts(prev=>({...prev,[s]:{...prev[s],[k]:v}}))
  }
  function apply(e){
    e.preventDefault()
    if(team&&m.teams.some((v,j)=>j!==i&&v===team))return fail('队号已存在，请检查')
    commit(teamPatch(m,i,{team,counts,checks}))
  }
  return <form className="summary-form" onSubmit={apply}>
    <div className="summary-fields">
      <label>{i<2?'红方':'蓝方'}队号<input aria-label="队号" inputMode="numeric" pattern="[0-9]{1,6}" value={team} onChange={e=>{setTeam(e.target.value);fail('')}}/></label>
      {checksText.map((name,j)=><label key={j}>{name}
        <select value={flag(checks[j])} onChange={e=>setChecks(checks.map((c,k)=>k!==j?c:e.target.value==='待核'?null:e.target.value==='是'))}>
          {['是','否','待核'].map(v=><option key={v}>{v}</option>)}
        </select>
      </label>)}
    </div>
    {stages.map(s=>{
      const summary=totals(counts[s])
      const valid=Object.keys(fields).every(k=>Number.isSafeInteger(counts[s][k])&&counts[s][k]>=0)
      return <fieldset key={s} className={s===1?'phase-auto':'phase-tele'}>
        <legend>{phases[s]}</legend>
        <div className="summary-fields">
          {Object.entries(fields).filter(([k])=>s===2||!k.startsWith('flower')).map(([k,name])=>{
            const changed=counts[s][k]!==raw[s][k]
            return <div className="count-field" key={k}>
              <label>{name}<input aria-label={phases[s]+name} type="number" inputMode="numeric" min="0" step="1" required
                className={changed?'adjusted':''} value={counts[s][k]} onChange={e=>change(s,k,e.target.value===''?'':+e.target.value)}/></label>
              {changed&&<button type="button" title={'恢复'+phases[s]+name+'为 '+raw[s][k]} onClick={()=>change(s,k,raw[s][k])}><RotateCcw/></button>}
            </div>
          })}
        </div>
        <output>{valid?summary.hits+' 中 / '+summary.shots+' 投　命中率 '+summary.rate:'请输入完整的非负整数'}</output>
      </fieldset>
    })}
    <p className="note">手动数值优先用于统计和命中率。逐球记录、投射图和记分牌保留原值。要改某一球，请在侦察记录中点铅笔。</p>
    {error&&<p className="error">{error}</p>}
    <div className="actions">
      <button type="button" className="reset-counts" onClick={()=>setCounts(raw)}><RotateCcw/>恢复逐球统计</button>
      <button type="button" className="outline" onClick={close}>取消</button>
      <button className="primary"><Check/>应用</button>
    </div>
  </form>
}

function StageReview({m,i,s,jump}){
  const list=useMemo(()=>issues(m,i,s),[m.events,m.checks,m.tracks,m.start,m.pause,m.tele,m.teamEdits,i,s])
  return <section className={'stage-review '+(s===1?'phase-auto':'phase-tele')}>
    <h3>{phases[s]}<small>{list.length?list.length+' 项待关注':'暂无明显问题'}</small></h3>
    <ul>{list.map(({text,t})=><li key={text}>
      <span>{text}</span>
      {t!=null&&<button title={'查看录像 '+clock(t)} onClick={()=>jump(i,t)}><Play/>{clock(t)}</button>}
    </li>)}</ul>
  </section>
}

export function Teams({m,open,jump,onNote,save,dirty}){
  const [selected,select]=useState(0)
  const panel=useRef(null)
  const note=m.notes?.[selected]??''
  function show(i){
    select(i)
    panel.current.scrollIntoView({block:'nearest',behavior:'smooth'})
  }
  return <section className="panel tablepanel">
    <div className="panelhead"><h2><Users fill="currentColor"/>队伍统计</h2>
      <button className="subtle" onClick={()=>open('info')}><Pencil/>校正场次与队伍</button>
      <button className="subtle" onClick={()=>open('event')}><Plus/>添加记录</button></div>
    <div className="scroll"><table>
      <thead><tr>{['队号','联盟','远离边墙','自动蜂房','自动停泊','手动射入花粉','手动射入花蜜','花朵花粉','花朵花蜜','自动命中率','手动命中率','备注'].map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{m.teams.map((_,i)=>{
        const a=stats(m,i,1),b=stats(m,i,2)
        const edit=()=>open('team',i)
        const team=label(m,i)
        const cells=[flag(m.checks[i]),a.hits,flag(m.checks[i+4]),b.pollen,b.nectar,b.flowerP,b.flowerN,a.rate,b.rate]
        return <tr key={i} className={color(i)}>
          <td><button className="edit-team" title={'修改 '+team+' 的统计'} onClick={edit}><b className="chip">{team}</b><Pencil/></button></td>
          <td>{i<2?'红方':'蓝方'}</td>
          {cells.map((v,j)=><td key={j}><button className={(j===0||j===2)&&v==='是'?'mint':''} onClick={edit} title={'修改 '+team+' 的统计'}>{v}</button></td>)}
          <td><button aria-label={team+' 队伍备注'} aria-pressed={selected===i} className="view-notes" onClick={()=>show(i)}>
            <NotebookPen/>{m.notes?.[i]?.trim()?'已备注':'备注'}</button></td>
        </tr>
      })}</tbody>
    </table></div>
    <p className="note">点击队号或数值修改统计。命中率按已判定投射计算，— 表示暂无样本。{m.teams.some((_,i)=>hasEdits(m,i))&&
      <span className="manual-key"> 已手动校正汇总数的队伍　{m.teams.map((_,i)=>hasEdits(m,i)&&label(m,i)).filter(Boolean).join('、')}</span>}</p>
    <div className="review-panel" ref={panel}>
      <div className="review-head"><h2><NotebookPen/>队伍备注</h2>
        <div className="review-teams" role="group" aria-label="备注队伍">
          {m.teams.map((_,i)=><button key={i} className={color(i)} aria-pressed={i===selected}
            onClick={()=>select(i)}>{label(m,i)}{m.notes?.[i]?.trim()&&<i/>}</button>)}
        </div>
      </div>
      <div className="review-body">
        {stages.map(s=><StageReview key={s} m={m} i={selected} s={s} jump={jump}/>)}
        <div className="scout-notes">
          <label htmlFor="scout-note">{label(m,selected)} · 侦察员备注</label>
          <textarea id="scout-note" key={selected} rows="3" value={note} onChange={e=>onNote(selected,e.target.value)}
            placeholder="记录场上表现、故障现象或配合情况…"/>
          <div><small>{dirty?'修改尚未保存':m.id?'已保存到比赛库':'随比赛数据保存'}</small>
            <button className="subtle" onClick={save}><Save/>保存数据</button></div>
        </div>
      </div>
      <p className="note">系统按阶段汇总记录，点击时间回看。疑似停留指车辆在小范围内且没有投射或放置记录，自动阶段至少 5 秒，手动阶段至少 8 秒。遮挡或战术等待也可能触发提示。</p>
    </div>
  </section>
}
