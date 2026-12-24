import { setTimeout as sleep } from 'node:timers/promises'

const transientCodes = new Set(['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'EAI_AGAIN', 'ENETUNREACH', 'EPIPE', '57P01', '57P02', '57P03', '08000', '08001', '08003', '08006'])
export function transientDatabaseError(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(transientDatabaseError)
  if (!(error instanceof Error)) return false
  const code = (error as NodeJS.ErrnoException).code
  return transientCodes.has(code ?? '') || /^(connection terminated due to connection timeout|connection terminated unexpectedly|connection terminated|timeout exceeded when trying to connect)$/i.test(error.message)
}

const backoff = [500, 1500, 3000]
async function retryTransient<T>(operation: () => Promise<T>, wait = sleep): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation() } catch (error) {
      if (attempt >= backoff.length || !transientDatabaseError(error)) throw error
      await wait(backoff[attempt])
    }
  }
}

// Only acquire connections before BEGIN; never retry a transaction.
export function connectWithRetry<T>(connect: () => Promise<T>, wait = sleep): Promise<T> {
  return retryTransient(connect, wait)
}

// Use only for a standalone, side-effect-free read. Never wrap a write or order.
export function readWithRetry<T>(read: () => Promise<T>, wait = sleep): Promise<T> {
  return retryTransient(read, wait)
}
