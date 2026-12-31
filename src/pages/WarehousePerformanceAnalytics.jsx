import { useEffect, useMemo, useState } from 'react'
import { STATUSES } from '../config.js'
import { subscribeLogs, subscribeTickets } from '../services.js'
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
const durationLabel = value => value == null ? 'Missing' : `${value.toFixed(1)} days`
const BUCKETS = ['0–2 days', '2–5 days', '5+ days']
const COLORS = ['#16a085', '#e6a23c', '#d95d76']
const bucketFor = days => days == null ? 'Missing dates' : days < 2 ? BUCKETS[0] : days < 5 ? BUCKETS[1] : BUCKETS[2]
const firstStatusLog = (logs, ticketId, status) => logs
  .filter(log => log.ticketId === ticketId && (log.newStatus === status || log.status === status))
  .sort((a, b) => stamp(a.createdAt) - stamp(b.createdAt))[0]
const firstActionLog = (logs, ticketId, actions) => logs
  .filter(log => log.ticketId === ticketId && actions.includes(log.action))
  .sort((a, b) => stamp(a.createdAt) - stamp(b.createdAt))[0]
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
  return {
    ticket,
    dates: { assigned, readyPdi, readyDispatch, eta },
    overall: daysBetween(assigned, eta),
    picking: daysBetween(assigned, readyPdi),
    pdi: daysBetween(readyPdi, readyDispatch),
    dispatch: daysBetween(readyDispatch, eta),
  }
}

function Chart({ title, subtitle, rows, metric, view }) {
  const counts = BUCKETS.map(label => ({ label, count: rows.filter(row => bucketFor(row[metric]) === label).length }))
  const total = rows.length
  const missing = rows.filter(row => row[metric] == null).length
  const max = Math.max(1, ...counts.map(item => item.count))
  const gradient = counts.reduce((result, item, index) => {
    const start = result.cursor
    const end = start + (total ? item.count / total * 100 : 0)
    result.parts.push(`${COLORS[index]} ${start}% ${end}%`)
    result.cursor = end
    return result
  }, { cursor: 0, parts: [] }).parts.join(', ')
  return <section className="wpa-chart-card">
    <header className="wpa-chart-head"><div><span className="wpa-eyebrow">CLOSED TICKETS ONLY</span><h3>{title}</h3><p>{subtitle}</p></div><strong>{total} <small>tickets</small></strong></header>
    {view === 'table' ? <div className="wpa-table-wrap"><table><thead><tr><th>Aging bucket</th><th>Tickets</th><th>Share</th></tr></thead><tbody>{counts.map((item,index)=><tr key={item.label}><td><i className="wpa-dot" style={{background:COLORS[index]}}/>{item.label}</td><td>{item.count}</td><td>{total ? Math.round(item.count / total * 100) : 0}%</td></tr>)}<tr className="wpa-total-row"><td>Total closed tickets</td><td>{total}</td><td>100%</td></tr></tbody></table></div>
      : view === 'pie' ? <div className="wpa-pie-layout"><div className="wpa-pie" style={{background:total ? `conic-gradient(${gradient})` : '#e9eef5'}}><div><b>{total}</b><span>tickets</span></div></div><div className="wpa-legend">{counts.map((item,index)=><div key={item.label}><i style={{background:COLORS[index]}}/><span>{item.label}</span><b>{item.count}</b><small>{total ? Math.round(item.count / total * 100) : 0}%</small></div>)}</div></div>
      : <div className="wpa-bars">{counts.map((item,index)=><div className="wpa-bar-row" key={item.label}><span>{item.label}</span><div><i style={{width:`${item.count / max * 100}%`,background:COLORS[index]}}/></div><b>{item.count}</b><small>{total ? Math.round(item.count / total * 100) : 0}%</small></div>)}</div>}
    {missing > 0 && <p className="wpa-missing">{missing} closed ticket(s) excluded from the aging buckets because one or both required dates are missing.</p>}
    {total === 0 && <div className="wpa-empty">No closed tickets with the required date range are available for this metric.</div>}
  </section>
}

export default function WarehousePerformanceAnalytics() {
  const [tickets, setTickets] = useState([])
  const [logs, setLogs] = useState([])
  const [view, setView] = useState('bar')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  useEffect(() => subscribeTickets(setTickets, err => setError(err?.message || 'Unable to load tickets.')), [])
  useEffect(() => subscribeLogs(setLogs, err => setError(err?.message || 'Unable to load audit history.')), [])
  const closedRows = useMemo(() => tickets
    .filter(ticket => ticket.currentStatus === STATUSES.CLOSED)
    .map(ticket => buildStage(ticket, logs))
    .filter(row => !search || [row.ticket.ticketId, row.ticket.customerName, row.ticket.shed, row.ticket.destinationBranch].join(' ').toLowerCase().includes(search.toLowerCase())), [tickets, logs, search])
  const exportCsv = () => {
    const header = ['Ticket ID','Customer','Shed','Assigned Date','Ready for PDI','Ready for Dispatch','ETA','Overall Days','Picking Days','PDI Days','Dispatch Days']
    const rows = closedRows.map(row => [row.ticket.ticketId || row.ticket.id,row.ticket.customerName || '',row.ticket.shed || '',dateLabel(row.dates.assigned),dateLabel(row.dates.readyPdi),dateLabel(row.dates.readyDispatch),dateLabel(row.dates.eta),row.overall ?? '',row.picking ?? '',row.pdi ?? '',row.dispatch ?? ''])
    const csv = [header,...rows].map(row=>row.map(value=>`"${String(value).replace(/"/g,'""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}))
    const link = document.createElement('a'); link.href=url; link.download='warehouse-performance-analytics.csv'; link.click(); URL.revokeObjectURL(url)
  }
  const metricCards = [
    { key:'overall', title:'Overall Performance', subtitle:'Assigned Date → ETA · Complete closed-ticket turnaround', metric:'overall' },
    { key:'picking', title:'Picking Performance', subtitle:'Assigned Date → Ready for PDI', metric:'picking' },
    { key:'pdi', title:'PDI Performance', subtitle:'Ready for PDI → Ready for Dispatch', metric:'pdi' },
    { key:'dispatch', title:'Dispatch Performance', subtitle:'Ready for Dispatch → ETA', metric:'dispatch' },
  ]
  return <section className="page wpa-page">
    <div className="wpa-hero"><div><span className="wpa-eyebrow">CONTROL CENTER · OPERATIONS INTELLIGENCE</span><h1>Warehouse Performance Analytics</h1><p>Stage-wise turnaround analysis based exclusively on closed tickets.</p><div className="wpa-hero-stats"><strong>{closedRows.length}<small> closed tickets in view</small></strong><span>Live ticket and audit data</span></div></div><div className="wpa-hero-mark">◷</div></div>
    <div className="wpa-toolbar"><label><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search ticket, customer, shed or branch…"/></label><div className="wpa-view-switch"><button className={view==='bar'?'active':''} onClick={()=>setView('bar')}>▥ Bar Chart</button><button className={view==='pie'?'active':''} onClick={()=>setView('pie')}>◔ Pie Chart</button><button className={view==='table'?'active':''} onClick={()=>setView('table')}>▤ Table</button></div><button className="wpa-export" onClick={exportCsv}>↓ Export CSV</button></div>
    {error && <div className="notice">{error}</div>}
    <div className="wpa-rule"><b>Calculation rule</b><span>Only tickets with status Closed are included. Aging buckets are 0 to under 2 days, 2 to under 5 days, and 5 days or more. Tickets with missing stage dates are reported separately and are not silently counted as zero.</span></div>
    <div className="wpa-grid">{metricCards.map(card=><Chart key={card.key} title={card.title} subtitle={card.subtitle} rows={closedRows} metric={card.metric} view={view}/>)}</div>
    <div className="wpa-footnote">Closed tickets: {closedRows.length} · Other statuses are excluded from every chart and table. Stage dates are sourced from ticket fields and the first matching workflow audit event where available.</div>
  </section>
}
