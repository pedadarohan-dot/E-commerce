import { expect, it, vi } from 'vitest'
import { connectWithRetry } from '../packages/commerce/src/connect.js'

const timeout = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })
it('retries transient connection failures before returning a connection', async () => {
  const connect = vi.fn().mockRejectedValueOnce(timeout).mockResolvedValueOnce('connected')
  const wait = vi.fn().mockResolvedValue(undefined)
  await expect(connectWithRetry(connect, wait)).resolves.toBe('connected')
  expect(connect).toHaveBeenCalledTimes(2)
  expect(wait).toHaveBeenCalledWith(500)
})
it('bounds retries and refuses non-transient failures', async () => {
  const wait = vi.fn().mockResolvedValue(undefined)
  const connect = vi.fn().mockRejectedValue(timeout)
  await expect(connectWithRetry(connect, wait)).rejects.toBe(timeout)
  expect(connect).toHaveBeenCalledTimes(3)
  const auth = Object.assign(new Error('auth'), {code:'28P01'})
  const denied = vi.fn().mockRejectedValue(auth)
  await expect(connectWithRetry(denied, wait)).rejects.toBe(auth)
  expect(denied).toHaveBeenCalledTimes(1)
})
