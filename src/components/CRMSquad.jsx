import { useEffect, useMemo, useRef, useState } from 'react'
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { db, storage } from '../firebase.js'
import { useAuth } from '../auth.jsx'
import './crm-squad.css'

const TAGS = ['Portal Developer', 'LND Head', 'CRM Head', 'CRM Team', 'PDI Team', 'Warehousing Team', 'Logistics Team', 'Administrator', 'Operations', 'Other']
const EMPTY = { name: '', tag: 'CRM Team', department: '', phone: '', email: '', location: '', notes: '', photoURL: '', photoPath: '' }
const clean = value => String(value || '').trim()
const memberOrder = member => Number.isFinite(Number(member.positionOrder)) && clean(member.positionOrder) !== '' ? Number(member.positionOrder) : Number.MAX_SAFE_INTEGER
const initials = name => clean(name).split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || 'TM'

function SquadCard({ member }) {
  return <article className="squad-card" tabIndex={0} aria-label={`CRM Squad profile for ${member.name}. Hover to reveal contact details.`}>
    <span className="squad-card-inner">
      <span className="squad-card-face squad-card-front">
        <span className="squad-photo-wrap">{member.photoURL ? <img src={member.photoURL} alt={member.name} loading="lazy"/> : <span className="squad-photo-fallback">{initials(member.name)}</span>}<span className="squad-photo-glow"/></span>
        <span className="squad-card-front-copy"><strong>{member.name}</strong><span className="squad-tag">{member.tag || 'CRM Team'}</span>{member.department && <small>{member.department}</small>}{member.notes && <span className="squad-member-about">{member.notes}</span>}</span>
        <span className="squad-flip-hint"><span>↻</span> Hover to view contact</span>
      </span>
      <span className="squad-card-face squad-card-back">
        <span className="squad-back-orb">✦</span><span className="squad-back-eyebrow">TEAM PROFILE</span><strong>{member.name}</strong><span className="squad-back-tag">{member.tag || 'CRM Team'}</span>
        <span className="squad-contact-list">
          {member.department && <span><small>DEPARTMENT</small><b>{member.department}</b></span>}
          {member.notes && <span className="squad-contact-about"><small>ABOUT</small><b>{member.notes}</b></span>}
          {member.phone && <span><small>PHONE</small><b>{member.phone}</b></span>}
          {member.email && <span><small>EMAIL</small><b>{member.email}</b></span>}
          {member.location && <span><small>LOCATION</small><b>{member.location}</b></span>}
          {!member.phone && !member.email && !member.location && !member.notes && !member.department && <span><small>PROFILE</small><b>More information will be added soon.</b></span>}
        </span>
        <span className="squad-flip-hint"><span>↻</span> Move away to return</span>
      </span>
    </span>
  </article>
}

function SquadIntroduction({ members, onClose }) {
  const [activeIndex, setActiveIndex] = useState(-1)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return undefined
    const timer = window.setTimeout(() => {
      setActiveIndex(current => current < members.length - 1 ? current + 1 : -1)
      if (activeIndex >= members.length - 1) onClose()
    }, activeIndex === -1 ? 2600 : 5200)
    return () => window.clearTimeout(timer)
  }, [activeIndex, paused, members.length, onClose])
  const current = members[activeIndex]
  const move = direction => setActiveIndex(index => Math.max(-1, Math.min(members.length - 1, index + direction)))
  return <div className="squad-intro-overlay" role="dialog" aria-modal="true" aria-label="CRM Squad introduction">
    <div className="squad-intro-backdrop"/><div className="squad-intro-stars" aria-hidden="true"/>
    <button className="squad-intro-close" type="button" onClick={onClose} aria-label="Close introduction">×</button>
    {activeIndex === -1 ? <div className="squad-intro-opening" key="opening">
      <span className="squad-intro-kicker">PRESENTING THE PEOPLE BEHIND THE OPERATION</span>
      <div className="squad-intro-emblem">CRM<span>✦</span></div>
      <h2>THE SQUAD</h2><p>One team. Many strengths. One shared mission.</p>
      <span className="squad-intro-line"/>
      <small>CRM SAIDHARA • TEAM INTRODUCTION</small>
    </div> : <div className="squad-intro-member" key={current.id}>
      <div className="squad-intro-photo-frame">{current.photoURL ? <img src={current.photoURL} alt={current.name}/> : <span>{initials(current.name)}</span>}<i/></div>
      <div className="squad-intro-copy"><span className="squad-intro-kicker">MEET THE TEAM • {String(activeIndex + 1).padStart(2,'0')} / {String(members.length).padStart(2,'0')}</span>
        <h2>{current.name}</h2><span className="squad-intro-role">{current.tag || 'CRM Team'}</span>
        {current.department && <p className="squad-intro-department">{current.department}</p>}
        {current.notes && <p className="squad-intro-about">{current.notes}</p>}
        <div className="squad-intro-details">{current.location && <span><small>LOCATION</small>{current.location}</span>}{current.phone && <span><small>CONTACT</small>{current.phone}</span>}{current.email && <span><small>EMAIL</small>{current.email}</span>}</div>
      </div>
    </div>}
    <div className="squad-intro-footer"><div className="squad-intro-progress">{members.map((member,index)=><button key={member.id} type="button" aria-label={`Show ${member.name}`} className={index===activeIndex?'active':index<activeIndex?'done':''} onClick={()=>setActiveIndex(index)}/>)}</div>
      <div className="squad-intro-controls"><button type="button" onClick={()=>move(-1)} disabled={activeIndex<=-1}>← Previous</button><button type="button" onClick={()=>setPaused(value=>!value)}>{paused?'▶ Resume':'Ⅱ Pause'}</button><button type="button" onClick={()=>activeIndex>=members.length-1?onClose():move(1)}>{activeIndex>=members.length-1?'Finish':'Next →'}</button></div>
    </div>
  </div>
}

export default function CRMSquad({ adminMode = false }) {
  const { profile, hasRole } = useAuth()
  const isAdmin = hasRole?.('admin') === true
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [cropZoom, setCropZoom] = useState(1)
  const [cropX, setCropX] = useState(50)
  const [cropY, setCropY] = useState(50)
  const [cropImageSize, setCropImageSize] = useState({ width: 0, height: 0 })
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState(0)
  const [introOpen, setIntroOpen] = useState(false)
  const photoInput = useRef(null)
  const photoPreview = useMemo(() => photo ? URL.createObjectURL(photo) : '', [photo])
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview) }, [photoPreview])

  useEffect(() => {
    if (!db) { setError('Firebase is not configured.'); setLoading(false); return undefined }
    const stop = onSnapshot(collection(db, 'crmSquad'), snapshot => {
      const rows = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      rows.sort((a, b) => memberOrder(a) - memberOrder(b) || clean(a.name).localeCompare(clean(b.name)))
      setMembers(rows); setLoading(false); setError('')
    }, err => { console.error('CRM Squad subscription failed:', err); setError(err.message || 'Unable to load CRM Squad.'); setLoading(false) })
    return stop
  }, [])

  const visibleMembers = useMemo(() => members.filter(member => member.visible === true), [members])
  const shownMembers = adminMode && isAdmin ? members : visibleMembers
  const resetForm = () => { setForm(EMPTY); setPhoto(null); setCropZoom(1); setCropX(50); setCropY(50); setCropImageSize({ width: 0, height: 0 }); setEditing(null); setProgress(0); if (photoInput.current) photoInput.current.value = '' }

  const startEdit = member => {
    setEditing(member.id); setForm({ ...EMPTY, ...member, positionOrder: member.positionOrder ?? '' }); setPhoto(null); setCropZoom(1); setCropX(50); setCropY(50); setCropImageSize({ width: 0, height: 0 }); setProgress(0)
    if (photoInput.current) photoInput.current.value = ''
    setNotice(''); setError('')
  }

  const uploadPhoto = file => new Promise((resolve, reject) => {
    if (!storage || !profile?.uid) { reject(new Error('Firebase Storage is unavailable.')); return }
    if (!file.type.startsWith('image/')) { reject(new Error('Choose an image file.')); return }
    if (file.size > 5 * 1024 * 1024) { reject(new Error('Photo must be 5 MB or smaller.')); return }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80)
    const path = `crm-squad/${profile.uid}/${Date.now()}-${safeName}`
    const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type })
    task.on('state_changed', snapshot => setProgress(Math.round(snapshot.bytesTransferred / snapshot.totalBytes * 100)), reject, async () => {
      try { resolve({ photoURL: await getDownloadURL(task.snapshot.ref), photoPath: path }) } catch (err) { reject(err) }
    })
  })

  const prepareCroppedPhoto = async file => {
    if (!file) return null
    const bitmap = await createImageBitmap(file)
    const side = Math.min(bitmap.width, bitmap.height) / cropZoom
    const maxX = bitmap.width - side, maxY = bitmap.height - side
    const sx = Math.max(0, Math.min(maxX, maxX * cropX / 100))
    const sy = Math.max(0, Math.min(maxY, maxY * cropY / 100))
    const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 900
    const context = canvas.getContext('2d')
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, 900, 900); bitmap.close?.()
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9))
    if (!blob) throw new Error('Could not process the cropped photo.')
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-cropped.jpg`, { type: 'image/jpeg' })
  }

  const saveMember = async event => {
    event.preventDefault()
    if (!isAdmin || saving) return
    if (!clean(form.name)) { setError('Enter the team member name.'); return }
    if (!editing && !photo) { setError('Please upload a team member photo.'); return }
    setSaving(true); setError(''); setNotice('')
    let uploaded = null
    try {
      if (photo) uploaded = await uploadPhoto(await prepareCroppedPhoto(photo))
      const payload = {
        name: clean(form.name), tag: clean(form.tag) || 'CRM Team', department: clean(form.department),
        phone: clean(form.phone), email: clean(form.email), location: clean(form.location), notes: clean(form.notes),
        positionOrder: clean(form.positionOrder) === '' ? null : Math.max(1, Math.floor(Number(form.positionOrder))),
        ...(uploaded || {}), updatedAt: serverTimestamp(), updatedBy: profile?.uid || ''
      }
      if (editing) await updateDoc(doc(db, 'crmSquad', editing), payload)
      else await addDoc(collection(db, 'crmSquad'), { ...payload, visible: false, createdAt: serverTimestamp(), createdBy: profile?.uid || '' })
      if (uploaded && editing && form.photoPath && form.photoPath !== uploaded.photoPath) {
        try { await deleteObject(ref(storage, form.photoPath)) } catch (cleanupError) { console.warn('Old CRM Squad photo cleanup skipped:', cleanupError) }
      }
      setNotice(editing ? 'Team member updated.' : 'Team member added as hidden. Use Show to publish them to the roster.')
      resetForm()
    } catch (err) {
      console.error('CRM Squad save failed:', err)
      if (uploaded?.photoPath) { try { await deleteObject(ref(storage, uploaded.photoPath)) } catch {} }
      setError(err?.code === 'storage/unauthorized' || err?.code === 'permission-denied' ? 'Firebase denied this change. Confirm that the latest Firestore and Storage rules are deployed and your account is an Admin.' : err?.message || 'Unable to save team member.')
    } finally { setSaving(false); setProgress(0) }
  }

  const toggleVisibility = async member => {
    if (!isAdmin) return
    try {
      await updateDoc(doc(db, 'crmSquad', member.id), { visible: member.visible !== true, updatedAt: serverTimestamp(), updatedBy: profile?.uid || '' })
      setNotice(member.visible === true ? `${member.name} is now hidden from the roster.` : `${member.name} is now visible to portal users.`)
      setError('')
    } catch (err) { setError(err?.message || 'Unable to change roster visibility.') }
  }

  const removeMember = async member => {
    if (!isAdmin || !window.confirm(`Remove ${member.name} from CRM Squad? This cannot be undone.`)) return
    try {
      await deleteDoc(doc(db, 'crmSquad', member.id))
      if (member.photoPath && storage) { try { await deleteObject(ref(storage, member.photoPath)) } catch (cleanupError) { console.warn('CRM Squad photo cleanup skipped:', cleanupError) } }
      if (editing === member.id) resetForm()
      setNotice(`${member.name} removed from CRM Squad.`); setError('')
    } catch (err) { setError(err?.message || 'Unable to remove team member.') }
  }

  return <section className={`crm-squad-page ${adminMode ? 'crm-squad-admin' : ''}`}>
    <header className="squad-hero"><div><span className="squad-eyebrow">{adminMode ? 'ADMIN CONTROL • TEAM DIRECTORY' : 'PEOPLE BEHIND THE OPERATION'}</span><h2>{adminMode ? 'CRM Squad Manager' : 'Meet the CRM Squad'}</h2><p>{adminMode ? 'Create the team directory, maintain member details and control who is visible across the portal.' : 'The people powering CRM SAIDHARA. Hover over a card to reveal the member’s contact profile.'}</p></div><div className="squad-hero-actions"><div className="squad-hero-stat"><strong>{adminMode && isAdmin ? members.length : visibleMembers.length}</strong><span>{adminMode && isAdmin ? 'TOTAL MEMBERS' : 'PUBLISHED MEMBERS'}</span></div>{visibleMembers.length > 0 && <button type="button" className="squad-introduce-button" onClick={()=>setIntroOpen(true)}><span>▶</span> Introduce Squad</button>}</div></header>
    {adminMode && isAdmin && <section className="squad-admin-panel">
      <div className="squad-section-heading"><div><span className="squad-eyebrow">DIRECTORY MANAGEMENT</span><h3>{editing ? 'Edit team member' : 'Add team member'}</h3></div>{editing && <button type="button" className="squad-secondary" onClick={resetForm}>Cancel edit</button>}</div>
      <form className="squad-form" onSubmit={saveMember}>
        <label className="squad-photo-field"><span className="squad-photo-preview">{photo ? <img src={photoPreview} alt="Selected preview"/> : form.photoURL ? <img src={form.photoURL} alt="Current team member"/> : <span>＋</span>}</span><span><b>Profile photograph</b><small>JPG, PNG or WEBP · Maximum 5 MB {editing ? '· Optional when editing' : ''}</small><input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {setPhoto(event.target.files?.[0] || null);setCropZoom(1);setCropX(50);setCropY(50);setCropImageSize({ width: 0, height: 0 })}} required={!editing}/></span></label>
        {photo && <div className="squad-crop-editor"><div className="squad-crop-preview"><img src={photoPreview} alt="Photo crop preview" onLoad={event => setCropImageSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={cropImageSize.width && cropImageSize.height ? (() => { const side = Math.min(cropImageSize.width, cropImageSize.height) / cropZoom; const maxX = cropImageSize.width - side; const maxY = cropImageSize.height - side; const sx = maxX * cropX / 100; const sy = maxY * cropY / 100; return { position: 'absolute', maxWidth: 'none', width: `${cropImageSize.width / side * 100}%`, height: `${cropImageSize.height / side * 100}%`, left: `${-sx / side * 100}%`, top: `${-sy / side * 100}%`, objectFit: 'fill' } })() : { width: '100%', height: '100%', objectFit: 'cover' }}/></div><div className="squad-crop-controls"><b>Adjust profile photo</b><small>The preview now matches the exact square crop that will be uploaded. Fine-tune zoom and framing before saving.</small><label>Zoom <input type="range" min="1" max="3" step="0.05" value={cropZoom} onChange={event=>setCropZoom(Number(event.target.value))}/></label><label>Horizontal position <input type="range" min="0" max="100" value={cropX} onChange={event=>setCropX(Number(event.target.value))}/></label><label>Vertical position <input type="range" min="0" max="100" value={cropY} onChange={event=>setCropY(Number(event.target.value))}/></label><button type="button" className="squad-secondary" onClick={()=>{setCropZoom(1);setCropX(50);setCropY(50)}}>Reset crop</button></div></div>}
        <label>Full name<input value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="Enter full name" required maxLength={90}/></label>
        <label>Working tag<select value={TAGS.includes(form.tag) ? form.tag : 'Other'} onChange={event => setForm(current => ({ ...current, tag: event.target.value === 'Other' ? (TAGS.includes(current.tag) && current.tag !== 'Other' ? 'Other' : current.tag) : event.target.value }))}>{TAGS.map(tag => <option key={tag}>{tag}</option>)}</select></label>
        {(form.tag === 'Other' || !TAGS.includes(form.tag)) && <label>Custom working tag<input value={form.tag === 'Other' ? '' : form.tag} onChange={event => setForm(current => ({ ...current, tag: event.target.value }))} placeholder="Enter custom role / designation" maxLength={70}/></label>}
        <label>Roster position number<input type="number" min="1" step="1" value={form.positionOrder ?? ''} onChange={event => setForm(current => ({ ...current, positionOrder: event.target.value }))} placeholder="e.g. 1, 3, 4 (lower appears first)"/><small>Use any positive number. Gaps are allowed; smaller numbers appear earlier.</small></label>
        <label>Department / Team<input value={form.department} onChange={event => setForm(current => ({ ...current, department: event.target.value }))} placeholder="e.g. LND / Saidhara" maxLength={80}/></label>
        <label>Contact number<input type="tel" value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} placeholder="+91…" maxLength={25}/></label>
        <label>Email address<input type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} placeholder="name@company.com" maxLength={120}/></label>
        <label>Location<input value={form.location} onChange={event => setForm(current => ({ ...current, location: event.target.value }))} placeholder="Office / Plant / Location" maxLength={100}/></label>
        <label className="squad-wide-field">Additional information<textarea value={form.notes} onChange={event => setForm(current => ({ ...current, notes: event.target.value }))} placeholder="Short role description or other optional details" rows={3} maxLength={500}/></label>
        {saving && photo && <div className="squad-upload-progress"><span>Uploading photo… {progress}%</span><i><b style={{ width: `${progress}%` }}/></i></div>}
        <div className="squad-form-actions"><button className="squad-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add team member'}</button></div>
      </form>
    </section>}
    {notice && <div className="squad-message success" role="status">{notice}</div>}
    {error && <div className="squad-message error" role="alert">{error}</div>}
    {loading ? <div className="squad-empty">Loading CRM Squad…</div> : shownMembers.length ? <div className="squad-grid">{shownMembers.map(member => <div className="squad-member-wrap" key={member.id}><SquadCard member={member}/>{adminMode && isAdmin && <div className="squad-member-actions"><span className={member.visible ? 'squad-state published' : 'squad-state hidden'}>{member.visible ? 'VISIBLE TO PORTAL' : 'HIDDEN'}</span><button type="button" onClick={() => toggleVisibility(member)}>{member.visible ? 'Hide' : 'Show'}</button><button type="button" onClick={() => startEdit(member)}>Edit</button><button type="button" className="danger" onClick={() => removeMember(member)}>Remove</button></div>}</div>)}</div> : <div className="squad-empty"><span>✦</span><strong>{adminMode && isAdmin ? 'Your CRM Squad directory is ready' : 'The CRM Squad roster is being prepared'}</strong><p>{adminMode && isAdmin ? 'Add your first team member above. New members start hidden until you choose Show.' : 'No team members have been published yet.'}</p></div>}
    {adminMode && !isAdmin && <div className="squad-message error">Administrator permission is required to manage the CRM Squad.</div>}
    {introOpen && visibleMembers.length > 0 && <SquadIntroduction members={visibleMembers} onClose={()=>setIntroOpen(false)}/>}
  </section>
}
