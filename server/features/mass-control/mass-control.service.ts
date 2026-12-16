import { discord } from '../../services/discord.service'
import { accountPool } from '../../services/account-pool.service'
import { storage } from '../../services/storage.service'
import { scopedAccounts } from '../../services/scoped-accounts.service'
import { safety } from '../../services/safety.service'
import { logger } from '../../core/logger'

const VERIFY_TTL_MS = 5 * 60_000
const verifyCache = new Map<string, { at: number; valid: boolean; username?: string }>()

async function verifyCached(tokenId: string, token: string): Promise<{ at: number; valid: boolean; username?: string }> {
  const cached = verifyCache.get(tokenId)
  if (cached && Date.now() - cached.at < VERIFY_TTL_MS) return cached

  try {
    const res = await fetch('https://discord.com/api/v10/users/@me', {
      headers: {
        Authorization: token,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 429) {
      safety.noteRateLimit(tokenId)
      const body = await res.json().catch(() => null) as any
      return { at: Date.now(), valid: true, username: cached?.username }
    }
    if (res.status === 401 || res.status === 403) {
      safety.noteAuthError(tokenId)
      const entry = { at: Date.now(), valid: false }
      verifyCache.set(tokenId, entry)
      return entry
    }
    const user = await res.json().catch(() => null) as any
    const entry = { at: Date.now(), valid: res.ok, username: user?.username }
    verifyCache.set(tokenId, entry)
    return entry
  } catch {
    return cached || { at: Date.now(), valid: false }
  }
}

interface MassAccount {
  id: string
  token: string
  label: string
}

/** Resolve contas globais e contas vinculadas à função de voz por ID. */
function resolveMassAccounts(tokenIds?: string[]): MassAccount[] {
  const global: MassAccount[] = storage.getTokens().map((token) => ({ id: token.id, token: token.token, label: token.label }))
  const scoped = scopedAccounts.ids('voice').reduce<MassAccount[]>((acc, id) => {
    const account = scopedAccounts.getTokenById(id)
    if (account) acc.push({ id: account.id, token: account.token, label: account.label })
    return acc
  }, [])

  const all = [...global, ...scoped]
  if (tokenIds?.length) return all.filter((account) => tokenIds.includes(account.id))
  return all
}

export async function getAccountsStatus() {
  const tokens = storage.getTokens()
  const statuses: any[] = []
  const safetyStatus = safety.getStatus()
  const activeToken = discord.getActiveToken()
  const connected = discord.isConnected()
  let activeClient: any = null
  if (connected) {
    try { activeClient = discord.getActiveClient() } catch {}
  }
  const accountStatus = connected ? discord.getAccountStatus() : null
  const pool = new Map(accountPool.status().map((item) => [item.tokenId, item]))

  for (const token of tokens) {
    const isActive = !!activeToken && token.token === activeToken
    const risk = safetyStatus.accounts.find((a) => a.tokenId === token.id)
    const pooled = pool.get(token.id)

    let username = pooled?.username || token.user?.global_name || token.user?.username || token.label
    let valid = token.status !== 'invalid'
    if (!isActive && !pooled?.ready && token.status !== 'invalid') {
      const verified = await verifyCached(token.id, token.token)
      valid = verified.valid
      username = verified.username || username
    }

    statuses.push({
      tokenId: token.id,
      username,
      connected: !!pooled?.ready || (isActive && connected),
      status: pooled?.ready ? 'online' : isActive && accountStatus ? accountStatus.status : valid ? 'idle' : 'offline',
      activity: null,
      guilds: pooled?.guilds ?? (isActive && activeClient ? activeClient.guilds?.cache?.size ?? 0 : 0),
      ping: pooled?.ping ?? (isActive && activeClient ? Math.max(0, Math.round(activeClient.ws?.ping ?? 0)) : 0),
      voiceChannelId: pooled?.voiceChannelId || null,
      playing: !!pooled?.playing,
      valid,
      risk: risk?.risk ?? 0,
      actionsLastHour: risk?.actionsLastHour ?? 0,
      cooldownMs: risk?.cooldownMs ?? 0,
      rateLimits: risk?.rateLimits ?? 0,
    })
  }

  return statuses
}

export async function syncAllAccounts(syncType: 'status' | 'activity' | 'presence', value: any, tokenIds?: string[]) {
  const tokens = resolveMassAccounts(tokenIds)
  const results: any[] = []
  const statusValue = typeof value === 'string' ? value : value?.status

  for (const token of tokens) {
    try {
      await safety.beforeAction(token.id, { skipDelay: false })

      if (syncType === 'status') {
        const res = await fetch('https://discord.com/api/v10/users/@me/settings', {
          method: 'PATCH',
          headers: {
            Authorization: token.token,
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          },
          body: JSON.stringify({ status: statusValue }),
        })
        if (res.status === 429) {
          const body = await res.json().catch(() => null) as any
          safety.noteRateLimit(token.id, (body?.retry_after || 5) * 1000)
          results.push({ tokenId: token.id, success: false, error: 'rate limit' })
          continue
        }
        results.push({ tokenId: token.id, success: res.ok })
      } else {
        results.push({ tokenId: token.id, success: true, skipped: true })
      }
    } catch (error: any) {
      logger.warn('MassControl', `Falha ao sincronizar ${token.id}: ${error?.message}`)
      results.push({ tokenId: token.id, success: false, error: error?.message })
    }
  }

  return results
}

function parseInviteCode(input: string): string {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const urlMatch = raw.match(/(?:discord(?:app)?\.com\/invite|discord\.gg)\/([a-zA-Z0-9-]+)/i)
  if (urlMatch) return urlMatch[1]
  const code = raw.replace(/^https?:\/\//i, '').replace(/^discord\.gg\//i, '').split(/[?#\s]/)[0]
  return code.trim()
}

export async function massJoinServer(inviteInput: string, tokenIds?: string[]) {
  const tokens = resolveMassAccounts(tokenIds)
  const results: any[] = []
  const code = parseInviteCode(inviteInput)

  if (!code) {
    throw Object.assign(new Error('Informe um convite válido: discord.gg/CODIGO ou o código do convite.'), { statusCode: 400 })
  }
  if (/^\d{15,21}$/.test(code)) {
    throw Object.assign(new Error('Você informou o ID do servidor. Para entrar, use um convite (discord.gg/...). O ID não serve para entrar.'), { statusCode: 400 })
  }

  for (const token of tokens) {
    try {
      await safety.beforeAction(token.id)
      const res = await fetch(`https://discord.com/api/v10/invites/${code}`, {
        method: 'POST',
        headers: {
          Authorization: token.token,
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body: '{}',
      })
      if (res.status === 429) {
        const body = await res.json().catch(() => null) as any
        safety.noteRateLimit(token.id, (body?.retry_after || 5) * 1000)
        results.push({ tokenId: token.id, success: false, error: 'rate limit' })
        continue
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        results.push({
          tokenId: token.id,
          success: false,
          error: res.status === 403 ? 'Convite inválido/expirado ou conta sinalizada (403)' : `Discord ${res.status}: ${body.slice(0, 120)}`,
        })
        continue
      }
      const body = await res.json().catch(() => null) as any
      results.push({ tokenId: token.id, success: true, pending: !!body?.show_verification_form || !!body?.new_member })
    } catch (error: any) {
      results.push({ tokenId: token.id, success: false, error: error?.message })
    }
  }
  return results
}

export async function massSendMessage(channelId: string, message: string, tokenIds?: string[]) {
  const tokens = resolveMassAccounts(tokenIds)
  const results: any[] = []

  for (const token of tokens) {
    try {
      await safety.beforeAction(token.id, { skipDelay: true })
      const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: token.token,
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body: JSON.stringify({ content: message }),
      })
      if (res.status === 429) {
        const body = await res.json().catch(() => null) as any
        safety.noteRateLimit(token.id, (body?.retry_after || 5) * 1000)
        results.push({ tokenId: token.id, success: false, error: 'rate limit' })
        continue
      }
      safety.noteSuccess(token.id)
      results.push({ tokenId: token.id, success: res.ok })
    } catch (error: any) {
      results.push({ tokenId: token.id, success: false, error: error?.message })
    }
  }
  return results
}

export async function massJoinCall(channelId: string, tokenIds?: string[], options: { selfMute?: boolean; selfDeaf?: boolean } = {}) {
  const ids = resolveMassAccounts(tokenIds).map((account) => account.id)
  if (!ids.length) return []
  const results = await accountPool.joinVoiceMany(ids, channelId, {
    selfMute: options.selfMute,
    selfDeaf: options.selfDeaf,
    concurrency: 3,
  })
  return results
}
