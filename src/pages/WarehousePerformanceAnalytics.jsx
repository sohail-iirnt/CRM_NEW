import { useEffect, useMemo, useState } from 'react'
import { STATUSES } from '../config.js'
import { subscribeLogs, subscribeTickets } from '../services.js'
import TicketDetail, { TicketLink } from '../components/TicketDetail.jsx'
import './warehouse-performance.css'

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
const daysBetween = (start, end) => stamp(start) && stamp(end) ? Math.max(0, (stamp(end) - stamp(start)) / DAY) : null
const dateLabel = value => stamp(value) ? new Date(stamp(value)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const BUCKETS = ['0–1 days', '1–2 days', '2–5 days', '5+ days']
const COLORS = ['#16a085', '#4e83d8', '#e6a23c', '#d95d76']
const bucketFor = days => days == null ? 'Missing dates' : days <= 1 ? BUCKETS[0] : days <= 2 ? BUCKETS[1] : days <= 5 ? BUCKETS[2] : BUCKETS[3]
const firstStatusLog = (logs, ticketId, status) => logs.filter(log => log.ticketId === ticketId && (log.newStatus === status || log.status === status)).sort((a,b)=>stamp(a.createdAt)-stamp(b.createdAt))[0]
const firstActionLog = (logs, ticketId, actions) => logs.filter(log => log.ticketId === ticketId && actions.includes(log.action)).sort((a,b)=>stamp(a.createdAt)-stamp(b.createdAt))[0]
const firstValid = (...values) => values.find(value => stamp(value)) || null

function buildStage(ticket, logs) {
  const readyPdiLog = firstStatusLog(logs, ticket.id, STATUSES.READY_FOR_PDI)
  const readyDispatchLog = firstStatusLog(logs, ticket.id, STATUSES.READY_FOR_DISPATCH)
  const warehouseLog = firstActionLog(logs, ticket.id, ['warehouse_movement_completed'])
  const pdiLog = firstActionLog(logs, ticket.id, ['pdi_inspection_completed'])
  const assigned = firstValid(ticket.ticketAssignedDate, ticket.assignedDate, ticket.createdAt)
  const readyPdi = firstValid(readyPdiLog?.createdAt, ticket.readyForPdiAt, ticket.warehouse?.readyForPdiAt, warehouseLog?.createdAt, ticket.warehouseMovedAt, ticket.warehouseMovementDate)
  const readyDispatch = firstValid(readyDispatchLog?.createdAt, ticket.readyForDispatchAt, ticket.dispatch?.readyForDispatchAt, pdiLog?.createdAt, ticket.pdi?.completedAt, ticket.pdi?.inspectedAt)
  const eta = firstValid(ticket.logistics?.etaDate, ticket.logistics?.expectedEtaDate, ticket.etaDate, ticket.expectedEtaDate, ticket.expectedDeliveryDate)
  const dispatchLog = firstActionLog(logs, ticket.id, ['dispatch_completed','dispatch_done','ticket_dispatched','vehicle_dispatched'])
  const dispatchDone = firstValid(ticket.dispatch?.dispatchedAt, ticket.dispatchedDate, ticket.dispatchDate, ticket.dispatch?.dispatchDate, dispatchLog?.createdAt)
  return { ticket, dates:{assigned,readyPdi,readyDispatch,dispatchDone,eta}, overall:daysBetween(assigned,dispatchDone), picking:daysBetween(assigned,readyPdi), pdi:daysBetween(readyPdi,readyDispatch), dispatch:daysBetween(readyDispatch,dispatchDone) }
}

function Chart({ title, subtitle, rows, metric, view, onSelect }) {
  const counts = BUCKETS.map(label => ({label,count:rows.filter(row=>bucketFor(row[metric])===label).length}))
  const total = rows.length
  const missingRows = rows.filter(row=>row[metric]==null)
  const max = Math.max(1,...counts.map(item=>item.count))
  const segments = []
  let angle = 0
  counts.forEach((item,index)=>{const sweep=total?item.count/total*360:0;segments.push({ ...item,index,start:angle,end:angle+sweep });angle+=sweep})
  const piePath = (start,end) => {
    const point = a => {const rad=(a-90)*Math.PI/180;return [100+88*Math.cos(rad),100+88*Math.sin(rad)]}
    const [x1,y1]=point(start),[x2,y2]=point(end)
    return `M 100 100 L ${x1} ${y1} A 88 88 0 ${end-start>180?1:0} 1 ${x2} ${y2} Z`
  }
  const bucketButton = (item,index) => <button type="button" className="wpa-bucket-action" onClick={()=>onSelect({title,metric,bucket:item.label,rows:rows.filter(row=>bucketFor(row[metric])===item.label),color:COLORS[index]})} aria-label={`View ${item.count} tickets in ${item.label}`}>{item.count}</button>
  return <section className="wpa-chart-card">
    <header className="wpa-chart-head"><div><span className="wpa-eyebrow">CLOSED TICKETS ONLY</span><h3>{title}</h3><p>{subtitle}</p></div><strong>{total} <small>tickets</small></strong></header>
    {view==='table' ? <div className="wpa-table-wrap"><table><thead><tr><th>Aging bucket</th><th>Tickets</th><th>Share</th><th>Details</th></tr></thead><tbody>{counts.map((item,index)=><tr key={item.label}><td><i className="wpa-dot" style={{background:COLORS[index]}}/>{item.label}</td><td>{item.count}</td><td>{total?Math.round(item.count/total*100):0}%</td><td>{bucketButton(item,index)}</td></tr>)}<tr className="wpa-total-row"><td>Total closed tickets</td><td>{total}</td><td>100%</td><td>—</td></tr></tbody></table></div>
    : view==='pie' ? <div className="wpa-pie-layout"><div className="wpa-pie-graphic"><svg viewBox="0 0 200 200" role="group" aria-label={`Clickable ${title} aging pie chart`}>{segments.map(({label,count,index,start,end})=>count>0&&<path key={label} d={piePath(start,end)} fill={COLORS[index]} stroke="#fff" strokeWidth="2" tabIndex="0" role="button" aria-label={`Open ${label}: ${count} tickets`} onClick={()=>onSelect({title,metric,bucket:label,rows:rows.filter(row=>bucketFor(row[metric])===label),color:COLORS[index]})} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect({title,metric,bucket:label,rows:rows.filter(row=>bucketFor(row[metric])===label),color:COLORS[index]})}}}/>)}</svg><div className="wpa-pie-center"><b>{total}</b><span>tickets</span></div></div><div className="wpa-legend">{counts.map((item,index)=><div key={item.label}><i style={{background:COLORS[index]}}/><span>{item.label}</span>{bucketButton(item,index)}<small>{total?Math.round(item.count/total*100):0}%</small></div>)}</div></div>
    : <div className="wpa-bars">{counts.map((item,index)=><div className="wpa-bar-row" key={item.label}><span>{item.label}</span><button type="button" className="wpa-bar-track" onClick={()=>onSelect({title,metric,bucket:item.label,rows:rows.filter(row=>bucketFor(row[metric])===item.label),color:COLORS[index]})} aria-label={`View ${item.count} tickets in ${item.label}`}><i style={{width:`${item.count/max*100}%`,background:COLORS[index]}}/></button>{bucketButton(item,index)}<small>{total?Math.round(item.count/total*100):0}%</small></div>)}</div>}
    {missingRows.length>0&&<div className="wpa-missing"><span>{missingRows.length} ticket(s) have missing required dates for this metric.</span><button type="button" onClick={()=>onSelect({title,metric,bucket:'Excluded · Missing dates',rows:missingRows,color:'#bd8428',excluded:true})}>View excluded tickets <b>→</b></button></div>}
    {total===0&&<div className="wpa-empty">No closed tickets with the required date range are available for this metric.</div>}
  </section>
}

function TicketDetails({selection,onClose,onTicket}) {
  if(!selection)return null
  const {title,bucket,rows,excluded}=selection
  return <div className="wpa-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}><section className="wpa-ticket-modal" role="dialog" aria-modal="true" aria-labelledby="wpa-modal-title"><header><div><span className="wpa-eyebrow">TICKET DRILL-DOWN · {title}</span><h2 id="wpa-modal-title">{bucket}</h2><p>{rows.length} {rows.length===1?'ticket':'tickets'} {excluded?'missing one or more dates required for this stage':'in this aging bucket'}</p></div><button type="button" className="wpa-modal-close" onClick={onClose} aria-label="Close ticket details">×</button></header><div className="wpa-detail-table-wrap"><table><thead><tr><th>Ticket ID</th><th>Customer</th><th>Shed / Branch</th><th>Assigned</th><th>Ready for PDI</th><th>Ready for Dispatch</th><th>Dispatch Done</th><th>Duration</th></tr></thead><tbody>{rows.map(row=><tr key={row.ticket.id}><td><TicketLink ticket={row.ticket} onOpen={onTicket}/></td><td>{row.ticket.customerName||row.ticket.customer||'—'}</td><td>{[row.ticket.shed,row.ticket.destinationBranch].filter(Boolean).join(' / ')||'—'}</td><td>{dateLabel(row.dates.assigned)}</td><td>{dateLabel(row.dates.readyPdi)}</td><td>{dateLabel(row.dates.readyDispatch)}</td><td>{dateLabel(row.dates.dispatchDone)}</td><td>{row[selection.metric]==null?'Missing':`${row[selection.metric].toFixed(1)} days`}</td></tr>)}</tbody></table>{rows.length===0&&<div className="wpa-empty">No tickets in this selection.</div>}</div><footer><span>Data is limited to closed tickets.</span><button type="button" onClick={onClose}>Close details</button></footer></section></div>
}

export default function WarehousePerformanceAnalytics() {
  const [tickets,setTickets]=useState([])
  const [logs,setLogs]=useState([])
  const [view,setView]=useState('bar')
  const [search,setSearch]=useState('')
  const [selectedMonth,setSelectedMonth]=useState('all')
  const [error,setError]=useState('')
  const [selection,setSelection]=useState(null)
  const [detail,setDetail]=useState(null)
  useEffect(()=>subscribeTickets(setTickets,err=>setError(err?.message||'Unable to load tickets.')),[])
  useEffect(()=>subscribeLogs(setLogs,err=>setError(err?.message||'Unable to load audit history.')),[])
  const allClosedRows=useMemo(()=>tickets.filter(ticket=>ticket.currentStatus===STATUSES.CLOSED).map(ticket=>buildStage(ticket,logs)),[tickets,logs])
  const monthKey=value=>{const time=stamp(value);if(!time)return '';const date=new Date(time);return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')}
  const monthLabel=key=>{const [year,month]=key.split('-').map(Number);return new Date(year,month-1,1).toLocaleDateString('en-IN',{month:'long',year:'numeric'})}
  const monthOptions=useMemo(()=>[...new Set(allClosedRows.map(row=>monthKey(row.dates.dispatchDone)).filter(Boolean))].sort((a,b)=>b.localeCompare(a)),[allClosedRows])
  const monthlyPerformance=useMemo(()=>monthOptions.map(key=>{const rows=allClosedRows.filter(row=>monthKey(row.dates.dispatchDone)===key);const completed=rows.filter(row=>row.overall!=null);return {key,label:monthLabel(key),rows,count:rows.length,average:completed.length?completed.reduce((sum,row)=>sum+row.overall,0)/completed.length:null}}),[allClosedRows,monthOptions])
  const closedRows=useMemo(()=>allClosedRows.filter(row=>(selectedMonth==='all'||monthKey(row.dates.dispatchDone)===selectedMonth)&&(!search||[row.ticket.ticketId,row.ticket.customerName,row.ticket.shed,row.ticket.destinationBranch].join(' ').toLowerCase().includes(search.toLowerCase()))),[allClosedRows,selectedMonth,search])
  const exportCsv=()=>{
    const header=['Ticket ID','Customer','Shed','Assigned Date','Ready for PDI','Ready for Dispatch','Dispatch Done Date','ETA','Overall Days','Picking Days','PDI Days','Dispatch Days']
    const rows=closedRows.map(row=>[row.ticket.ticketId||row.ticket.id,row.ticket.customerName||'',row.ticket.shed||'',dateLabel(row.dates.assigned),dateLabel(row.dates.readyPdi),dateLabel(row.dates.readyDispatch),dateLabel(row.dates.dispatchDone),dateLabel(row.dates.eta),row.overall??'',row.picking??'',row.pdi??'',row.dispatch??''])
    const csv=[header,...rows].map(row=>row.map(value=>`"${String(value).replace(/"/g,'""')}"`).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a');link.href=url;link.download='warehouse-performance-analytics.csv';link.click();URL.revokeObjectURL(url)
  }
  const metricCards=[
    {key:'overall',title:'Overall Performance',subtitle:'Assigned Date → Dispatch Done Date · Complete closed-ticket turnaround',metric:'overall'},
    {key:'picking',title:'Picking Performance',subtitle:'Assigned Date → Ready for PDI',metric:'picking'},
    {key:'pdi',title:'PDI Performance',subtitle:'Ready for PDI → Ready for Dispatch',metric:'pdi'},
    {key:'dispatch',title:'Dispatch Performance',subtitle:'Ready for Dispatch → Dispatch Done Date',metric:'dispatch'},
  ]
  return <section className="page wpa-page">
    <div className="wpa-hero"><div><span className="wpa-eyebrow">CONTROL CENTER · OPERATIONS INTELLIGENCE</span><h1>Warehouse Performance Analytics</h1><p>Stage-wise turnaround analysis based exclusively on closed tickets.</p><div className="wpa-hero-stats"><strong>{closedRows.length}<small> closed tickets in view</small></strong><span>Live ticket and audit data</span></div></div><div className="wpa-hero-mark">◷</div></div>
    <div className="wpa-toolbar"><label><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search ticket, customer, shed or branch…"/></label><select className="wpa-month-select" value={selectedMonth} onChange={event=>setSelectedMonth(event.target.value)} aria-label="Filter by dispatch month"><option value="all">All months</option>{monthOptions.map(key=><option key={key} value={key}>{monthLabel(key)}</option>)}</select><div className="wpa-view-switch"><button className={view==='bar'?'active':''} onClick={()=>setView('bar')}>▥ Bar Chart</button><button className={view==='pie'?'active':''} onClick={()=>setView('pie')}>◔ Pie Chart</button><button className={view==='table'?'active':''} onClick={()=>setView('table')}>▤ Table</button></div><button className="wpa-export" onClick={exportCsv}>↓ Export CSV</button></div>
    {error&&<div className="notice">{error}</div>}
    <div className="wpa-rule"><b>Calculation rule</b><span>Only tickets with status Closed are included. Aging buckets: 0–1 days (≤1), 1–2 days (>1 to ≤2), 2–5 days (>2 to ≤5), and 5+ days (>5). Missing required stage dates are available through each chart’s excluded-ticket drill-down.</span></div>
    <div className="wpa-grid">{metricCards.map(card=><Chart key={card.key} title={card.title} subtitle={card.subtitle} rows={closedRows} metric={card.metric} view={view} onSelect={setSelection}/>)}</div>
    <section className="wpa-monthly-card"><header><div><span className="wpa-eyebrow">MONTHLY THROUGHPUT & TURNAROUND</span><h2>Month-wise performance</h2><p>Completed work is grouped by Dispatch Done Date. Select a month to inspect its tickets or use the month filter above to scope all stage analytics.</p></div><strong>{monthlyPerformance.length} <small>months</small></strong></header>
      {view==='table'?<div className="wpa-table-wrap"><table><thead><tr><th>Month</th><th>Closed tickets</th><th>Avg. overall turnaround</th><th>Details</th></tr></thead><tbody>{monthlyPerformance.map(item=><tr key={item.key}><td>{item.label}</td><td>{item.count}</td><td>{item.average==null?'—':item.average.toFixed(1)+' days'}</td><td><button className="wpa-bucket-action" onClick={()=>setSelection({title:item.label,metric:'overall',bucket:'All completed tickets',rows:item.rows})}>{item.count}</button></td></tr>)}</tbody></table></div>:<div className="wpa-month-bars">{monthlyPerformance.map(item=><button key={item.key} onClick={()=>setSelection({title:item.label,metric:'overall',bucket:'All completed tickets',rows:item.rows})}><span>{item.label}</span><i><b style={{width:(item.count/Math.max(1,...monthlyPerformance.map(month=>month.count))*100)+'%'}}/></i><strong>{item.count}</strong><small>{item.average==null?'No duration':item.average.toFixed(1)+'d avg.'}</small></button>)}</div>}
      {!monthlyPerformance.length&&<div className="wpa-empty">Monthly performance will appear after tickets have a Dispatch Done Date.</div>}
    </section>
    <div className="wpa-footnote">Closed tickets: {closedRows.length} · Other statuses are excluded. Select a bar, pie slice, legend count, or table bucket to inspect its tickets.</div>
    <TicketDetails selection={selection} onClose={()=>setSelection(null)} onTicket={setDetail}/>
    <TicketDetail ticket={detail} onClose={()=>setDetail(null)}/>
  </section>
}
