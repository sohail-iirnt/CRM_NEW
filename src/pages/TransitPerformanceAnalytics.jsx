import { useEffect, useMemo, useState } from 'react'
import { subscribeLogs, subscribeTickets } from '../services.js'
import TicketDetail, { TicketLink } from '../components/TicketDetail.jsx'
import './transit-performance.css'

const DAY = 86400000
const stamp = value => {
  if (!value) return 0
  if (typeof value?.toMillis === 'function') return value.toMillis()
  if (typeof value?.toDate === 'function') return value.toDate().getTime()
  if (typeof value === 'number') return value
  const raw = String(value)
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])).getTime()
  const parsed = new Date(raw).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}
const dateLabel = value => stamp(value) ? new Date(stamp(value)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const dayDifference = (start, end) => stamp(start) && stamp(end) ? Math.round((stamp(end) - stamp(start)) / DAY) : null
const firstValid = (...values) => values.find(value => stamp(value)) || null
const varianceBucket = days => days == null ? 'Missing dates' : days < 0 ? (days <= -6 ? 'Early · 5+ days' : days <= -3 ? 'Early · 2–5 days' : days === -2 ? 'Early · 1–2 days' : 'Early · 0–1 day') : days === 0 ? 'On time' : days <= 1 ? 'Delayed · 0–1 day' : days <= 2 ? 'Delayed · 1–2 days' : days <= 5 ? 'Delayed · 2–5 days' : 'Delayed · 5+ days'
const VARIANCE_BUCKETS = ['Early · 5+ days','Early · 2–5 days','Early · 1–2 days','Early · 0–1 day','On time','Delayed · 0–1 day','Delayed · 1–2 days','Delayed · 2–5 days','Delayed · 5+ days']
const COLORS = ['#239a84','#42ad9b','#70b9ae','#5a8bd8','#e0a43d','#e28b43','#d96a62','#c94d69']
const rawBranchName = ticket => String(ticket.destinationBranch || ticket.destination?.branch || ticket.destinationBranchName || ticket.destination?.branchName || ticket.destination || 'Unspecified branch').trim() || 'Unspecified branch'
const normalizeBranch = value => String(value||'').normalize('NFKC').trim().replace(/[._-]+/g,' ').replace(/\\s+/g,' ').toLocaleUpperCase('en-IN')
const displayBranch = value => normalizeBranch(value).toLocaleLowerCase('en-IN').replace(/(^|\\s)\\p{L}/gu,letter=>letter.toLocaleUpperCase('en-IN'))
const branchName = ticket => displayBranch(rawBranchName(ticket))
const buildTransitRow = (ticket, logs) => {
  const dispatchLog = logs.filter(log=>log.ticketId===ticket.id&&['dispatch_completed','dispatch_done','ticket_dispatched','vehicle_dispatched'].includes(log.action)).sort((a,b)=>stamp(a.createdAt)-stamp(b.createdAt))[0]
  const dispatchDone = firstValid(ticket.dispatch?.dispatchedAt, ticket.dispatchedDate, ticket.dispatchDate, ticket.dispatch?.dispatchDate, dispatchLog?.createdAt)
  const eta = firstValid(ticket.logistics?.etaDate, ticket.logistics?.expectedEtaDate, ticket.etaDate, ticket.expectedEtaDate, ticket.expectedDeliveryDate)
  const actual = firstValid(ticket.logistics?.actualBranchReportingDate, ticket.actualBranchReportingDate, ticket.branchReportingDate, ticket.actualReportingDate)
  const variance = dayDifference(eta, actual)
  return { ticket, branch: branchName(ticket), dispatchDone, eta, actual, transitDays: dayDifference(dispatchDone, actual), variance, bucket: varianceBucket(variance) }
}
function Distribution({ title, subtitle, items, view, onPick, totalLabel }) {
  const total = items.reduce((sum, item) => sum + item.count, 0)
  const max = Math.max(1, ...items.map(item => item.count))
  const pie = (() => {
    let angle = 0
    return items.map((item,index) => {
      const start = angle
      angle += total ? item.count / total * 360 : 0
      const point = a => { const r=(a-90)*Math.PI/180; return [100+88*Math.cos(r),100+88*Math.sin(r)] }
      const [x1,y1]=point(start),[x2,y2]=point(angle)
      return { ...item, index, path: 'M 100 100 L '+x1+' '+y1+' A 88 88 0 '+(angle-start>180?1:0)+' 1 '+x2+' '+y2+' Z' }
    })
  })()
  return <section className="tpa-card">
    <header className="tpa-card-head"><div><span className="tpa-kicker">CLICK ANY VALUE TO INSPECT TICKETS</span><h3>{title}</h3><p>{subtitle}</p></div><strong>{total} <small>{totalLabel || 'tickets'}</small></strong></header>
    {view === 'table' ? <div className="tpa-table-scroll"><table><thead><tr><th>Category</th><th>Tickets</th><th>Share</th><th>Details</th></tr></thead><tbody>{items.map((item,index)=><tr key={item.label}><td><i style={{background:COLORS[index%COLORS.length]}}/>{item.label}</td><td>{item.count}</td><td>{total?Math.round(item.count/total*100):0}%</td><td><button onClick={()=>onPick(item.label)}>{item.count}</button></td></tr>)}</tbody></table></div>
    : view === 'pie' ? <div className="tpa-pie-layout"><div className="tpa-pie"><svg viewBox="0 0 200 200" role="group" aria-label={title}>{pie.map(item=>item.count>0&&<path key={item.label} d={item.path} fill={COLORS[item.index%COLORS.length]} stroke="#fff" strokeWidth="2" tabIndex="0" role="button" aria-label={item.label+' '+item.count+' tickets'} onClick={()=>onPick(item.label)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onPick(item.label)}}}/>)}</svg><div><b>{total}</b><span>tickets</span></div></div><div className="tpa-legend">{items.map((item,index)=><button key={item.label} onClick={()=>onPick(item.label)}><i style={{background:COLORS[index%COLORS.length]}}/><span>{item.label}</span><b>{item.count}</b><small>{total?Math.round(item.count/total*100):0}%</small></button>)}</div></div>
    : <div className="tpa-bars">{items.map((item,index)=><button key={item.label} className="tpa-bar-row" onClick={()=>onPick(item.label)}><span>{item.label}</span><i><b style={{width:(item.count/max*100)+'%',background:COLORS[index%COLORS.length]}}/></i><strong>{item.count}</strong><small>{total?Math.round(item.count/total*100):0}%</small></button>)}</div>}
    {total===0&&<div className="tpa-empty">No matching tickets are available for this view.</div>}
  </section>
}
function TicketTable({ rows, onTicket }) {
  return <div className="tpa-ticket-scroll"><table><thead><tr><th>Ticket ID</th><th>Destination branch</th><th>Dispatch done</th><th>ETA</th><th>Actual reporting</th><th>Variance vs ETA</th><th>Dispatch → report</th></tr></thead><tbody>{rows.map(row=><tr key={row.ticket.id}><td><TicketLink ticket={row.ticket} onOpen={onTicket}/></td><td>{row.branch}</td><td>{dateLabel(row.dispatchDone)}</td><td>{dateLabel(row.eta)}</td><td>{dateLabel(row.actual)}</td><td className={row.variance>0?'tpa-late':row.variance<0?'tpa-early':'tpa-ontime'}>{row.variance==null?'Missing':row.variance>0?'+'+row.variance:row.variance<0?row.variance:0} {row.variance==null?'':Math.abs(row.variance)===1?'day':'days'}</td><td>{row.transitDays==null?'—':row.transitDays+' days'}</td></tr>)}</tbody></table>{!rows.length&&<div className="tpa-empty">No tickets in this selection.</div>}</div>
}
function Drilldown({ selection, onClose, onTicket }) {
  if (!selection) return null
  return <div className="tpa-shade" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className="tpa-modal" role="dialog" aria-modal="true"><header><div><span className="tpa-kicker">TRANSIT PERFORMANCE · TICKET DRILL-DOWN</span><h2>{selection.title}</h2><p>{selection.rows.length} matching tickets. Select a ticket ID to open its CRM record.</p></div><button onClick={onClose}>×</button></header><TicketTable rows={selection.rows} onTicket={onTicket}/><footer>Dispatch Done Date → ETA → Actual Branch Reporting</footer></section></div>
}
const countItems = (rows, labels, getLabel) => labels.map(label=>({label,count:rows.filter(row=>getLabel(row)===label).length}))
export default function TransitPerformanceAnalytics() {
  const [tickets,setTickets]=useState([])
  const [logs,setLogs]=useState([])
  const [view,setView]=useState('bar')
  const [search,setSearch]=useState('')
  const [selection,setSelection]=useState(null)
  const [detail,setDetail]=useState(null)
  const [error,setError]=useState('')
  useEffect(()=>subscribeTickets(setTickets,e=>setError(e?.message||'Unable to load tickets.')),[])
  useEffect(()=>subscribeLogs(setLogs,e=>setError(e?.message||'Unable to load audit history.')),[])
  const rows=useMemo(()=>tickets.map(ticket=>buildTransitRow(ticket,logs)).filter(row=>!search||[row.ticket.ticketId,row.ticket.customerName,row.branch,row.ticket.shed].join(' ').toLowerCase().includes(search.toLowerCase())),[tickets,search])
  const reported=rows.filter(row=>row.dispatchDone&&row.eta&&row.actual&&row.variance!=null)
  const missing=rows.filter(row=>!row.dispatchDone||!row.eta||!row.actual)
  const early=reported.filter(row=>row.variance<0)
  const onTime=reported.filter(row=>row.variance===0)
  const delayed=reported.filter(row=>row.variance>0)
  const varianceItems=countItems(reported,VARIANCE_BUCKETS,row=>row.bucket)
  const branches=[...new Set(reported.map(row=>row.branch))].sort((a,b)=>a.localeCompare(b))
  const branchItems=branches.map(label=>({label,count:reported.filter(row=>row.branch===label).length}))
  const branchPerformance=branches.map(branch=>{
    const group=reported.filter(row=>row.branch===branch)
    const avg=group.reduce((sum,row)=>sum+row.variance,0)/Math.max(1,group.length)
    return {branch,count:group.length,early:group.filter(row=>row.variance<0).length,onTime:group.filter(row=>row.variance===0).length,delayed:group.filter(row=>row.variance>0).length,avg}
  })
  const openSelection=(kind,label)=>{
    const matches=kind==='variance'?reported.filter(row=>row.bucket===label):reported.filter(row=>row.branch===label)
    setSelection({title:label,rows:matches})
  }
  const exportCsv=()=>{
    const header=['Ticket ID','Customer','Destination Branch','Dispatch Done Date','ETA','Actual Branch Reporting','Variance vs ETA (days)','Dispatch to Reporting (days)','Arrival Classification']
    const body=rows.map(row=>[row.ticket.ticketId||row.ticket.id,row.ticket.customerName||'',row.branch,dateLabel(row.dispatchDone),dateLabel(row.eta),dateLabel(row.actual),row.variance??'',row.transitDays??'',row.variance==null?'Missing dates':row.variance<0?'Early':row.variance===0?'On time':'Delayed'])
    const csv=[header,...body].map(line=>line.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='transit-performance-analytics.csv';a.click();URL.revokeObjectURL(url)
  }
  return <section className="page tpa-page">
    <div className="tpa-hero"><div><span className="tpa-kicker">CRM SAIDHARA · TRANSPORT INTELLIGENCE</span><h1>Transit Performance Analytics</h1><p>Measure destination-branch reporting against committed ETA, including early arrivals, on-time arrivals and delays.</p><div className="tpa-hero-meta"><b>{reported.length} evaluated tickets</b><span>{branches.length} destination branches</span><span>Live ticket records</span></div></div><div className="tpa-hero-mark">⇢</div></div>
    <div className="tpa-toolbar"><label><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search ticket, customer or destination branch…"/></label><div className="tpa-view-switch"><button className={view==='bar'?'active':''} onClick={()=>setView('bar')}>▥ Bar Chart</button><button className={view==='pie'?'active':''} onClick={()=>setView('pie')}>◔ Pie Chart</button><button className={view==='table'?'active':''} onClick={()=>setView('table')}>▤ Table</button></div><button className="tpa-export" onClick={exportCsv}>↓ Export CSV</button></div>
    {error&&<div className="notice">{error}</div>}
    <div className="tpa-kpi-grid"><article><span>EARLY ARRIVALS</span><strong>{early.length}</strong><small>{reported.length?Math.round(early.length/reported.length*100):0}% of evaluated tickets</small></article><article><span>ON-TIME ARRIVALS</span><strong>{onTime.length}</strong><small>{reported.length?Math.round(onTime.length/reported.length*100):0}% of evaluated tickets</small></article><article><span>DELAYED ARRIVALS</span><strong>{delayed.length}</strong><small>{reported.length?Math.round(delayed.length/reported.length*100):0}% of evaluated tickets</small></article><article><span>AWAITING / INCOMPLETE DATA</span><strong>{missing.length}</strong><small>Missing dispatch, ETA or actual reporting date</small></article></div>
    <div className="tpa-rule"><b>How variance is calculated</b><span>Actual Branch Reporting Date − ETA. Negative days mean early arrival; 0 means reported on the ETA date; positive days mean delay. Only tickets with all three dates are included in ETA performance ratios. Tickets with missing dates remain available in the excluded-data drill-down.</span></div>
    <div className="tpa-section-head"><div><span className="tpa-kicker">NETWORK-WIDE ETA ADHERENCE</span><h2>Day-wise early arrival and delay distribution</h2><p>Click any aging bucket in the bar, pie or table to open the exact tickets.</p></div><strong>{reported.length} records</strong></div>
    <div className="tpa-grid"><Distribution title="Arrival variance vs ETA" subtitle="Early arrivals, on-time reporting and delay aging." items={varianceItems} view={view} onPick={label=>openSelection('variance',label)}/><Distribution title="Ticket volume by destination branch" subtitle="Branch-wise share of all tickets with complete transit dates." items={branchItems} view={view} onPick={label=>openSelection('branch',label)}/></div>
    <section className="tpa-card tpa-branch-card"><header className="tpa-card-head"><div><span className="tpa-kicker">BRANCH-WISE ETA PERFORMANCE</span><h3>Destination branch scorecard</h3><p>Compare branch ticket ratio, early/on-time/delayed mix and average variance.</p></div><strong>{branches.length} <small>branches</small></strong></header>
      <div className="tpa-table-scroll"><table><thead><tr><th>Destination branch</th><th>Tickets</th><th>Share</th><th>Early</th><th>On time</th><th>Delayed</th><th>On-time %</th><th>Avg. variance</th><th>Details</th></tr></thead><tbody>{branchPerformance.map(item=><tr key={item.branch}><td>{item.branch}</td><td>{item.count}</td><td>{reported.length?Math.round(item.count/reported.length*100):0}%</td><td className="tpa-early">{item.early}</td><td className="tpa-ontime">{item.onTime}</td><td className="tpa-late">{item.delayed}</td><td>{Math.round(item.onTime/Math.max(1,item.count)*100)}%</td><td className={item.avg>0?'tpa-late':item.avg<0?'tpa-early':'tpa-ontime'}>{item.avg>0?'+':''}{item.avg.toFixed(1)} days</td><td><button onClick={()=>openSelection('branch',item.branch)}>View {item.count}</button></td></tr>)}</tbody></table>{!branchPerformance.length&&<div className="tpa-empty">Branch performance will appear when tickets have dispatch, ETA and actual reporting dates.</div>}</div>
    </section>
    {missing.length>0&&<section className="tpa-missing"><div><b>{missing.length} ticket(s) excluded from ETA comparison</b><span>One or more required dates are missing. Open the list to identify records that need completion.</span></div><button onClick={()=>setSelection({title:'Missing dispatch / ETA / actual reporting dates',rows:missing})}>View excluded tickets →</button></section>}
    <div className="tpa-footnote">Transit duration is calculated from Dispatch Done Date to Actual Branch Reporting Date. ETA variance is measured in calendar days. All tickets with complete date fields are evaluated regardless of current ticket status.</div>
    {selection&&<Drilldown selection={selection} onClose={()=>setSelection(null)} onTicket={setDetail}/>}<TicketDetail ticket={detail} onClose={()=>setDetail(null)}/>
  </section>
}
