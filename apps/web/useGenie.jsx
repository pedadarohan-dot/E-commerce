/* global fetch, sessionStorage, crypto, URLSearchParams, AbortController, TextDecoder */
import { useCallback, useEffect, useRef, useState } from 'react'

const emptyCart = { lines: [], total: 0 }
function authHeaders(extra = {}) {
  const token = sessionStorage.getItem('twiggy-demo-token')
  return { ...extra, ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin', ...options,
    headers: authHeaders(options.headers ?? {}),
  })
  if (!response.ok) {
    let reason = `That didn’t work (${response.status}).`
    try { reason = (await response.json()).message ?? reason } catch { /* keep status */ }
    if (response.status === 401) reason = 'Your table session has ended. Start a fresh demo or sign in again.'
    throw new Error(reason)
  }
  if (response.status === 204) return null
  if (path === '/api/chat') return response
  return response.json()
}

function jsonOptions(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

export function useGenie() {
  const [profile, setProfile] = useState(null)
  const [cart, setCart] = useState(emptyCart)
  const [messages, setMessages] = useState([])
  const [trace, setTrace] = useState([])
  const [options, setOptions] = useState([])
  const [preview, setPreview] = useState(null)
  const [approval, setApproval] = useState(null)
  const [order, setOrder] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [accountMode, setAccountMode] = useState('signup')
  const [filters, setFiltersState] = useState({ cuisine: '', diet: '', max_eta: '', max_price: '' })
  const [catalogue, setCatalogue] = useState({ restaurants: [], dishes: [], loading: false, error: '' })
  const orderStream = useRef(null)
  const catalogueRevision = useRef(0)
  const orderRef = useRef(null)

  const addMessage = useCallback((text, kind = 'genie') => {
    const item = { id: crypto.randomUUID(), text: String(text), kind }
    setMessages(current => [...current, item])
    return item.id
  }, [])

  const refreshCart = useCallback(async () => {
    try { const next = await request('/api/cart'); setCart(next); return next }
    catch (cause) { setError(cause.message); return null }
  }, [])

  const refreshCatalogue = useCallback(async (overrides = {}) => {
    const ticket = ++catalogueRevision.current
    if (!profile) {
      setCatalogue({ restaurants: [], dishes: [], loading: false, error: '' })
      return
    }
    const selected = { ...filters, ...overrides }
    const params = new URLSearchParams()
    for (const key of ['cuisine', 'diet', 'max_eta', 'max_price']) if (selected[key]) params.set(key, selected[key])
    setCatalogue(current => ({ ...current, loading: true, error: '' }))
    try {
      const result = await request(`/api/restaurants?${params}`)
      if (ticket !== catalogueRevision.current) return
      const dishes = result.restaurants.flatMap(restaurant => restaurant.dishes.map(dish => ({ ...dish, restaurant: restaurant.name })))
      const picks = []
      for (const [art, pattern] of [['dosa', /dosa/i], ['rice', /biryani|rice/i], ['sweet', /gulab jamun/i]]) {
        const dish = dishes.find(item => pattern.test(item.name))
        if (dish) picks.push({ ...dish, art })
      }
      for (const dish of dishes) {
        if (picks.length >= 3) break
        if (!picks.some(item => item.dish_id === dish.dish_id)) picks.push(dish)
      }
      setCatalogue({ restaurants: result.restaurants, dishes: picks, loading: false, error: '' })
    } catch (cause) {
      if (ticket === catalogueRevision.current) setCatalogue({ restaurants: [], dishes: [], loading: false, error: cause.message || 'Menu unavailable.' })
    }
  }, [filters, profile])

  const setFilters = useCallback(partial => {
    setFiltersState(current => ({ ...current, ...partial }))
  }, [])

  useEffect(() => { void refreshCatalogue() }, [refreshCatalogue])

  const loadProfile = useCallback(async () => {
    try {
      const value = await request('/api/profile')
      setProfile(value)
      return value
    } catch { setProfile(null); return null }
  }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const value = await loadProfile()
      if (alive && value) await refreshCart()
    })()
    return () => { alive = false; orderStream.current?.abort(); catalogueRevision.current++ }
  }, [loadProfile, refreshCart])

  const submitAccount = useCallback(async ({ email, password, profile: profilePayload }) => {
    setError('')
    try {
      let response
      if (accountMode === 'login') {
        response = await fetch('/api/auth/login', { credentials: 'same-origin', ...jsonOptions('POST', { email: email.trim(), password }) })
        if (!response.ok) throw new Error('Sign in details were not accepted.')
      } else {
        response = await fetch('/api/auth/signup', { credentials: 'same-origin', ...jsonOptions('POST', { email: email.trim(), password, profile: profilePayload }) })
        if (!response.ok) throw new Error(response.status === 409 ? 'That email already has an account. Choose Sign in.' : 'Account details were not accepted. Check the profile and try again.')
      }
      const value = await loadProfile()
      if (!value) throw new Error('The account session could not be loaded.')
      await refreshCart()
      setApproval(null); setPreview(null)
      return true
    } catch (cause) { setError(cause.message); return false }
  }, [accountMode, loadProfile, refreshCart])

  const saveProfile = useCallback(async payload => {
    setError('')
    try {
      setProfile(await request('/api/profile', jsonOptions('PATCH', payload)))
      setApproval(null); setPreview(null)
      await refreshCart()
      return true
    } catch (cause) { setError(cause.message); return false }
  }, [refreshCart])

  const startDemo = useCallback(async payload => {
    setError('')
    try {
      const response = await fetch('/api/eval/token', jsonOptions('POST', payload))
      if (!response.ok) throw new Error('Those preferences were not accepted. Check the city, diet and budget.')
      const result = await response.json()
      sessionStorage.setItem('twiggy-demo-token', result.token)
      const value = await request('/api/profile')
      setProfile(value)
      setApproval(null); setPreview(null)
      await refreshCart()
      return true
    } catch (cause) { setError(cause.message); return false }
  }, [refreshCart])

  const toggleAccountMode = useCallback(() => setAccountMode(value => value === 'signup' ? 'login' : 'signup'), [])

  const followOrder = useCallback(async orderId => {
    orderStream.current?.abort()
    const controller = new AbortController()
    orderStream.current = controller
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/events`, { headers: authHeaders(), signal: controller.signal })
      if (!response.ok || !response.body) throw new Error('Tracking unavailable')
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (!controller.signal.aborted && orderRef.current?.order_id === orderId) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const rows = buffer.split('\n'); buffer = rows.pop() ?? ''
        for (const row of rows) if (row.startsWith('data: ')) {
          const event = JSON.parse(row.slice(6))
          setOrder(current => current?.order_id === orderId ? { ...current, status: event.status } : current)
          addMessage(`Order ${String(event.status).toLowerCase().replaceAll('_', ' ')}`, 'notice')
          if (['CANCELLED', 'DELIVERED'].includes(event.status)) orderRef.current = null
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        try {
          const result = await request(`/api/orders/${encodeURIComponent(orderId)}`)
          setOrder({ order_id: result.order_id ?? result.id ?? orderId, status: result.status })
        } catch (fallbackError) { setError(fallbackError.message || cause.message) }
      }
    }
  }, [addMessage])

  const applyDone = useCallback(async done => {
    setApproval(typeof done.approval === 'string' ? done.approval : null)
    if (done.cart) setCart(done.cart)
    else await refreshCart()
    if (done.preview && typeof done.preview === 'object') setPreview(done.preview)
    else if (done.preview === true) setPreview({ ...(done.cart ?? {}), challenge: done.outcome === 'challenge' })
    else setPreview(null)
    setOptions(done.options ?? [])
    const nextOrder = done.order ?? done.outcome?.order
    if (nextOrder?.order_id || nextOrder?.id) {
      const value = { order_id: nextOrder.order_id ?? nextOrder.id, status: nextOrder.status }
      orderRef.current = value
      setOrder(value)
      void followOrder(value.order_id)
    }
    if (done.outcome?.challenge) {
      const challenge = done.outcome.challenge
      addMessage(typeof challenge === 'string' ? challenge : challenge.message ?? 'A second confirmation is needed before this order can proceed.')
    }
  }, [addMessage, followOrder, refreshCart])

  const sendChat = useCallback(async text => {
    const message = String(text ?? '').trim()
    if (!message || busy) return false
    if (!profile) { setError('Start a private demo or sign in to chat with Genie.'); return false }
    setBusy(true); setError(''); setTrace([]); setPreview(null); setOptions([])
    addMessage(message, 'you')
    setTrace([{ id: crypto.randomUUID(), name: 'Genie is thinking', detail: '' }])
    let replyId = null
    try {
      const response = await request('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify({ text: message, ...(approval ? { approval } : {}) }),
      })
      setApproval(null)
      if (!response.body) throw new Error('Genie’s reply stream was empty. Please try again.')
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let doneData = null
      const consume = event => {
        if (event.type === 'tool') setTrace(current => [...current.filter(item => item.name !== 'Genie is thinking'), { id: crypto.randomUUID(), name: event.name, detail: event.detail ?? '' }])
        else if (event.type === 'delta') {
          if (!replyId) replyId = addMessage('', 'genie')
          setMessages(current => current.map(item => item.id === replyId ? { ...item, text: item.text + (event.text ?? '') } : item))
        } else if (event.type === 'done') doneData = event
        else if (event.type === 'error') throw new Error(event.message ?? 'Genie couldn’t finish that request.')
      }
      while (true) {
        const { value, done } = await reader.read()
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
        const rows = buffer.split('\n'); buffer = rows.pop() ?? ''
        for (const row of rows) if (row.trim()) { try { consume(JSON.parse(row)) } catch (cause) { if (cause instanceof SyntaxError) continue; throw cause } }
        if (done) break
      }
      if (buffer.trim()) { try { consume(JSON.parse(buffer)) } catch (cause) { if (!(cause instanceof SyntaxError)) throw cause } }
      setTrace(rows => rows.filter(row=>row.name!=='Genie is thinking'))
      if (doneData) await applyDone(doneData)
      if (!replyId && !doneData) throw new Error('Genie’s reply ended before the order status arrived.')
      return true
    } catch (cause) {
      setApproval(null); setTrace([]); setError(cause.message || 'Genie is having a moment. Please try again.')
      addMessage(cause.message || 'Genie is having a moment. Please try again.', 'notice')
      await refreshCart()
      return false
    } finally { setBusy(false) }
  }, [addMessage, approval, applyDone, busy, profile, refreshCart])

  const signOut = useCallback(async () => {
    setBusy(true)
    try {
      await request('/api/auth/logout', { method: 'POST' })
    } catch {
      if (!sessionStorage.getItem('twiggy-demo-token')) {
        setError('Could not confirm sign out. Please try again.')
        return
      }
    } finally { setBusy(false) }
    orderStream.current?.abort()
    sessionStorage.removeItem('twiggy-demo-token')
    for(const key of Object.keys(sessionStorage))if(key.startsWith('twiggy-group:'))sessionStorage.removeItem(key)
    orderRef.current = null
    setError(''); setAccountMode('signup'); setFiltersState({ cuisine: '', diet: '', max_eta: '', max_price: '' })
    setProfile(null); setCart(emptyCart); setMessages([]); setTrace([]); setOptions([]); setPreview(null); setApproval(null); setOrder(null)
  }, [])

  const clearError = useCallback(() => setError(''), [])

  return {
    profile, cart, messages, trace, options, preview, approval, order, busy, error, accountMode,
    catalogue, filters, setFilters, sendChat, startDemo, submitAccount, saveProfile,
    toggleAccountMode, signOut, refreshCart, refreshCatalogue, clearError,
  }
}
