import { setTimeout as sleep } from 'node:timers/promises'

const transientCodes = new Set(['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'EAI_AGAIN', '57P03'])
function transient(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(transient)
  if (!(error instanceof Error)) return false
  const code = (error as NodeJS.ErrnoException).code
  return transientCodes.has(code ?? '') || /^(connection terminated due to connection timeout|connection terminated unexpectedly|timeout exceeded when trying to connect)$/i.test(error.message)
}

// Only call around connection acquisition, before any transaction or query.
export async function connectWithRetry<T>(connect: () => Promise<T>, wait = sleep): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await connect() } catch (error) {
      if (attempt >= 2 || !transient(error)) throw error
      await wait(500 * (attempt + 1))
    }
  }
}
