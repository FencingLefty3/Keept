const $ = (id) => document.getElementById(id);
const dlg  = $('createMission')
const form = $('missionForm')
const editDlg = $('editMission')
const editForm = $('editForm')
const tabs = document.querySelectorAll('.tabs [role=tab]')
const KEY  = 'keept.missions'

//------------------ supabase -----------------//

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'
import { projectURL, ANON } from './config.js'

const sb = createClient(projectURL, ANON)
const authDlg = $('authDialog')
const authForm = $('authForm')
const authMsg = $('authMsg')

let user = null
let missions = []
let pendingEmail = null

async function sendCode(email) {
    const { error } = await sb.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin + location.pathname },
    })
    if (error) throw error
}

async function verifyCode(email, token) {
    const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' }) 
    if (error) throw error
}

let loadedFor = null

sb.auth.onAuthStateChange((_event, session) => {
    user = session?.user ?? null
    setTimeout(async () => {
        console.log('auth event', _event, user?.email)
        if (!user) {
            loadedFor = null
            missions = []
            render()
            return showLogin()
        }
        if (loadedFor === user.id) return
        loadedFor = user.id
        await migrateLocal()
        missions = await loadMissions()
        render()
    }, 0)
})

async function showLogin() {
    pendingEmail = null
    $('emailInput').hidden = false
    $('codeInput').hidden = true
    authForm.elements['code'].required = false
    authMsg.textContent = ''
    if (!authDlg.open) authDlg.showModal()
}

authForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = new FormData(authForm)
    try {
        if (!pendingEmail) {
            const email = f.get('email').trim().toLowerCase()
            await sendCode(email)
            pendingEmail = email
            $('emailInput').hidden = true
            $('codeInput').hidden = false
            authForm.elements['code'].required = true
            authForm.elements['code'].focus()
            authMsg.textContent = 'Code Sent'
        } else {
            await verifyCode(pendingEmail, f.get('code').trim())
            authDlg.close()
            authForm.reset()
            pendingEmail = null
        }
    } catch (err) {
        authMsg.textContent = err.message
    }
})

authDlg.addEventListener('cancel', (e) => { if (!user) e.preventDefault() })

//------------------ Account ------------------//

const emailForm = $('emailForm')
const emailMsg = $('emailMsg')

$('settings').addEventListener('click', () => {
    $('accountEmail').textContent = user?.email ?? ''
    emailForm.hidden = true
    emailMsg.textContent = ''
    $('accountDialog').showModal()
})

$('accountDialog').addEventListener('click', (e) => {
    if (e.target !== $('accountDialog')) return
    const r = $('accountDialog').getBoundingClientRect()
    const inside = e.clientX >= r.left && e.clientX <= r.right &&
                   e.clientY >= r.top  && e.clientY <= r.bottom
    if (!inside) $('accountDialog').close()
})

$('changeEmail').addEventListener('click', () => {
    emailForm.hidden = !emailForm.hidden
    if (!emailForm.hidden) emailForm.elements['newEmail'].focus()
})

emailForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    const newEmail = emailForm.elements['newEmail'].value.trim().toLowerCase()

    if (newEmail === user?.email) {
        emailMsg.textContent = 'New email cannot be the same as current.'
        return
    }
    
    const { error } = await sb.auth.updateUser(
        { email: newEmail },
        { emailRedirectTo: location.origin + location.pathname }
    )

    if (error) {
        emailMsg.textContent = error.message
        return
    }

    emailMsg.textContent = 'Confirmation email sent.'
    emailForm.reset()
    emailForm.hidden = true
})

$('logOut').addEventListener('click', async () => {
    $('accountDialog').close()
    await sb.auth.signOut()
})



//------------------ storage ------------------//
async function loadMissions() {
    const { data, error } = await sb.from('missions')
        .select('*')
        .order('position', { ascending: true, nullsFirst: false })
        .order('created_at')
    if (error) { console.error(error); return [] }
    return data
}
async function saveOrder() {
    missions.forEach((m, i) => { m.position = i })
    const { error } = await sb.from('missions').upsert(missions)
    if (error) console.error(error)
}
async function saveMission(m) {
    const { error } = await sb.from('missions').upsert(m)
    if (error) console.error(error)
}
async function deleteMission(id) {
    const { error } = await sb.from('missions').delete().eq('id', id)
    if (error) console.error(error)
}

async function migrateLocal() {
    let old = []
    try { old = JSON.parse(localStorage.getItem(KEY)) || [] } catch {}
    if (!old.length) return
    const rows = old.map(({ deatline, ...m }) => ({ ...m, deadline: m.deadline || deatline || null }))
    const { error } = await sb.from('missions').upsert(rows)
    if (!error) localStorage.removeItem(KEY)
}

//------------------ dialog -------------------//
function setType(t) {
    dlg.dataset.type = t
    tabs.forEach(b => b.setAttribute('aria-selected', b.dataset.type === t))
    dlg.querySelectorAll('.fullDiv').forEach(p => {
        const on = p.dataset.type === t
        p.querySelectorAll('input, select').forEach(el => el.disabled = !on)
    })
}
tabs.forEach(b => b.addEventListener('click', () => setType(b.dataset.type)))
//event listiners
$('addMission').addEventListener('click', () => {
    setType(dlg.dataset.type || 'goal')
    dlg.showModal()
})
$('cancelMission').addEventListener('click', () => dlg.close())

dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return
    const r = dlg.getBoundingClientRect()
    const inside = e.clientX >= r.left && e.clientX <= r.right &&
                   e.clientY >= r.top  && e.clientY <= r.bottom
    if (!inside) dlg.close()
})
dlg.addEventListener('close', () => form.reset())
//form
form.addEventListener('submit', (e) => {
    e.preventDefault()
    const f = new FormData(form)
    const type = dlg.dataset.type
    const title = f.get('title').trim()
    const m = {
        id: crypto.randomUUID(),
        type,
        position: missions.length,
        icon: (f.get('icon') || '').trim() || [...title][0] || '•',
        title,
        description: (f.get('description') || '').trim(),
    }
    if (type === 'goal') {
        m.target = Number(f.get('target')) || 1
        m.unit = (f.get('unit') || '').trim()
        m.deadline = (f.get('date') || '').trim() || null
        m.progress = 0
    } else {
        m.times = Number(f.get('times')) || 1
        m.unit = (f.get('unit') || '').trim()
        m.period = f.get('period')
        m.log = []
    }
    missions.push(m)
    saveMission(m)
    render()
    dlg.close()
})
                    
//------------------ streaks ------------------//

const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s) => {
    const [y, m, d] = s.split('-').map(Number)
    return new Date(y, m - 1, d)
}

function periodStart(period, d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    if (period === 'week')  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))  // Monday
    if (period === 'month') x.setDate(1)
    return x
}
function stepBack(period, start) {
    const x = new Date(start)
    if (period === 'day') x.setDate(x.getDate() - 1)
    else if (period === 'week') x.setDate(x.getDate() - 7)
    else x.setMonth(x.getMonth() - 1)
    return x
}
function streakInfo(m) {
    const counts = {}
    m.log.forEach(s => {
        const k = ymd(periodStart(m.period, parse(s)))
        counts[k] = (counts[k] || 0) + 1
    })
    let cur = periodStart(m.period, new Date())
    const now = counts[ymd(cur)] || 0
    if (now < m.times) cur = stepBack(m.period, cur) 
    let streak = 0
    while ((counts[ymd(cur)] || 0) >= m.times) {
        streak++
        cur = stepBack(m.period, cur)
    }
    return { now, streak, done: now >= m.times }
}

//------------------ rendering ----------------//

function h(tag, css, txt) {
    const el = document.createElement(tag)
    if (css) el.className = css
    if (txt !== undefined) el.textContent = txt
    return el
}
const HOLD_MS = 600

let lastAction = 0
const acted = () => { lastAction = Date.now() }

function holdButton(label, onDone) {
    const b = h('button', 'hold')
    const fill = h('span', 'holdFill')
    const text = h('span', 'holdText', label)
    b.append(fill, text)
    b.style.setProperty('--hold', HOLD_MS + 'ms')

    let t, finished = false
    const stop = () => {
        if (finished) return
        clearTimeout(t)
        b.classList.remove('holding')
    }
    const finish = () => {
        if (finished) return
        finished = true
        clearTimeout(t)
        b.classList.add('holding', 'done')
        navigator.vibrate?.(30)
        setTimeout(onDone, 250)
    }

    b.addEventListener('pointerdown', (e) => {
        if (finished) return
        e.preventDefault()
        b.setPointerCapture(e.pointerId)
        b.classList.add('holding')
        t = setTimeout(finish, HOLD_MS)
    })
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        b.addEventListener(ev, stop)
    }
    b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); finish() }
    })
    return b
}
function slideConfirm(label, onDone) {
    const track = h('div', 'slide')
    const fill = h('div', 'slideFill')
    const text = h('span', 'slideText', label)
    const knob = h('div', 'slideKnob')
    const arrow = h('div', 'icon-arrow-up')

    knob.append(arrow)
    track.append(fill, text, knob)
    track.setAttribute('role', 'button')
    track.setAttribute('aria-label', label)
    track.tabIndex = 0

    let startY = 0, max = 0, dragging = false, finished = false
    const measure = () => { max = track.clientHeight - knob.offsetHeight - 8 }

    const set = (y) => {
        y = Math.max(0, Math.min(max, y))
        const p = max ? y / max : 0
        knob.style.transform = `translateY(${-y}px)`
        fill.style.height = (y + knob.offsetHeight + 8) + 'px'
        text.style.opacity = 1 - p
        return p
    }
    const finish = () => {
        if (finished) return
        finished = true
        set(max)
        track.classList.add('done')
        arrow.className = 'icon-check'
        navigator.vibrate?.(40)
        setTimeout(onDone, 800)
    }

    knob.addEventListener('pointerdown', (e) => {
        if (finished) return
        e.preventDefault()
        measure()
        dragging = true
        startY = e.clientY
        knob.setPointerCapture(e.pointerId)
        track.classList.add('dragging')
    })
    knob.addEventListener('pointermove', (e) => {
        if (dragging) set(startY - e.clientY)
    })
    knob.addEventListener('pointerup', (e) => {
        if (!dragging) return
        dragging = false
        acted()
        track.classList.remove('dragging')
        if (set(startY - e.clientY) >= 0.9) finish()
        else set(0)
    })
    knob.addEventListener('pointercancel', () => {
        dragging = false
        track.classList.remove('dragging')
        set(0)
    })
    track.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); measure(); finish() }
    })

    return track
}

function makeDraggable(el, handle) {
    let pressed = false, dragging = false, downY = 0, startY = 0

    // stop the browser from scrolling, selecting or showing menus on the handle
    handle.style.touchAction = 'none'
    handle.style.userSelect = 'none'
    handle.style.webkitUserSelect = 'none'
    handle.style.webkitTouchCallout = 'none'
    for (const ev of ['contextmenu', 'dragstart', 'selectstart']) {
        handle.addEventListener(ev, (e) => e.preventDefault())
    }

    const center = (n) => {
        const b = n.getBoundingClientRect()
        return b.top + b.height / 2
    }

    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        handle.setPointerCapture(e.pointerId)
        pressed = true
        downY = startY = e.clientY
    })

    handle.addEventListener('pointermove', (e) => {
        if (!pressed) return
        if (!dragging) {
            if (Math.abs(e.clientY - downY) < 6) return   // still just a tap
            dragging = true
            el.classList.add('dragging')
            navigator.vibrate?.(20)
        }

        el.style.translate = `0 ${e.clientY - startY}px`

        const r = el.getBoundingClientRect()
        const mid = r.top + r.height / 2
        const prev = el.previousElementSibling
        const next = el.nextElementSibling

        if (prev && mid < center(prev)) el.after(prev)
        else if (next && mid > center(next)) el.before(next)
        else return

        // the slot changed: keep the card under your finger
        el.style.translate = ''
        const offset = r.top - el.getBoundingClientRect().top
        startY = e.clientY - offset
        el.style.translate = `0 ${offset}px`
    })

    const end = () => {
        if (!pressed) return
        pressed = false
        if (!dragging) return          // plain tap: let the click open the edit dialog
        dragging = false
        acted()
        el.classList.remove('dragging')
        el.style.translate = ''

        const order = [...el.parentNode.children].map(c => c.dataset.id)
        missions.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
        saveOrder()
    }
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        handle.addEventListener(ev, end)
    }
}

function card(m) {
    const el = h('div', 'mission')
    el.dataset.id = m.id
    const body = h('div', 'mBody')
    const icon = h('span', 'mIcon', m.icon)
    el.append(icon, body)
    makeDraggable(el, icon)
    body.append(h('strong', 'mTitle', m.title))

    const details = h('li', 'mDetails')
    if (m.description) {
        details.append(h('p', 'mDesc', m.description))
        details.append(h('p', 'mSeparator', '•'))
    }

    let pct, status, done
    if (m.type === 'goal') {
        pct = Math.min(100, (m.progress / m.target) * 100)
        status = `${m.progress} / ${m.target} ${m.unit}`.trim()
        done = m.progress >= m.target
    } else {
        const s = streakInfo(m)
        pct = Math.min(100, (s.now / m.times) * 100)
        done = s.done
        const periodLabel = m.period === 'day' ? 'today' : `this ${m.period}`
        status = `${s.now} of ${m.times} ${periodLabel} • streak ${s.streak}`
    }
    details.append(h('p', 'mStat', status))
    body.append(details)

    const bar = h('div', 'bar')
    const fill = h('i')
    fill.style.width = pct + '%'
    bar.append(fill)
    body.append(bar)

    el.classList.toggle('done', done)

    el.addEventListener('click', (e) => {
        if (Date.now() - lastAction < 500) return
        if (e.target.closest('.hold, .slide, .addBox')) return
        openEditModal(m)
    })

    if (!done) {
        if (m.type === 'streak') {
            el.append(slideConfirm('Confirm', () => {
                acted()
                m.log.push(ymd(new Date()))
                saveMission(m)
                render()
            }))
        } else {
            const addBox = h('div', 'addBox')
            const amount = h('input', 'addAmount')
            amount.type = 'number'
            amount.inputMode = 'decimal'
            amount.min = '0'
            amount.step = 'any'
            amount.value = '1'
            amount.setAttribute('aria-label', `Amount${m.unit ? ` (${m.unit})` : ''}`)

            const add = () => {
                const n = Number(amount.value)
                if (!(n > 0)) { amount.focus(); return }
                acted()
                m.progress = Math.round((m.progress + n) * 100) / 100
                saveMission(m)
                render()
            }

            amount.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); add() }
            })

            addBox.append(amount, holdButton('Hold to Add', add))
            el.append(addBox)
        }
    }

    return el
}

function render() {
    const box = $('missionContainer')
    box.replaceChildren(...missions.map(card))
}
//---------------- Edit ------------//

function openEditModal(m) {
    editDlg.dataset.id = m.id
    editDlg.dataset.type = m.type

    let activeDiv
    editDlg.querySelectorAll('.fullDiv').forEach(div => {
        const isMatch = div.dataset.type === m.type
        div.querySelectorAll('input, select').forEach(el => el.disabled = !isMatch)
        if (isMatch) activeDiv = div
    })

    if (!activeDiv) throw new Error(`No edit form panel for mission type "${m.type}"`)

    activeDiv.querySelector('[name="title"]').value = m.title
    activeDiv.querySelector('[name="icon"]').value = m.icon
    activeDiv.querySelector('[name="description"]').value = m.description || ''

    if (m.type === 'goal') {
        activeDiv.querySelector('[name="target"]').value = m.target
        activeDiv.querySelector('[name="unit"]').value = m.unit || ''
        activeDiv.querySelector('[name="date"]').value = m.deadline || ''
    } else {
        activeDiv.querySelector('[name="times"]').value = m.times
        activeDiv.querySelector('[name="unit"]').value = m.unit || ''
        activeDiv.querySelector('[name="period"]').value = m.period
    }

    editDlg.showModal()
}

editForm.addEventListener('submit', (e) => {
    e.preventDefault()
    const m = missions.find(mission => mission.id === editDlg.dataset.id)
    if (!m) throw new Error(`No mission found with id "${editDlg.dataset.id}"`)

    const activeDiv = editDlg.querySelector(`.fullDiv[data-type="${m.type}"]`)
    if (!activeDiv) throw new Error(`No edit form panel for mission type "${m.type}"`)

    const value = (name) => activeDiv.querySelector(`[name="${name}"]`).value
    m.title = value('title').trim()
    m.icon = value('icon').trim() || [...m.title][0] || '•'
    m.description = value('description').trim()

    if (m.type === 'goal') {
        m.target = Number(value('target')) || 1
        m.unit = value('unit').trim()
        m.deadline = value('date') || null
    } else {
        m.times = Number(value('times')) || 1
        m.unit = value('unit').trim()
        m.period = value('period')
    }

    saveMission(m)
    render()
    editDlg.close()
})

$('cancelEdit').addEventListener('click', () => editDlg.close())
$('deleteMission').addEventListener('click', () => {
    if (!confirm('Delete this mission?')) return
    const id = editDlg.dataset.id
    missions = missions.filter(m => m.id !== id)
    deleteMission(id)
    render()
    editDlg.close()
})
editDlg.addEventListener('click', (e) => {
    if (e.target !== editDlg) return
    const r = editDlg.getBoundingClientRect()
    const inside = e.clientX >= r.left && e.clientX <= r.right &&
                   e.clientY >= r.top  && e.clientY <= r.bottom
    if (!inside) editDlg.close()
})
editDlg.addEventListener('close', () => editForm.reset())

setType('goal')
render()