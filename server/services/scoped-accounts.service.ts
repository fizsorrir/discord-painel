import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { config } from '../config'
import { logger } from '../core/logger'
import { discord } from './discord.service'
import { storage } from './storage.service'

/**
 * Contas adicionadas diretamente por token e vinculadas apenas a uma função
 * (por enquanto, voz/call). Elas ficam fora da lista global de tokens do painel
 * e só são resolvidas pelo serviço da função correspondente.
 */
export interface ScopedAccount {
  id: string
  token: string
  label: string
  username: string | null
  globalName: string | null
  userId: string | null
  avatarUrl: string | null
  addedAt: string
}

export interface PublicScopedAccount {
  id: string
  scope: string
  label: string
  username: string | null
  globalName: string | null
  userId: string | null
  avatarUrl: string | null
  tokenMask: string
  addedAt: string
}

function maskToken(token: string): string {
  if (!token) return ''
  const tail = token.slice(-6)
  return `••••••••${tail}`
}

function defaultAvatar(userId: string | null): string | null {
  if (!userId || !/^\d+$/.test(userId)) return null
  try {
    const index = Number(BigInt(userId) >> BigInt(22)) % 6
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`
  } catch {
    return null
  }
}

function buildAvatarUrl(userId: string | null, hash: string | null | undefined): string | null {
  if (!userId) return null
  if (!hash) return defaultAvatar(userId)
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/avatars/${userId}/${hash}.${ext}?size=128`
}

class ScopedAccountsService {
  private data: Record<string, ScopedAccount[]> = {}

  private get filePath(): string {
    return path.join(config.storage.dataPath, 'scoped-accounts.json')
  }

  constructor() {
    this.load()
  }

  private load() {
    try {
      if (!fs.existsSync(this.filePath)) return
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const clean: Record<string, ScopedAccount[]> = {}
        for (const [scope, list] of Object.entries(parsed as Record<string, unknown>)) {
          if (Array.isArray(list)) {
            clean[scope] = list.filter((item): item is ScopedAccount =>
              !!item && typeof item === 'object' && typeof (item as any).token === 'string' && typeof (item as any).id === 'string',
            )
          }
        }
        this.data = clean
      }
    } catch (err: any) {
      logger.warn('ScopedAccounts', `Falha ao carregar contas por função: ${err?.message || err}`)
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8')
    } catch (err: any) {
      logger.error('ScopedAccounts', `Falha ao salvar contas por função: ${err?.message || err}`)
    }
  }

  private raw(scope: string): ScopedAccount[] {
    return this.data[scope] || []
  }

  private toPublic(account: ScopedAccount, scope: string): PublicScopedAccount {
    return {
      id: account.id,
      scope,
      label: account.label,
      username: account.username,
      globalName: account.globalName,
      userId: account.userId,
      avatarUrl: account.avatarUrl,
      tokenMask: maskToken(account.token),
      addedAt: account.addedAt,
    }
  }

  list(scope = 'voice'): PublicScopedAccount[] {
    return this.raw(scope).map((account) => this.toPublic(account, scope))
  }

  ids(scope = 'voice'): string[] {
    return this.raw(scope).map((account) => account.id)
  }

  async add(scope: string, rawToken: string, label?: string): Promise<PublicScopedAccount> {
    const token = String(rawToken || '').trim().replace(/^["']|["']$/g, '')
    if (token.length < 20) {
      throw Object.assign(new Error('Token inválido'), { statusCode: 400 })
    }

    const existing = this.raw(scope).find((account) => account.token === token)
    if (existing) return this.toPublic(existing, scope)

    // Evita duplicar uma conta que já está no painel global.
    const globalDuplicate = storage.getTokens().find((item) => item.token === token)
    if (globalDuplicate) {
      throw Object.assign(
        new Error('Essa conta já está no painel. Use ela direto na seleção de contas.'),
        { statusCode: 400 },
      )
    }

    if (this.raw(scope).length >= 50) {
      throw Object.assign(new Error('Limite de 50 contas por função atingido'), { statusCode: 400 })
    }

    const { valid, user } = await discord.validateToken(token)
    if (!valid || !user) {
      throw Object.assign(new Error('Token inválido ou expirado'), { statusCode: 400 })
    }

    const id = `${scope}:${crypto.createHash('sha256').update(token).digest('hex').slice(0, 12)}`
    const account: ScopedAccount = {
      id,
      token,
      label: (label || '').trim() || (user as any).global_name || user.username || 'Conta',
      username: user.username || null,
      globalName: (user as any).global_name || null,
      userId: user.id || null,
      avatarUrl: buildAvatarUrl(user.id || null, user.avatar),
      addedAt: new Date().toISOString(),
    }

    this.data[scope] = [...this.raw(scope), account]
    this.save()
    logger.info('ScopedAccounts', `Conta ${account.username || id} adicionada ao escopo ${scope}`)
    return this.toPublic(account, scope)
  }

  remove(scope: string, id: string): boolean {
    const before = this.raw(scope)
    const next = before.filter((account) => account.id !== id)
    if (next.length === before.length) return false
    this.data[scope] = next
    this.save()
    logger.info('ScopedAccounts', `Conta ${id} removida do escopo ${scope}`)
    return true
  }

  /** Resolve um ID virtual (`voice:abcd...`) para o token correspondente. */
  getTokenById(id: string): { id: string; token: string; label: string; user?: any } | null {
    for (const [scope, list] of Object.entries(this.data)) {
      const account = list.find((item) => item.id === id)
      if (account) {
        return {
          id: account.id,
          token: account.token,
          label: account.label,
          user: {
            id: account.userId,
            username: account.username,
            global_name: account.globalName,
            avatar: null,
          },
        }
      }
    }
    return null
  }

  has(id: string): boolean {
    return !!this.getTokenById(id)
  }
}

export const scopedAccounts = new ScopedAccountsService()
