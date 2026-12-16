import { monitoringStorage } from './monitoring-storage.service'
import { captureSnapshot, getWatchlist } from '../features/osint/osint-deep.service'
import { discord } from './discord.service'
import { logger } from '../core/logger'

const DEFAULT_INTERVAL_MS = 3 * 60 * 1000
let timer: ReturnType<typeof setInterval> | null = null
let running = false

async function tick() {
  if (running) return
  running = true
  try {
    const ids = new Set<string>()

    try {
      const me = discord.getMe()
      if (me?.id) ids.add(me.id)
    } catch {}

    for (const id of getWatchlist()) ids.add(id)

    for (const user of monitoringStorage.getUsers()) {
      if (user?.userId) ids.add(user.userId)
    }

    for (const id of ids) {
      await captureSnapshot(id).catch(() => {})
    }
  } catch (err) {
    logger.warn('OSINTTracker', `Falha no snapshot periódico: ${err}`)
  } finally {
    running = false
  }
}

export function startOsintTracker(intervalMs = DEFAULT_INTERVAL_MS) {
  if (timer) return
  timer = setInterval(() => { void tick() }, intervalMs)
  logger.info('OSINTTracker', `Rastreador de histórico ativo (${Math.round(intervalMs / 1000)}s)`)
}

export function stopOsintTracker() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}
