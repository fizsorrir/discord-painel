import fs from 'fs'
import path from 'path'
import { config } from '../config'
import { logger } from '../core/logger'
import { storage } from './storage.service'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const undici = require('undici') as { fetch: typeof fetch; ProxyAgent: any }

export interface ProxyEntry {
  url: string
  ok: boolean | null
  latency: number | null
  fails: number
  lastChecked: string | null
  provider: string
}

const FREE_SOURCES = [
  'https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=8000&country=all&ssl=all&anonymity=all',
  'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt',
]

function normalizeProxy(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (/^(https?|socks[45]?):\/\//i.test(value)) return value
  if (/^[\w.-]+:\d{2,5}$/.test(value)) return `http://${value}`
  if (/^[\w.-]+:[\w.-]+@[\w.-]+:\d{2,5}$/.test(value)) return `http://${value}`
  return null
}

class ProxyPoolService {
  private entries: ProxyEntry[] = []
  private cursor = 0
  private dispatchers = new Map<string, any>()
  private loaded = false

  constructor() {
    this.load()
  }

  private get filePath() {
    return path.join(config.storage.dataPath, 'proxies.json')
  }

  private load() {
    if (this.loaded) return
    this.loaded = true
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
        if (Array.isArray(raw)) {
          this.entries = raw
            .map((item: any) => {
              const url = normalizeProxy(String(item?.url || item || ''))
              if (!url) return null
              return {
                url,
                ok: item?.ok ?? null,
                latency: item?.latency ?? null,
                fails: Number(item?.fails || 0),
                lastChecked: item?.lastChecked ?? null,
                provider: item?.provider || 'custom',
              } as ProxyEntry
            })
            .filter(Boolean) as ProxyEntry[]
        }
      }
    } catch (err) {
      logger.warn('Proxy', `Erro ao carregar proxies: ${err}`)
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8')
    } catch (err) {
      logger.warn('Proxy', `Erro ao salvar proxies: ${err}`)
    }
  }

  getProxies(): string[] {
    return this.entries.map((e) => e.url)
  }

  getEntries(): ProxyEntry[] {
    return this.entries.map((e) => ({ ...e }))
  }

  getHealthy(): ProxyEntry[] {
    return this.entries.filter((e) => e.ok !== false && e.fails < 3)
  }

  hasHealthy(): boolean {
    return this.getHealthy().length > 0
  }

  setProxies(list: string[]) {
    const unique = new Map<string, ProxyEntry>()
    for (const raw of list) {
      const url = normalizeProxy(raw)
      if (!url) continue
      const existing = this.entries.find((e) => e.url === url)
      unique.set(url, existing || {
        url,
        ok: null,
        latency: null,
        fails: 0,
        lastChecked: null,
        provider: 'custom',
      })
    }
    this.entries = Array.from(unique.values())
    this.save()
    return this.getProxies()
  }

  addProxies(list: string[], provider = 'custom') {
    const current = this.entries.map((e) => e.url)
    const merged = [...current]
    for (const raw of list) {
      const url = normalizeProxy(raw)
      if (!url || merged.includes(url)) continue
      this.entries.push({ url, ok: null, latency: null, fails: 0, lastChecked: null, provider })
      merged.push(url)
    }
    this.save()
    return this.getProxies()
  }

  removeProxy(url: string) {
    this.entries = this.entries.filter((e) => e.url !== url)
    this.save()
    return this.getProxies()
  }

  async fetchFreeProxies() {
    const found: string[] = []
    for (const source of FREE_SOURCES) {
      try {
        const res = await fetch(source, { signal: AbortSignal.timeout(15_000) })
        if (!res.ok) continue
        const text = await res.text()
        for (const line of text.split(/\r?\n/)) {
          if (found.length >= 800) break
          const url = normalizeProxy(line)
          if (url && !found.includes(url)) found.push(url)
        }
      } catch (err) {
        logger.warn('Proxy', `Fonte indisponível: ${source} — ${err}`)
      }
    }

    if (found.length > 0) {
      this.addProxies(found, 'free')
      logger.info('Proxy', `${found.length} proxies gratuitos carregados`)
    }
    return found
  }

  private dispatcherFor(proxyUrl: string) {
    const cached = this.dispatchers.get(proxyUrl)
    if (cached) return cached
    const dispatcher = new undici.ProxyAgent({ uri: proxyUrl })
    this.dispatchers.set(proxyUrl, dispatcher)
    return dispatcher
  }

  nextProxy(): ProxyEntry | null {
    const healthy = this.getHealthy()
    if (healthy.length === 0) return null
    const entry = healthy[this.cursor % healthy.length]
    this.cursor++
    return entry
  }

  async testProxy(proxyUrl: string): Promise<{ ok: boolean; latency: number | null; error?: string }> {
    const start = Date.now()
    try {
      const res = await undici.fetch('https://discord.com/api/v10/gateway', {
        method: 'GET',
        dispatcher: this.dispatcherFor(proxyUrl),
        signal: AbortSignal.timeout(10_000),
      })
      const ok = res.status === 200
      const latency = Date.now() - start
      this.updateEntry(proxyUrl, { ok, latency, lastChecked: new Date().toISOString() })
      return { ok, latency, error: ok ? undefined : `HTTP ${res.status}` }
    } catch (err: any) {
      this.updateEntry(proxyUrl, { ok: false, latency: null, lastChecked: new Date().toISOString() })
      return { ok: false, latency: null, error: err?.message || 'falha' }
    }
  }

  async testAll(limit = 60, concurrency = 10) {
    const targets = this.entries.slice(0, Math.max(1, limit))
    const results: Array<{ url: string; ok: boolean; latency: number | null; error?: string }> = []
    let index = 0

    const worker = async () => {
      while (index < targets.length) {
        const current = targets[index++]
        const result = await this.testProxy(current.url)
        results.push({ url: current.url, ...result })
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()))
    this.save()
    return results
  }

  private updateEntry(url: string, patch: Partial<ProxyEntry>) {
    const entry = this.entries.find((e) => e.url === url)
    if (!entry) return
    Object.assign(entry, patch)
    this.save()
  }

  markFailure(url: string) {
    const entry = this.entries.find((e) => e.url === url)
    if (!entry) return
    entry.fails = (entry.fails || 0) + 1
    if (entry.fails >= 3) entry.ok = false
    this.save()
  }

  markSuccess(url: string) {
    const entry = this.entries.find((e) => e.url === url)
    if (!entry) return
    entry.fails = 0
    entry.ok = true
    this.save()
  }

  isEnabled(): boolean {
    try {
      return storage.getSettings().proxy?.enabled !== false
    } catch {
      return true
    }
  }

  /**
   * Prepara o pool no boot do painel: carrega proxies gratuitos quando a lista
   * está vazia e testa a saúde dos que ainda não foram validados. O modo proxy
   * fica ativo por padrão para reduzir exposição do IP real.
   */
  async bootstrap(): Promise<void> {
    this.load()
    const cfg = storage.getSettings().proxy
    if (!cfg || cfg.enabled === false) return
    try {
      if (this.entries.length === 0 && cfg.autoLoad !== false) {
        logger.info('Proxy', 'Pool vazio: baixando proxies gratuitos no boot')
        await this.fetchFreeProxies()
      }
      if (cfg.autoTest !== false) {
        const pending = this.entries.filter((e) => e.ok === null).slice(0, 30)
        await Promise.all(pending.map((entry) => this.testProxy(entry.url)))
      }
      logger.info('Proxy', `Pool pronto: ${this.getHealthy().length} saudáveis de ${this.entries.length}`)
    } catch (err) {
      logger.warn('Proxy', `Bootstrap falhou: ${err}`)
    }
  }

  getStatus() {
    const cfg = storage.getSettings().proxy
    return {
      enabled: cfg?.enabled !== false,
      autoLoad: cfg?.autoLoad !== false,
      autoTest: cfg?.autoTest !== false,
      total: this.entries.length,
      healthy: this.getHealthy().length,
    }
  }

  /**
   * Requisição HTTP com rotação automática de proxies.
   * Tenta cada proxy saudável e cai para conexão direta se todos falharem.
   */
  async proxiedFetch(url: string, init: RequestInit = {}, retries = 3): Promise<Response> {
    if (!this.isEnabled()) return fetch(url, init)
    const used: string[] = []
    let lastError: unknown = null

    for (let attempt = 0; attempt < retries; attempt++) {
      const proxy = this.nextProxy()
      if (!proxy || used.includes(proxy.url)) break
      used.push(proxy.url)

      try {
        const response = await undici.fetch(url, {
          ...init,
          dispatcher: this.dispatcherFor(proxy.url),
          signal: init.signal || AbortSignal.timeout(20_000),
        } as any)

        if (response.status === 502 || response.status === 504 || response.status === 407) {
          this.markFailure(proxy.url)
          lastError = new Error(`Proxy HTTP ${response.status}`)
          continue
        }

        this.markSuccess(proxy.url)
        return response
      } catch (err) {
        this.markFailure(proxy.url)
        lastError = err
      }
    }

    if (lastError && used.length > 0) {
      logger.warn('Proxy', `Todos os proxies falharam, usando conexão direta: ${lastError}`)
    }
    return fetch(url, init)
  }
}

export const proxyService = new ProxyPoolService()
