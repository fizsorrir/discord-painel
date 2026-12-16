import WebSocket from 'ws'
import { logger } from '../core/logger'

interface BotIdentity {
  id?: string
  username?: string
  discriminator?: string
}

interface BotGatewayState {
  status: 'offline' | 'connecting' | 'ready' | 'error'
  user: BotIdentity | null
  guildIds: string[]
  readyAt: string | null
  lastError: string | null
  sessionId: string | null
}

/**
 * Mantém o bot de raid online no gateway do Discord.
 * A API REST funciona sem gateway, mas o bot aparece "offline" no Discord;
 * este keeper faz o Identify/heartbeat para exibir presença online e obter a
 * lista real de servidores em que o bot está.
 */
class BotGatewayService {
  private socket: WebSocket | null = null
  private token = ''
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private sequence: number | null = null
  private reconnectAttempts = 0
  private manualStop = false
  private state: BotGatewayState = {
    status: 'offline',
    user: null,
    guildIds: [],
    readyAt: null,
    lastError: null,
    sessionId: null,
  }

  private send(op: number, d: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ op, d }))
    }
  }

  private clearTimers() {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null }
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
  }

  private startHeartbeat(interval: number) {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = setInterval(() => {
      this.send(1, this.sequence)
    }, Math.max(5000, interval))
  }

  private handleMessage(raw: WebSocket.RawData) {
    let payload: any
    try { payload = JSON.parse(raw.toString()) } catch { return }
    if (typeof payload.s === 'number') this.sequence = payload.s

    switch (payload.op) {
      case 10:
        this.startHeartbeat(Number(payload.d?.heartbeat_interval || 41250))
        this.send(2, {
          token: this.token,
          intents: 0,
          properties: { os: 'Windows', browser: 'How is Hell', device: 'How is Hell' },
          presence: {
            since: 0,
            activities: [{ name: 'How is Hell', type: 0 }],
            status: 'online',
            afk: false,
          },
          compress: false,
        })
        break
      case 11:
        break
      case 1:
        this.send(1, this.sequence)
        break
      case 7:
        this.reconnect()
        break
      case 9:
        this.reconnect(3000 + Math.random() * 3000, false)
        break
      case 0:
        if (payload.t === 'READY') {
          const guilds = Array.isArray(payload.d?.guilds) ? payload.d.guilds : []
          this.state = {
            status: 'ready',
            user: payload.d?.user || null,
            guildIds: guilds.map((g: any) => String(g.id)),
            readyAt: new Date().toISOString(),
            lastError: null,
            sessionId: payload.d?.session_id || null,
          }
          this.reconnectAttempts = 0
          logger.success('BotGateway', `Bot online como ${payload.d?.user?.username || '?'} em ${guilds.length} servidor(es)`)
        }
        break
      default:
        break
    }
  }

  private reconnect(delay = 2000, resetSession = true) {
    this.clearTimers()
    try { this.socket?.close() } catch {}
    this.socket = null
    if (resetSession) this.sequence = null
    if (this.manualStop) return
    const wait = Math.min(30_000, delay * Math.max(1, this.reconnectAttempts))
    this.reconnectAttempts++
    this.state.status = 'connecting'
    this.reconnectTimer = setTimeout(() => this.connect(this.token), wait)
  }

  async ensure(token: string): Promise<void> {
    if (!token) return
    if (this.token === token && (this.socket?.readyState === WebSocket.OPEN || this.socket?.readyState === WebSocket.CONNECTING)) {
      return
    }
    this.token = token
    this.manualStop = false
    await this.connect(token)
  }

  private async connect(token: string): Promise<void> {
    if (!token) return
    this.token = token
    this.manualStop = false
    this.clearTimers()
    try { this.socket?.close() } catch {}
    this.state.status = 'connecting'
    this.state.lastError = null

    try {
      const res = await fetch('https://discord.com/api/v10/gateway/bot', {
        headers: { Authorization: `Bot ${token}` },
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        throw new Error(`Gateway HTTP ${res.status}: ${body.slice(0, 120)}`)
      }
      const data = await res.json() as { url?: string }
      const url = `${data.url || 'wss://gateway.discord.gg'}/?v=10&encoding=json`
      const socket = new WebSocket(url)
      this.socket = socket

      socket.on('open', () => logger.info('BotGateway', 'Conectando ao gateway do bot...'))
      socket.on('message', (raw) => this.handleMessage(raw))
      socket.on('error', (err) => {
        this.state.lastError = err?.message || String(err)
        logger.warn('BotGateway', `Erro no gateway: ${this.state.lastError}`)
      })
      socket.on('close', (code) => {
        if (this.socket === socket) this.socket = null
        if (this.manualStop) return
        logger.warn('BotGateway', `Gateway fechado (${code}); reconectando`)
        this.reconnect()
      })
    } catch (err: any) {
      this.state.status = 'error'
      this.state.lastError = err?.message || String(err)
      logger.warn('BotGateway', `Falha ao conectar bot: ${this.state.lastError}`)
      this.reconnect(5000)
    }
  }

  stop() {
    this.manualStop = true
    this.clearTimers()
    try { this.socket?.close() } catch {}
    this.socket = null
    this.state.status = 'offline'
  }

  isReady(): boolean {
    return this.state.status === 'ready'
  }

  getState(): BotGatewayState & { inGuild?: (guildId: string) => boolean } {
    return {
      ...this.state,
      guildIds: [...this.state.guildIds],
      user: this.state.user ? { ...this.state.user } : null,
    }
  }

  isInGuild(guildId: string): boolean {
    return this.state.guildIds.includes(String(guildId))
  }
}

export const botGateway = new BotGatewayService()
