/* global document, sessionStorage, fetch, window, TextDecoder, FormData, AbortController */
const $ = (selector) => document.querySelector(selector)
const messages = $('#messages')
const form = $('#chat-form')
const input = $('#chat-input')
const profileDialog = $('#profile-dialog')
let profile = null
let approval = null
let activeOrder = null
let polling = false
let accountMode = 'signup'
let traceRows = []

function authHeaders(extra = {}) {
  const token = sessionStorage.getItem('twiggy-demo-token')
  return { ...extra, ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

async function request(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options, headers: authHeaders(options.headers ?? {}) })
  if (!response.ok) {
    let reason = `That didn’t work (${response.status}).`
    try { reason = (await response.json()).message ?? reason } catch { /* keep the safe status message */ }
    if (response.status === 401) reason = 'Your table session has ended. Start a fresh demo or sign in again.'
    throw new Error(reason)
  }
  if (response.status === 204) return null
  if (path === '/api/chat') return response
  return response.json()
}

function addMessage(text, kind = 'genie') {
  const node = document.createElement('div')
  node.className = `message ${kind}`
  node.textContent = text
  messages.append(node)
  messages.scrollTop = messages.scrollHeight
  return node
}

function money(value) {
  const amount = Number(value)
  return `₹${Number.isFinite(amount) ? amount.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—'}`
}

function hidePreview() { $('#preview').classList.add('hidden'); $('#preview').replaceChildren() }

function renderPreview(data) {
  const panel = $('#preview')
  panel.replaceChildren()
  const copy = document.createElement('div')
  const total = data.total ?? data.total_rupees ?? data.amount
  const heading = document.createElement('strong')
  heading.textContent = 'A fresh look at your order'
  const detail = document.createElement('span')
  const units=data.lines.reduce((n,l)=>n+l.quantity,0)
  detail.textContent = `${units} ${units===1?'item':'items'} · ${total == null ? 'Review the details with Genie' : money(total)}${data.eta_minutes ? ` · about ${data.eta_minutes} min` : ''}`
  copy.append(heading, detail)
  panel.append(copy)
  const yes = document.createElement('button')
  yes.type = 'button'; yes.className = 'button-primary'; yes.textContent = data.challenge ? 'Yes, approve this amount' : 'Yes, confirm'
  yes.addEventListener('click', () => sendChat('yes'))
  panel.append(yes)
  panel.classList.remove('hidden')
}

function renderOptions(options = []) {
  const root = $('#options')
  root.replaceChildren()
  for (const option of options) {
    const button = document.createElement('button')
    button.type = 'button'; button.className = 'option'
    button.textContent = `${option.name} · ${money(option.price)} · ${option.eta_minutes} min`
    button.addEventListener('click', () => sendChat(`add ${option.dish_id}`))
    root.append(button)
  }
  root.classList.toggle('hidden', !options.length)
}

function renderCart(cart) {
  const root = $('#cart-lines')
  root.replaceChildren()
  const lines = cart?.lines ?? cart?.items ?? []
  const count = lines.reduce((sum, line) => sum + Number(line.quantity ?? 1), 0)
  $('#basket-count').textContent = String(count)
  $('#cart-total').textContent = money(cart?.total ?? cart?.subtotal ?? cart?.total_rupees ?? 0)
  if (!lines.length) {
    const empty = document.createElement('div'); empty.className = 'basket-empty'
    const plate = document.createElement('span'); plate.className = 'empty-plate'; plate.setAttribute('aria-hidden', 'true'); plate.textContent = '○'
    const title = document.createElement('p'); title.textContent = 'Your basket is empty.'
    const note = document.createElement('span'); note.textContent = 'Ask Genie to find your first bite.'
    empty.append(plate, title, note); root.append(empty); return
  }
  for (const line of lines) {
    const row = document.createElement('div'); row.className = 'cart-item'
    const name = document.createElement('span'); name.className = 'cart-item-name'; name.textContent = line.name ?? line.dish_name ?? line.dish_id
    const price = document.createElement('span'); price.className = 'cart-item-meta'; price.textContent = money(line.line_total ?? Number(line.price ?? 0) * Number(line.quantity ?? 1))
    const detail = document.createElement('span'); detail.className = 'cart-item-meta'; detail.textContent = `${cart.restaurant ?? ''}${cart.eta_minutes ? ` · ${cart.eta_minutes} min` : ''}`
    const controls = document.createElement('div'); controls.className = 'cart-controls'
    const less = document.createElement('button'); less.type = 'button'; less.setAttribute('aria-label', `Reduce ${name.textContent} quantity`); less.textContent = '−'
    less.addEventListener('click', () => sendChat(line.quantity > 1 ? `set ${line.dish_id} to ${line.quantity - 1}` : `remove ${line.dish_id}`))
    const quantity = document.createElement('span'); quantity.textContent = String(line.quantity ?? 1)
    const more = document.createElement('button'); more.type = 'button'; more.setAttribute('aria-label', `Increase ${name.textContent} quantity`); more.textContent = '+'
    more.addEventListener('click', () => sendChat(`set ${line.dish_id} to ${Number(line.quantity ?? 1) + 1}`))
    controls.append(less, quantity, more); row.append(name, price, detail, controls); root.append(row)
  }
}

function updateTrace(name, detail) {
  const text = [name, detail].filter(Boolean).join(' · ')
  if (text && name !== 'Genie is thinking') traceRows.push(text)
  const root = $('#trace')
  root.replaceChildren()
  if (name === 'Genie is thinking' && !traceRows.length) {
    const dot = document.createElement('span'); dot.className = 'trace-dot'
    const label = document.createElement('span'); label.textContent = name
    root.append(dot, label)
  } else {
    for (const row of traceRows) {
      const line = document.createElement('span'); line.className = 'trace-entry'; line.textContent = row; root.append(line)
    }
  }
  root.classList.toggle('hidden', !text && !traceRows.length)
}

async function refreshCart() {
  try { renderCart(await request('/api/cart')) } catch (error) { addMessage(error.message, 'notice') }
}

async function pollOrder(id) {
  if (polling || activeOrder!==id) return
  polling = true
  try {
    const order = await request(`/api/orders/${encodeURIComponent(id)}`)
    if(activeOrder!==id)return
    const status = $('#order-status'); status.replaceChildren()
    const title = document.createElement('strong'); title.textContent = `Order ${order.status?.toLowerCase().replaceAll('_', ' ') ?? 'in progress'}`
    const detail = document.createElement('span'); detail.textContent = `Order ${order.order_id ?? order.id ?? id}`
    status.append(title, detail); status.classList.remove('hidden')
    if (['DELIVERED', 'CANCELLED'].includes(order.status)) { activeOrder = null; return }
    if (activeOrder === id) window.setTimeout(() => pollOrder(id), 5000)
  } catch (error) { addMessage(error.message, 'notice') } finally { polling = false }
}

let stream
async function followOrder(id) {
  stream?.abort()
  stream = new AbortController()
  const { signal } = stream
  try {
    const response = await fetch('/api/orders/'+encodeURIComponent(id)+'/events', {headers:authHeaders(),signal})
    if (!response.ok) throw Error('Tracking unavailable')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let pending = ''
    while (!signal.aborted && activeOrder === id) {
      const {value,done} = await reader.read()
      if (done) break
      pending += decoder.decode(value,{stream:true})
      const lines = pending.split('\n')
      pending = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data: ') || signal.aborted) continue
        const event = JSON.parse(line.slice(6))
        const label = 'Order ' + event.status.toLowerCase().replaceAll('_',' ')
        $('#order-status').textContent=label
        addMessage(label,'notice')
        if (['CANCELLED','DELIVERED'].includes(event.status)) activeOrder=null
      }
    }
  } catch { /* disconnected streams fall back to the owner-scoped status route */ }
  if (!signal.aborted && activeOrder===id) await pollOrder(id)
}

async function handleDone(done) {
  approval = typeof done.approval === 'string' ? done.approval : null
  if (done.cart) renderCart(done.cart)
  else await refreshCart()
  if (done.preview && typeof done.preview === 'object') renderPreview(done.preview)
  else if (done.preview === true) renderPreview({...done.cart, challenge:done.outcome==='challenge'})
  else hidePreview()
  renderOptions(done.options ?? [])
  const order = done.order ?? done.outcome?.order
  if (order?.order_id || order?.id) {
    activeOrder = order.order_id ?? order.id
    $('#order-status').classList.remove('hidden')
    void followOrder(activeOrder)
  }
  if (done.outcome?.challenge) {
    const challenge = done.outcome.challenge
    addMessage(typeof challenge === 'string' ? challenge : challenge.message ?? 'A second confirmation is needed before this order can proceed.')
  }
}

async function sendChat(text) {
  if (!text.trim() || input.disabled) return
  if (!profile) { profileDialog.showModal(); return }
  traceRows = []
  hidePreview(); renderOptions([]); addMessage(text, 'you')
  input.value = ''; input.disabled = true; form.querySelector('button').disabled = true
  updateTrace('Genie is thinking', '')
  try {
    const response = await request('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify({ text, ...(approval ? { approval } : {}) }) })
    approval = null
    if (!response.body) throw new Error('Genie’s reply stream was empty. Please try again.')
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let reply = null; let doneData = null
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
      const rows = buffer.split('\n'); buffer = rows.pop() ?? ''
      for (const row of rows) {
        if (!row.trim()) continue
        let event
        try { event = JSON.parse(row) } catch { continue }
        if (event.type === 'tool') updateTrace(event.name, event.detail)
        else if (event.type === 'delta') {
          if (!reply) { reply = addMessage('', 'genie'); updateTrace('', '') }
          reply.textContent += event.text ?? ''; messages.scrollTop = messages.scrollHeight
        } else if (event.type === 'done') doneData = event
        else if (event.type === 'error') throw new Error(event.message ?? 'Genie couldn’t finish that request.')
      }
      if (done) break
    }
    if (buffer.trim()) { try { const event = JSON.parse(buffer); if (event.type === 'done') doneData = event; else if (event.type === 'delta') { if (!reply) reply = addMessage('', 'genie'); reply.textContent += event.text ?? '' } } catch { /* stream may close on an incomplete final line */ } }
    updateTrace('', '')
    if (doneData) await handleDone(doneData)
    if (!reply && !doneData) throw new Error('Genie’s reply ended before the order status arrived.')
  } catch (error) {
    approval = null; updateTrace('', ''); addMessage(error.message || 'Genie is having a moment. Please try again.', 'notice'); await refreshCart()
  } finally { input.disabled = false; form.querySelector('button').disabled = false; input.focus() }
}

form.addEventListener('submit', event => { event.preventDefault(); sendChat(input.value) })

function fillProfile(value) {
  if (!value) return
  profile = value; document.querySelector('.eyebrow span:last-child').textContent=value.city.toUpperCase()
  $('.open-note').textContent=value.city+' · '+value.diet
  $('#account-submit').textContent='Save preferences'
  $('#demo-start').hidden=true
  for (const key of ['city', 'diet', 'budget', 'address']) if (value[key] != null && $('#profile-form').elements[key]) $('#profile-form').elements[key].value = value[key]
  $('#profile-form').elements.allergens.value = Array.isArray(value.allergens) ? value.allergens.join(', ') : ''
}

function profilePayload(formElement, includeAddress) {
  const data = new FormData(formElement)
  const payload = { city: data.get('city'), diet: data.get('diet'), budget: Number(data.get('budget')), allergens: String(data.get('allergens') ?? '').split(',').map(item => item.trim()).filter(Boolean) }
  if (includeAddress && String(data.get('address') ?? '').trim()) payload.address = String(data.get('address')).trim()
  return payload
}

async function loadProfile() {
  try {
    const value = await request('/api/profile'); fillProfile(value)
    $('#signout').classList.remove('hidden'); $('#auth-fields').classList.add('hidden')
    return true
  } catch { return false }
}

$('#profile-open').addEventListener('click', async () => {
  $('#profile-error').textContent = ''
  await loadProfile()
  profileDialog.showModal()
})
$('#profile-close').addEventListener('click', () => profileDialog.close())
$('#account-login').addEventListener('click', () => {
  accountMode = accountMode === 'signup' ? 'login' : 'signup'
  $('#account-submit').textContent = accountMode === 'signup' ? 'Create account' : 'Sign in'
  $('#account-login').textContent = accountMode === 'signup' ? 'Already have a table? Sign in' : 'New here? Create an account'
  $('#profile-form').elements.password.autocomplete = accountMode === 'signup' ? 'new-password' : 'current-password'
})
$('#profile-form').addEventListener('submit', async event => {
  event.preventDefault(); $('#profile-error').textContent = ''
  const email = String(event.currentTarget.elements.email.value ?? '').trim()
  const password = String(event.currentTarget.elements.password.value ?? '')
  try {
    if (!profile && accountMode==='signup' && !$('#profile-form').elements.address.value.trim()) throw Error('Enter a delivery address for your account.')
    const signedIn = Boolean(profile)
    if (!signedIn && email && password) {
      let response
      if (accountMode === 'login') {
        response = await fetch('/api/auth/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
        if (!response.ok) throw new Error('Sign in details were not accepted.')
        await loadProfile()
      } else {
        response = await fetch('/api/auth/signup', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, profile: profilePayload($('#profile-form'), true) }) })
        if (!response.ok) throw new Error(response.status === 409 ? 'That email already has an account. Choose Sign in below.' : 'Account details were not accepted. Check the profile and try again.')
      }
    } else if (!signedIn) {
      throw new Error('Add an email and 12-character password to save an account, or start a private demo.')
    } else {
      profile = await request('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profilePayload($('#profile-form'), true)) })
    }
    await loadProfile(); await refreshCart(); approval=null; hidePreview()
    profileDialog.close(); $('#signout').classList.remove('hidden'); addMessage('Your table preferences are saved. I’ll keep them in mind.')
  } catch (error) { $('#profile-error').textContent = error.message }
})

$('#demo-start').addEventListener('click', async () => {
  $('#profile-error').textContent = ''
  try {
    const payload = profilePayload($('#profile-form'), false)
    const response = await fetch('/api/eval/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    if (!response.ok) throw new Error('Those preferences were not accepted. Check the city, diet and budget.')
    const result = await response.json()
    sessionStorage.setItem('twiggy-demo-token', result.token)
    fillProfile(await request('/api/profile'))
    profileDialog.close(); $('#auth-fields').classList.add('hidden'); $('#signout').classList.remove('hidden')
    messages.replaceChildren(); addMessage('Your private demo table is ready. What sounds good today?')
    await refreshCart()
  } catch (error) { $('#profile-error').textContent = error.message }
})

$('#signout').addEventListener('click', async () => {
  try { await request('/api/auth/logout', { method: 'POST' }) } catch { /* local demo credentials still need to be cleared */ }
  stream?.abort()
  sessionStorage.removeItem('twiggy-demo-token')
  window.location.reload()
})

async function boot() {
  const signedIn = await loadProfile()
  if (signedIn) {
    addMessage('Welcome back. What sounds good today?')
    await refreshCart()
  } else {
    addMessage('A little something comforting? A quick lunch? Tell me what you’re craving and I’ll help you find it.')
    renderCart({ lines: [] })
    profileDialog.showModal()
  }
}

boot()
