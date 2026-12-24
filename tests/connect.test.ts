import { expect, it, vi } from 'vitest'
import { connectWithRetry, readWithRetry } from '../packages/commerce/src/connect.js'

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
  expect(connect).toHaveBeenCalledTimes(4)
  const auth = Object.assign(new Error('auth'), {code:'28P01'})
  const denied = vi.fn().mockRejectedValue(auth)
  await expect(connectWithRetry(denied, wait)).rejects.toBe(auth)
  expect(denied).toHaveBeenCalledTimes(1)
})

it('waits through a database restart only for standalone reads and does not retry permission failures', async () => {
  const restarting = Object.assign(new Error('restarting'), {code:'57P01'})
  const read = vi.fn().mockRejectedValueOnce(restarting).mockRejectedValueOnce(restarting).mockResolvedValueOnce('credential')
  const wait = vi.fn().mockResolvedValue(undefined)
  await expect(readWithRetry(read, wait)).resolves.toBe('credential')
  expect(wait.mock.calls).toEqual([[500],[1500]])
  const permanent=Object.assign(new Error('invalid query'), {code:'42601'})
  const denied=vi.fn().mockRejectedValue(permanent)
  await expect(readWithRetry(denied,wait)).rejects.toBe(permanent)
  expect(denied).toHaveBeenCalledTimes(1)
})
