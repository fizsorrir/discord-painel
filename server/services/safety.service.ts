import { storage } from './storage.service'
import { discord } from './discord.service'
import { taskManager } from './task-manager.service'
import { logger } from '../core/logger'
import type { AppSettings } from '../../src/types/api'

type SafetySettings = AppSettings['safety']

interface Bucket {
  hourStart: number
  actions: number
  cooldownUntil: number
  lastActionAt: number
  errors: number
  rateLimits: number
  lastRateLimitAt: number
}

export class SafetyError extends Error {
  statusCode = 429
  constructor(message: string) {
    super(message)
    this.name = 'SafetyError'
  }
}

const HOUR = 60 * 60 * 1000

function fallbackSettings(): SafetySettings {
  return {
    enabled: true,
    minDelay: 900,
    maxDelay: 2400,
    cooldownEvery: 120,
    cooldownMs: 90_000,
    presenceRotation: true,
    presenceMinMinutes: 12,
    presenceMaxMinutes: 35,
    autoPauseOnRateLimit: true,
    maxActionsPerHour: 1200,
    typingSimulation: true,
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Camada de seguranÃ§a compartilhada por todas as ferramentas.
 * - espaÃ§a aÃ§Ãµes com jitter humano
 * - cria pausas longas periÃ³dicas
 * - limita aÃ§Ãµes por hora por conta
 * - reage a rate limit / erros de autorizaÃ§Ã£o
 * - rotaciona presenÃ§a para reduzir padrÃ£o de bot
 */
class SafetyService {
  private buckets = new Map<string, Bucket>()
  private rotationTimer: ReturnType<typeof setTimeout> | null = null
  private rotationEnabled = false
  private manualStatusUntil = 0

  /** Prioriza o status escolhido manualmente, suspendendo a rotação por 12h. */
  noteManualStatusChange() {
    this.manualStatusUntil = Date.now() + 12 * 60 * 60_000
  }

  getSettings(): SafetySettings {
    try {
      return { ...fallbackSettings(), ...(storage.getSettings().safety || {}) }
    } catch {
      return fallbackSettings()
    }
  }

  private bucket(tokenId: string): Bucket {
    const now = Date.now()
    let b = this.buckets.get(tokenId)
    if (!b) {
      b = { hourStart: now, actions: 0, cooldownUntil: 0, lastActionAt: 0, errors: 0, rateLimits: 0, lastRateLimitAt: 0 }
      this.buckets.set(tokenId, b)
    }
    if (now - b.hourStart >= HOUR) {
      b.hourStart = now
      b.actions = 0
    }
    return b
  }

  /**
   * Deve ser chamado antes de cada aÃ§Ã£o sensÃ­vel.
   * Aplica atraso humano, pausas longas e limite por hora.
   */
  async beforeAction(tokenId = 'global', options: { skipDelay?: boolean } = {}): Promise<void> {
    const s = this.getSettings()
    if (!s.enabled) return

    const b = this.bucket(tokenId)
    const now = Date.now()

    if (b.cooldownUntil > now) {
      const wait = Math.min(b.cooldownUntil - now, 20_000)
      if (wait > 0) await sleep(wait)
    }

    if (s.maxActionsPerHour > 0 && b.actions >= s.maxActionsPerHour) {
      b.cooldownUntil = Math.max(b.cooldownUntil, now + 10 * 60_000)
      throw new SafetyError(`Limite de ${s.maxActionsPerHour} aÃ§Ãµes/hora atingido para esta conta. Aguardando resfriamento.`)
    }

    if (s.cooldownEvery > 0 && b.actions > 0 && b.actions % s.cooldownEvery === 0) {
      b.cooldownUntil = Date.now() + s.cooldownMs
      logger.warn('Safety', `Pausa de seguranÃ§a de ${Math.round(s.cooldownMs / 1000)}s apÃ³s ${b.actions} aÃ§Ãµes`)
      await sleep(Math.min(s.cooldownMs, 20_000))
    }

    if (!options.skipDelay && s.maxDelay > 0) {
      const min = Math.max(0, Math.min(s.minDelay, s.maxDelay))
      const max = Math.max(min, s.maxDelay)
      const delay = min + Math.random() * (max - min)
      // jitter orgÃ¢nico: pequenas pausas ocasionais
      const organic = Math.random() < 0.08 ? 1200 + Math.random() * 2800 : 0
      await sleep(delay + organic)
    }

    b.actions++
    b.lastActionAt = Date.now()
  }

  noteSuccess(tokenId = 'global') {
    const b = this.bucket(tokenId)
    b.lastActionAt = Date.now()
  }

  noteRateLimit(tokenId = 'global', retryAfterMs = 5000) {
    const s = this.getSettings()
    const b = this.bucket(tokenId)
    b.rateLimits++
    b.lastRateLimitAt = Date.now()
    b.cooldownUntil = Math.max(b.cooldownUntil, Date.now() + Math.max(3000, retryAfterMs))
    logger.warn('Safety', `Rate limit detectado (${tokenId}). Resfriando por ${Math.round(Math.max(3000, retryAfterMs) / 1000)}s`)

    if (s.autoPauseOnRateLimit) {
      try {
        for (const task of taskManager.getRunningTasks()) taskManager.pauseTask(task.id)
      } catch {}
    }
  }

  noteAuthError(tokenId = 'global') {
    const b = this.bucket(tokenId)
    b.errors++
  }

  getStatus() {
    const now = Date.now()
    const s = this.getSettings()
    const accounts = Array.from(this.buckets.entries()).map(([tokenId, b]) => ({
      tokenId,
      actionsLastHour: b.actions,
      remaining: Math.max(0, s.maxActionsPerHour - b.actions),
      cooldownMs: Math.max(0, b.cooldownUntil - now),
      lastActionAt: b.lastActionAt || null,
      rateLimits: b.rateLimits,
      errors: b.errors,
      risk: Math.min(100, Math.round(
        (b.rateLimits * 14) +
        (b.errors * 24) +
        (b.actions / Math.max(1, s.maxActionsPerHour)) * 45 +
        (b.cooldownUntil > now ? 12 : 0),
      )),
    }))

    return {
      settings: s,
      accounts,
      global: {
        totalActions: accounts.reduce((sum, a) => sum + a.actionsLastHour, 0),
        cooling: accounts.filter((a) => a.cooldownMs > 0).length,
      },
    }
  }

  /** Pausa todas as tarefas ativas (botÃ£o de pÃ¢nico). */
  panic(): number {
    let paused = 0
    try {
      for (const task of taskManager.getRunningTasks()) {
        if (task.status === 'running') {
          taskManager.pauseTask(task.id)
          paused++
        }
      }
    } catch {}
    for (const b of this.buckets.values()) b.cooldownUntil = Date.now() + 60_000
    logger.warn('Safety', `PÃ¢nico acionado: ${paused} tarefa(s) pausada(s)`)
    return paused
  }

  startPresenceRotation() {
    if (this.rotationEnabled) return
    this.rotationEnabled = true
    const schedule = () => {
      if (!this.rotationEnabled) return
      const s = this.getSettings()
      if (!s.enabled || !s.presenceRotation) {
        this.rotationTimer = setTimeout(schedule, 60_000)
        return
      }
      const wait = (s.presenceMinMinutes + Math.random() * Math.max(1, s.presenceMaxMinutes - s.presenceMinMinutes)) * 60_000
      this.rotationTimer = setTimeout(async () => {
        try {
          // Respeita o status definido manualmente pelo usuario.
          if (Date.now() < this.manualStatusUntil) {
            schedule()
            return
          }
          if (discord.isConnected()) {
            const roll = Math.random()
            const status = roll < 0.62 ? 'online' : roll < 0.82 ? 'idle' : roll < 0.94 ? 'dnd' : 'invisible'
            await discord.setStatus(status)
            logger.debug('Safety', `PresenÃ§a rotacionada para ${status}`)
          }
        } catch {}
        schedule()
      }, wait)
    }
    schedule()
    logger.info('Safety', 'RotaÃ§Ã£o de presenÃ§a ativa')
  }

  stopPresenceRotation() {
    this.rotationEnabled = false
    if (this.rotationTimer) clearTimeout(this.rotationTimer)
    this.rotationTimer = null
  }
}

export const safety = new SafetyService()
