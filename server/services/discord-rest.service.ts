import { proxyService } from './proxy.service'
import { storage } from './storage.service'
import { sleep } from '../utils/helpers'

const DISCORD_API = 'https://discord.com/api/v10'

/**
 * Agenda requisições em intervalos fixos, independente da latência
 * de cada chamada. Evita o padrão "rápido no começo, lento depois".
 * Com o modo seguro ativo, adiciona jitter humano e pausas longas.
 */
export class Pacer {
  private nextAt = 0
  private actions = 0
  private cooldownUntil = 0

  constructor(private readonly intervalMs: number) {}

  private safety() {
    try {
      return storage.getSettings().safety
    } catch {
      return undefined
    }
  }

  async wait() {
    const safety = this.safety()
    const enabled = safety?.enabled !== false

    if (enabled && this.cooldownUntil > Date.now()) {
      const remaining = Math.min(this.cooldownUntil - Date.now(), 15_000)
      if (remaining > 0) await sleep(remaining)
    }

    if (enabled && safety && safety.cooldownEvery > 0 && this.actions > 0 && this.actions % safety.cooldownEvery === 0) {
      this.cooldownUntil = Date.now() + safety.cooldownMs
      await sleep(Math.min(safety.cooldownMs, 15_000))
    }

    const now = Date.now()
    const anchor = Math.max(now, this.nextAt)
    const jitter = enabled ? 0.82 + Math.random() * 0.42 : 1
    this.nextAt = anchor + Math.max(0, this.intervalMs * jitter)
    if (anchor > now) await sleep(anchor - now)

    this.actions++
  }

  reset() {
    this.nextAt = 0
    this.actions = 0
    this.cooldownUntil = 0
  }
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>

function selectFetch(): FetchFn {
  return (url, init) => proxyService.hasHealthy()
    ? proxyService.proxiedFetch(url, init, 2)
    : fetch(url, init)
}

export interface RestResult {
  status: 'ok' | 'missing' | 'forbidden' | 'rate-limited' | 'error'
  detail?: string
}

async function request(
  token: string,
  endpoint: string,
  init: RequestInit,
  attempt = 0,
): Promise<RestResult> {
  const doFetch = selectFetch()

  let res: Response
  try {
    res = await doFetch(`${DISCORD_API}${endpoint}`, {
      ...init,
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    })
  } catch (err: any) {
    return { status: 'error', detail: err?.message || 'network' }
  }

  if (res.status === 429 && attempt < 4) {
    let retryAfter = 1
    try {
      const body = await res.json()
      retryAfter = Number((body as any)?.retry_after ?? 1)
    } catch {}
    await sleep(Math.min(Math.max(retryAfter * 1000, 250), 15_000))
    return request(token, endpoint, init, attempt + 1)
  }

  if (res.status === 429) return { status: 'rate-limited' }
  if (res.status === 204 || res.status === 200) return { status: 'ok' }
  if (res.status === 404) return { status: 'missing' }
  if (res.status === 403) return { status: 'forbidden' }
  return { status: 'error', detail: `HTTP ${res.status}` }
}

/**
 * Deleta uma mensagem via REST autenticada, podendo usar proxy.
 */
export async function deleteMessageRest(token: string, channelId: string, messageId: string): Promise<RestResult> {
  return request(token, `/channels/${channelId}/messages/${messageId}`, { method: 'DELETE' })
}

/**
 * Envia mensagem via REST autenticada, podendo usar proxy.
 */
export async function sendMessageRest(token: string, channelId: string, payload: { content?: string; embeds?: unknown[] }) {
  return request(token, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
