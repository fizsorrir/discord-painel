import fs from 'fs'
import path from 'path'
import { config } from '../../config'
import { discord } from '../../services/discord.service'
import { storage } from '../../services/storage.service'
import { logger } from '../../core/logger'
import { monitoringStorage } from '../../services/monitoring-storage.service'
import { monitoringService } from '../monitoring/monitoring.service'
import { processProfileBadges } from '../../utils/badges'

const DISCORD_API = 'https://discord.com/api/v10'
const OSINT_DIR = 'osint'
const HISTORY_FILE = 'history.jsonl'
const WATCHLIST_FILE = 'watchlist.json'
const ASSETS_DIR = 'assets'
const SCRAPED_DIR = 'scraped'
const REQUEST_TIMEOUT_MS = 15_000
const SCAN_BUDGET_MS = 14_000
const MAX_MESSAGES_SCAN = 5000
const SEARCH_PAGE_SIZE = 25

const DEFAULT_SCRAPER_EXTS = ['.txt', '.env', '.json', '.pdf', '.csv', '.yml', '.yaml', '.ini', '.sql', '.log']

export interface OsintSnapshot {
  userId: string
  username: string
  globalName: string | null
  avatarHash: string | null
  avatarUrl: string | null
  bannerHash: string | null
  bannerUrl: string | null
  capturedAt: string
}

export interface AvatarTimelineEntry {
  hash: string
  url: string
  localFile: string | null
  firstSeen: string
  lastSeen: string
  sources: string[]
}

interface Credential {
  tokenId: string
  value: string
}

interface GuildLite {
  id: string
  name: string
  icon: string | null
  owner?: boolean
  memberCount?: number
}

function baseDir(): string {
  return path.join(config.storage.dataPath, OSINT_DIR)
}

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true })
}

function historyPath(): string {
  const dir = baseDir()
  ensureDir(dir)
  return path.join(dir, HISTORY_FILE)
}

function watchlistPath(): string {
  const dir = baseDir()
  ensureDir(dir)
  return path.join(dir, WATCHLIST_FILE)
}

/* -------------------------------------------------------------------------- */
/*                              Credenciais / REST                            */
/* -------------------------------------------------------------------------- */

function resolveCredential(tokenId?: string): Credential | null {
  const tokens = storage.getTokens()

  if (tokenId) {
    const direct = storage.getTokenById(tokenId)
    if (direct?.token) return { tokenId: direct.id, value: direct.token }
  }

  const active = discord.getActiveToken()
  if (active) {
    const match = tokens.find((t) => t.token === active)
    return { tokenId: match?.id || discord.getSelectedTokenId() || 'active', value: active }
  }

  const selected = discord.getSelectedTokenId()
  if (selected) {
    const match = storage.getTokenById(selected)
    if (match?.token) return { tokenId: match.id, value: match.token }
  }

  const first = tokens[0]
  if (first?.token) return { tokenId: first.id, value: first.token }

  return null
}

export function resolveOsintCredential(tokenId?: string): { tokenId: string; value: string } | null {
  return resolveCredential(tokenId)
}

export interface RestResponse<T = any> {
  status: number
  data: T | null
  error: string | null
}

/**
 * GET autenticado na API do Discord com retry de rate limit.
 * Retorna o status HTTP para permitir fallbacks inteligentes.
 */
export async function restGetRaw<T = any>(token: string, endpoint: string, attempt = 0): Promise<RestResponse<T>> {
  try {
    const res = await fetch(`${DISCORD_API}${endpoint}`, {
      headers: {
        Authorization: token,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'X-Discord-Locale': 'pt-BR',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (res.status === 429 && attempt < 3) {
      const body = (await res.json().catch(() => null)) as any
      const wait = Math.min(8000, Math.ceil((body?.retry_after ?? 1) * 1000) + 120)
      await new Promise((resolve) => setTimeout(resolve, wait))
      return restGetRaw<T>(token, endpoint, attempt + 1)
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as any
      logger.debug('OSINT', `REST ${endpoint} -> ${res.status} ${body?.message || ''}`)
      return { status: res.status, data: null, error: body?.message || `HTTP ${res.status}` }
    }

    return { status: res.status, data: (await res.json()) as T, error: null }
  } catch (err) {
    logger.debug('OSINT', `REST ${endpoint} falhou: ${err}`)
    return { status: 0, data: null, error: err instanceof Error ? err.message : 'network' }
  }
}

export async function osintRestGet<T = any>(token: string, endpoint: string): Promise<T | null> {
  const res = await restGetRaw<T>(token, endpoint)
  return res.data
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return out
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ])
}

function tryGetClient(): any | null {
  try {
    return discord.getActiveClient()
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Histórico                                 */
/* -------------------------------------------------------------------------- */

function readHistory(userId: string): OsintSnapshot[] {
  const file = historyPath()
  if (!fs.existsSync(file)) return []
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
  const out: OsintSnapshot[] = []
  for (const line of lines) {
    try {
      const item = JSON.parse(line)
      if (item?.userId === userId) out.push(item)
    } catch {}
  }
  return out
}

function appendHistory(snapshot: OsintSnapshot) {
  const file = historyPath()
  const existing = readHistory(snapshot.userId)
  const last = existing[existing.length - 1]
  const changed =
    !last ||
    last.username !== snapshot.username ||
    last.globalName !== snapshot.globalName ||
    last.avatarHash !== snapshot.avatarHash ||
    last.bannerHash !== snapshot.bannerHash

  if (!changed) return existing

  fs.appendFileSync(file, JSON.stringify(snapshot) + '\n', 'utf8')
  return [...existing, snapshot]
}

export function getHistory(userId: string) {
  return readHistory(userId)
}

/* -------------------------------------------------------------------------- */
/*                              Watchlist (tracking)                          */
/* -------------------------------------------------------------------------- */

export function getWatchlist(): string[] {
  const file = watchlistPath()
  if (!fs.existsSync(file)) return []
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(data) ? data.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

function saveWatchlist(ids: string[]) {
  fs.writeFileSync(watchlistPath(), JSON.stringify(Array.from(new Set(ids)), null, 2), 'utf8')
}

export function isTracked(userId: string): boolean {
  return getWatchlist().includes(userId)
}

export function addToWatchlist(userId: string): string[] {
  if (!/^\d{15,21}$/.test(userId)) {
    throw Object.assign(new Error('ID de usuário inválido'), { statusCode: 400 })
  }
  const list = getWatchlist()
  if (!list.includes(userId)) list.push(userId)
  saveWatchlist(list)
  return list
}

export function removeFromWatchlist(userId: string): string[] {
  const list = getWatchlist().filter((id) => id !== userId)
  saveWatchlist(list)
  return list
}

/* -------------------------------------------------------------------------- */
/*                                    Assets                                  */
/* -------------------------------------------------------------------------- */

function extFromUrl(url: string, fallback = 'png'): string {
  try {
    const clean = new URL(url).pathname.split('.').pop()?.toLowerCase()
    if (clean && clean.length <= 5) return clean
  } catch {}
  return fallback
}

async function downloadTo(url: string, destPath: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!res.ok) return false
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0) return false
    fs.writeFileSync(destPath, buf)
    return true
  } catch (err) {
    logger.warn('OSINT', `Falha ao baixar ${url}: ${err}`)
    return false
  }
}

function userAssetsDir(userId: string): string {
  const dir = path.join(baseDir(), ASSETS_DIR, userId)
  ensureDir(dir)
  return dir
}

export async function saveUserAssets(userId: string, user: any) {
  const dir = userAssetsDir(userId)
  const saved: { kind: string; file: string; url: string; savedAt: string }[] = []

  const avatarUrl = user?.displayAvatarURL?.({ dynamic: true, size: 1024 })
    || (user?.avatar ? avatarUrlForHash(userId, user.avatar) : null)
  const bannerUrl = user?.bannerURL?.({ dynamic: true, size: 1024 })
    || (user?.banner ? bannerUrlForHash(userId, user.banner) : null)

  const targets: Array<{ kind: string; url: string | null; hash: string | null }> = [
    { kind: 'avatar', url: avatarUrl, hash: user?.avatar || null },
    { kind: 'banner', url: bannerUrl, hash: user?.banner || null },
  ]

  for (const target of targets) {
    if (!target.url) continue
    const ext = extFromUrl(target.url, target.hash?.startsWith?.('a_') ? 'gif' : 'png')
    const filename = `${target.kind}-${target.hash || 'current'}.${ext}`
    const dest = path.join(dir, filename)
    if (!fs.existsSync(dest)) {
      const ok = await downloadTo(target.url, dest)
      if (!ok) continue
    }
    saved.push({ kind: target.kind, file: filename, url: target.url, savedAt: new Date().toISOString() })
  }

  return saved
}

export function listUserAssets(userId: string) {
  const dir = path.join(baseDir(), ASSETS_DIR, userId)
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('.'))
    .map((file) => {
      const stat = fs.statSync(path.join(dir, file))
      return { file, kind: file.startsWith('banner') ? 'banner' : 'avatar', size: stat.size, savedAt: stat.mtime.toISOString() }
    })
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

export function resolveUserAsset(userId: string, filename: string): string | null {
  const safe = path.basename(filename)
  const full = path.join(baseDir(), ASSETS_DIR, userId, safe)
  if (!fs.existsSync(full)) return null
  return full
}

function avatarUrlForHash(userId: string, hash: string): string {
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/avatars/${userId}/${hash}.${ext}?size=1024`
}

function bannerUrlForHash(userId: string, hash: string): string {
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/banners/${userId}/${hash}.${ext}?size=1024`
}

function decorationUrlForAsset(asset: string): string {
  const ext = asset.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/avatar-decoration-presets/${asset}.${ext}?size=240`
}

async function saveAvatarHash(userId: string, hash: string): Promise<string | null> {
  const dir = userAssetsDir(userId)
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  const filename = `avatar-${hash}.${ext}`
  const dest = path.join(dir, filename)
  if (fs.existsSync(dest)) return filename
  const ok = await downloadTo(avatarUrlForHash(userId, hash), dest)
  return ok ? filename : null
}

/* -------------------------------------------------------------------------- */
/*                          Timeline de avatares / nomes                      */
/* -------------------------------------------------------------------------- */

export async function buildAvatarTimeline(userId: string): Promise<AvatarTimelineEntry[]> {
  const timeline = new Map<string, AvatarTimelineEntry>()

  const add = (hash: string | null | undefined, when: string, source: string) => {
    if (!hash || hash.length < 8) return
    const existing = timeline.get(hash)
    if (existing) {
      if (when < existing.firstSeen) existing.firstSeen = when
      if (when > existing.lastSeen) existing.lastSeen = when
      if (!existing.sources.includes(source)) existing.sources.push(source)
      return
    }
    timeline.set(hash, {
      hash,
      url: avatarUrlForHash(userId, hash),
      localFile: null,
      firstSeen: when,
      lastSeen: when,
      sources: [source],
    })
  }

  for (const snap of readHistory(userId)) {
    add(snap.avatarHash, snap.capturedAt, 'snapshot')
  }

  const dir = path.join(baseDir(), ASSETS_DIR, userId)
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir)) {
      const match = file.match(/^avatar-(.+)\.(png|gif)$/)
      if (!match) continue
      const stat = fs.statSync(path.join(dir, file))
      add(match[1], stat.mtime.toISOString(), 'asset')
    }
  }

  try {
    const messages = monitoringStorage.getUserMessages(userId, undefined, MAX_MESSAGES_SCAN)
    for (const msg of messages) {
      add((msg as any).authorAvatar, msg.timestamp, 'mensagem')
    }
  } catch {}

  const entries = Array.from(timeline.values()).sort((a, b) => a.firstSeen.localeCompare(b.firstSeen))

  for (const entry of entries) {
    entry.localFile = await saveAvatarHash(userId, entry.hash)
  }

  return entries
}

export async function buildUsernameTimeline(userId: string) {
  const seen = new Map<string, { username: string; firstSeen: string; lastSeen: string; sources: string[] }>()

  const add = (username: string | null | undefined, when: string, source: string) => {
    if (!username) return
    const existing = seen.get(username)
    if (existing) {
      if (when < existing.firstSeen) existing.firstSeen = when
      if (when > existing.lastSeen) existing.lastSeen = when
      if (!existing.sources.includes(source)) existing.sources.push(source)
      return
    }
    seen.set(username, { username, firstSeen: when, lastSeen: when, sources: [source] })
  }

  for (const snap of readHistory(userId)) {
    add(snap.username, snap.capturedAt, 'snapshot')
  }
  try {
    const messages = monitoringStorage.getUserMessages(userId, undefined, MAX_MESSAGES_SCAN)
    for (const msg of messages) {
      add(msg.username, msg.timestamp, 'mensagem')
    }
  } catch {}

  return Array.from(seen.values()).sort((a, b) => a.firstSeen.localeCompare(b.firstSeen))
}

/* -------------------------------------------------------------------------- */
/*                            Perfil via REST (sem gateway)                   */
/* -------------------------------------------------------------------------- */

interface MyGuildCache {
  at: number
  guilds: GuildLite[]
}

const guildCache = new Map<string, MyGuildCache>()

async function getMyGuilds(token: string, force = false): Promise<GuildLite[]> {
  const entry = guildCache.get(token)
  if (!force && entry && Date.now() - entry.at < 60_000) return entry.guilds

  const res = await restGetRaw<any[]>(token, '/users/@me/guilds')
  const guilds = (Array.isArray(res.data) ? res.data : []).map((g) => ({
    id: String(g.id),
    name: String(g.name || g.id),
    icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.${String(g.icon).startsWith('a_') ? 'gif' : 'png'}?size=128` : null,
    owner: !!g.owner,
    memberCount: g.approximate_member_count,
  }))

  guildCache.set(token, { at: Date.now(), guilds })
  return guilds
}

interface ProfileBundle {
  user: any
  profile: any
  mutualGuilds: Array<{ id: string; nick?: string | null }>
  source: 'profile' | 'user' | 'gateway'
}

/**
 * Busca o perfil do alvo.
 * O endpoint /users/:id foi restringido pelo Discord (403 para user tokens),
 * então /users/:id/profile é a fonte principal. O gateway é o último recurso.
 */
async function fetchProfileBundle(token: string, userId: string): Promise<ProfileBundle | null> {
  const profile = await restGetRaw<any>(token, `/users/${userId}/profile`)
  if (profile.data?.user) {
    return {
      user: profile.data.user,
      profile: profile.data,
      mutualGuilds: Array.isArray(profile.data.mutual_guilds) ? profile.data.mutual_guilds : [],
      source: 'profile',
    }
  }

  const direct = await restGetRaw<any>(token, `/users/${userId}`)
  if (direct.data?.id) {
    return { user: direct.data, profile: null, mutualGuilds: [], source: 'user' }
  }

  const client = tryGetClient()
  if (client) {
    const fetched = await client.users.fetch(userId, { force: true }).catch(() => null)
    if (fetched) {
      return {
        user: {
          id: fetched.id,
          username: fetched.username,
          global_name: fetched.globalName,
          avatar: fetched.avatar,
          banner: fetched.banner,
          accent_color: fetched.accentColor,
          bot: fetched.bot,
          system: fetched.system,
          public_flags: fetched.publicFlags?.bitfield,
          avatar_decoration_data: fetched.avatarDecorationData ? { asset: fetched.avatarDecorationData.asset } : null,
        },
        profile: null,
        mutualGuilds: [],
        source: 'gateway',
      }
    }
  }

  return null
}

function normalizeUser(userId: string, raw: any) {
  const avatarHash: string | null = raw?.avatar || null
  const bannerHash: string | null = raw?.banner || null
  return {
    userId,
    id: userId,
    username: raw?.username || `user-${userId}`,
    globalName: raw?.global_name || null,
    avatarHash,
    avatarUrl: avatarHash ? avatarUrlForHash(userId, avatarHash) : null,
    bannerHash,
    bannerUrl: bannerHash ? bannerUrlForHash(userId, bannerHash) : null,
    accentColor: raw?.accent_color ?? null,
    avatarDecoration: raw?.avatar_decoration_data?.asset
      ? decorationUrlForAsset(raw.avatar_decoration_data.asset)
      : null,
    bot: !!raw?.bot,
    system: !!raw?.system,
    publicFlags: raw?.public_flags ?? 0,
    clan: raw?.clan || raw?.primary_guild || null,
  }
}

interface GuildMemberInfo {
  id: string
  name: string
  icon: string | null
  nick: string | null
  joinedAt: string | null
  premiumSince: string | null
  roles: string[]
  roleCount: number
  avatar: string | null
  banner: string | null
  timedOutUntil: string | null
  memberCount: number
}

async function fetchGuildMember(token: string, userId: string, guild: GuildLite): Promise<GuildMemberInfo | null> {
  const res = await restGetRaw<any>(token, `/guilds/${guild.id}/members/${userId}`)
  if (!res.data) return null
  const member = res.data
  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    nick: member.nick || null,
    joinedAt: member.joined_at || null,
    premiumSince: member.premium_since || null,
    roles: Array.isArray(member.roles) ? member.roles : [],
    roleCount: Array.isArray(member.roles) ? member.roles.length : 0,
    avatar: member.avatar
      ? `https://cdn.discordapp.com/guilds/${guild.id}/users/${userId}/avatars/${member.avatar}.${String(member.avatar).startsWith('a_') ? 'gif' : 'png'}?size=256`
      : null,
    banner: member.banner
      ? `https://cdn.discordapp.com/guilds/${guild.id}/users/${userId}/banners/${member.banner}.png?size=600`
      : null,
    timedOutUntil: member.communication_disabled_until || null,
    memberCount: guild.memberCount ?? 0,
  }
}

interface SearchHit {
  id: string
  channelId: string
  channelName: string | null
  guildId: string
  guildName: string
  content: string
  timestamp: string
  author: { id: string; username: string; globalName: string | null; avatar: string | null }
  attachments: Array<{ id: string; name: string; url: string; size: number; contentType: string | null }>
  embeds: number
  mentions: Array<{ id: string; username: string }>
  referencedAuthor: { id: string; username: string } | null
  jumpUrl: string
  type: number
}

function normalizeSearchMessage(raw: any, guild: { id: string; name: string }, channelNames: Map<string, string>): SearchHit {
  const channelId = String(raw.channel_id)
  return {
    id: String(raw.id),
    channelId,
    channelName: channelNames.get(channelId) || null,
    guildId: guild.id,
    guildName: guild.name,
    content: raw.content || '',
    timestamp: raw.timestamp,
    author: {
      id: String(raw.author?.id || ''),
      username: raw.author?.username || 'desconhecido',
      globalName: raw.author?.global_name || null,
      avatar: raw.author?.avatar
        ? avatarUrlForHash(String(raw.author.id), raw.author.avatar)
        : null,
    },
    attachments: (raw.attachments || []).map((a: any) => ({
      id: String(a.id),
      name: a.filename || a.name || 'arquivo',
      url: a.url,
      size: Number(a.size || 0),
      contentType: a.content_type || null,
    })),
    embeds: Array.isArray(raw.embeds) ? raw.embeds.length : 0,
    mentions: (raw.mentions || []).map((m: any) => ({ id: String(m.id), username: m.username || m.global_name || String(m.id) })),
    referencedAuthor: raw.referenced_message?.author
      ? { id: String(raw.referenced_message.author.id), username: raw.referenced_message.author.username || 'desconhecido' }
      : null,
    jumpUrl: `https://discord.com/channels/${guild.id}/${channelId}/${raw.id}`,
    type: Number(raw.type || 0),
  }
}

async function getChannelNames(token: string, guildId: string): Promise<Map<string, string>> {
  const res = await restGetRaw<any[]>(token, `/guilds/${guildId}/channels`)
  const map = new Map<string, string>()
  if (Array.isArray(res.data)) {
    for (const ch of res.data) {
      if (ch?.id && ch?.name) map.set(String(ch.id), String(ch.name))
    }
  }
  return map
}

interface GuildSearchResult {
  guild: { id: string; name: string }
  total: number
  hits: SearchHit[]
}

async function searchGuildMessages(
  token: string,
  guild: { id: string; name: string },
  userId: string,
  options: { has?: string; content?: string; channelId?: string; limit: number },
): Promise<GuildSearchResult> {
  const hits: SearchHit[] = []
  let total = 0
  let channelNames: Map<string, string> | null = null

  const maxPages = Math.max(1, Math.ceil(options.limit / SEARCH_PAGE_SIZE))
  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams()
    params.set('author_id', userId)
    params.set('offset', String(page * SEARCH_PAGE_SIZE))
    params.set('sort_by', 'timestamp')
    params.set('sort_order', 'desc')
    if (options.has && options.has !== 'any') params.set('has', options.has)
    if (options.content) params.set('content', options.content)
    if (options.channelId) params.set('channel_id', options.channelId)

    const res = await restGetRaw<any>(token, `/guilds/${guild.id}/messages/search?${params.toString()}`)
    if (!res.data) break
    total = Number(res.data.total_results || 0)

    if (!channelNames) channelNames = await getChannelNames(token, guild.id).catch(() => new Map())

    const groups: any[] = Array.isArray(res.data.messages) ? res.data.messages : []
    for (const group of groups) {
      const list = Array.isArray(group) ? group : [group]
      const raw = list.find((m) => String(m?.author?.id) === userId) || list[0]
      if (!raw) continue
      hits.push(normalizeSearchMessage(raw, guild, channelNames))
      if (hits.length >= options.limit) break
    }

    if (hits.length >= options.limit || (page + 1) * SEARCH_PAGE_SIZE >= total) break
    await sleep(320 + Math.floor(Math.random() * 180))
  }

  return { guild, total, hits }
}

/* -------------------------------------------------------------------------- */
/*                                 Deep lookup                                */
/* -------------------------------------------------------------------------- */

export async function deepLookup(userId: string, tokenId?: string) {
  if (!/^\d{15,21}$/.test(userId)) {
    throw Object.assign(new Error('ID de usuário inválido'), { statusCode: 400 })
  }

  const cred = resolveCredential(tokenId)
  if (!cred) {
    throw Object.assign(new Error('Nenhuma conta disponível. Adicione uma conta para consultar.'), { statusCode: 400 })
  }

  const bundle = await fetchProfileBundle(cred.value, userId)
  if (!bundle) {
    throw Object.assign(new Error('Usuário não encontrado no Discord (perfil privado ou ID inválido).'), { statusCode: 404 })
  }

  const user = normalizeUser(userId, bundle.user)
  const snapshot: OsintSnapshot = {
    userId,
    username: user.username,
    globalName: user.globalName,
    avatarHash: user.avatarHash,
    avatarUrl: user.avatarUrl,
    bannerHash: user.bannerHash,
    bannerUrl: user.bannerUrl,
    capturedAt: new Date().toISOString(),
  }
  const history = appendHistory(snapshot)

  const myGuilds = await getMyGuilds(cred.value).catch(() => [] as GuildLite[])
  const guildById = new Map(myGuilds.map((g) => [g.id, g]))

  const mutualIds = new Set<string>(bundle.mutualGuilds.map((g) => String(g.id)))
  const nickById = new Map<string, string | null>()
  for (const g of bundle.mutualGuilds) nickById.set(String(g.id), g.nick ?? null)

  let commonGuilds: GuildMemberInfo[] = []
  if (mutualIds.size > 0) {
    commonGuilds = await withTimeout(
      mapLimit(Array.from(mutualIds).slice(0, 10), 3, async (gid) => {
        const guild = guildById.get(gid) || { id: gid, name: `Servidor ${gid}`, icon: null }
        return fetchGuildMember(cred.value, userId, guild)
      }),
      SCAN_BUDGET_MS,
      [] as Array<GuildMemberInfo | null>,
    ).then((list) => list.filter(Boolean) as GuildMemberInfo[])
  }

  // Estatísticas de mensagens e amostra recente por servidor em comum
  const searchTargets = commonGuilds.slice(0, 5).map((g) => ({ id: g.id, name: g.name }))
  const guildSearches = searchTargets.length > 0
    ? await withTimeout(
        mapLimit(searchTargets, 4, async (guild) => {
          const res = await searchGuildMessages(cred.value, guild, userId, { limit: 3 })
          return res
        }),
        SCAN_BUDGET_MS,
        [] as GuildSearchResult[],
      )
    : []

  const messageStatsByGuild = guildSearches.map((s) => ({
    guildId: s.guild.id,
    guildName: s.guild.name,
    messages: s.total,
    sampled: s.hits.length,
  }))
  const totalMessages = messageStatsByGuild.reduce((sum, g) => sum + g.messages, 0)

  const recentMessages = guildSearches
    .flatMap((s) => s.hits)
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 12)

  // Interações prováveis: autores mencionados/respostas nas mensagens do alvo
  const interactionCounts = new Map<string, { id: string; username: string; count: number }>()
  for (const msg of guildSearches.flatMap((s) => s.hits)) {
    for (const m of msg.mentions) {
      if (!m.id || m.id === userId) continue
      const cur = interactionCounts.get(m.id)
      if (cur) cur.count++
      else interactionCounts.set(m.id, { id: m.id, username: m.username, count: 1 })
    }
    if (msg.referencedAuthor && msg.referencedAuthor.id !== userId) {
      const r = msg.referencedAuthor
      const cur = interactionCounts.get(r.id)
      if (cur) cur.count++
      else interactionCounts.set(r.id, { id: r.id, username: r.username, count: 1 })
    }
  }
  const interactions = Array.from(interactionCounts.values()).sort((a, b) => b.count - a.count).slice(0, 12)

  // Badges, contas conectadas, bio e decorações
  const userProfile = bundle.profile?.user_profile || {}
  const badges = bundle.profile?.badges
    ? processProfileBadges(bundle.profile.badges, bundle.profile.premium_since, bundle.profile.premium_guild_since)
    : []

  // Amigos mútuos: amigos que dividem algum dos servidores em comum
  let mutualFriends: any[] = []
  try {
    const relationships = await restGetRaw<any[]>(cred.value, '/users/@me/relationships')
    if (Array.isArray(relationships.data) && commonGuilds.length > 0) {
      const friends = relationships.data
        .filter((r) => r?.type === 1 && r?.user?.id)
        .slice(0, 6)
        .map((r) => r.user)
      if (friends.length > 0) {
        const checks = await withTimeout(
          mapLimit(friends, 6, async (friend) => {
            for (const guild of commonGuilds.slice(0, 2)) {
              const res = await restGetRaw<any>(cred.value, `/guilds/${guild.id}/members/${friend.id}`)
              if (res.data) {
                return {
                  id: String(friend.id),
                  username: friend.username,
                  globalName: friend.global_name || null,
                  avatar: friend.avatar ? avatarUrlForHash(String(friend.id), friend.avatar) : null,
                  guildId: guild.id,
                  guildName: guild.name,
                }
              }
            }
            return null
          }),
          SCAN_BUDGET_MS,
          [] as Array<any | null>,
        )
        mutualFriends = checks.filter(Boolean)
      }
    }
  } catch {}

  const [assets, avatarHistory, usernameTimeline] = await Promise.all([
    saveUserAssets(userId, bundle.user).catch(() => []),
    withTimeout(buildAvatarTimeline(userId), SCAN_BUDGET_MS, [] as AvatarTimelineEntry[]),
    withTimeout(buildUsernameTimeline(userId), SCAN_BUDGET_MS, [] as any[]),
  ])

  let monitoringInteractions: unknown = null
  try {
    if (monitoringStorage.getUsers().some((u) => u.userId === userId)) {
      monitoringInteractions = monitoringService.getInteractions(userId)
    }
  } catch {}

  const createdAtMs = Number(BigInt(userId) >> BigInt(22)) + 1420070400000
  const createdAt = new Date(createdAtMs)
  const ageDays = Math.floor((Date.now() - createdAtMs) / 86_400_000)

  return {
    user: { ...user, capturedAt: snapshot.capturedAt },
    profile: {
      bio: userProfile.bio || null,
      pronouns: userProfile.pronouns || null,
      banner: user.bannerUrl,
      accentColor: bundle.profile?.user?.accent_color ?? user.accentColor ?? null,
      themeColors: userProfile.theme_colors || [],
      profileEffect: userProfile.profile_effect || null,
      premiumType: bundle.profile?.premium_type ?? 0,
      premiumSince: bundle.profile?.premium_since || null,
      premiumGuildSince: bundle.profile?.premium_guild_since || null,
      badges,
      guildBadges: bundle.profile?.guild_badges || [],
      widgets: bundle.profile?.widgets || [],
      connectedAccounts: bundle.profile?.connected_accounts || [],
      avatarDecoration: user.avatarDecoration,
      legacyUsername: bundle.profile?.legacy_username || null,
      source: bundle.source,
    },
    account: {
      createdAt: createdAt.toISOString(),
      ageDays,
      ageYears: Number((ageDays / 365).toFixed(1)),
    },
    history,
    avatarHistory,
    usernameTimeline,
    assets,
    commonGuilds: commonGuilds.map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      nick: g.nick || nickById.get(g.id) || null,
      joinedAt: g.joinedAt,
      premiumSince: g.premiumSince,
      rolesCount: g.roleCount,
      timedOutUntil: g.timedOutUntil,
      memberCount: g.memberCount,
      avatar: g.avatar,
      banner: g.banner,
    })),
    messageStats: {
      total: totalMessages,
      guilds: messageStatsByGuild,
    },
    recentMessages,
    relations: interactions,
    interactions,
    mutualFriends,
    monitoringInteractions,
    tracking: isTracked(userId),
    stats: {
      avatarCount: avatarHistory.length,
      usernameCount: usernameTimeline.length,
      guildCount: commonGuilds.length,
      relationCount: interactions.length,
      messageCount: totalMessages,
    },
  }
}

/**
 * Timeline rápida (perfil + histórico local, sem varredura de servidores).
 */
export async function lookupAvatars(userId: string, tokenId?: string) {
  if (!/^\d{15,21}$/.test(userId)) {
    throw Object.assign(new Error('ID de usuário inválido'), { statusCode: 400 })
  }

  const cred = resolveCredential(tokenId)
  const bundle = cred ? await fetchProfileBundle(cred.value, userId) : null
  const user = bundle ? normalizeUser(userId, bundle.user) : null

  if (user && cred) {
    appendHistory({
      userId,
      username: user.username,
      globalName: user.globalName,
      avatarHash: user.avatarHash,
      avatarUrl: user.avatarUrl,
      bannerHash: user.bannerHash,
      bannerUrl: user.bannerUrl,
      capturedAt: new Date().toISOString(),
    })
    await saveUserAssets(userId, bundle!.user).catch(() => {})
  }

  const [avatarHistory, usernameTimeline] = await Promise.all([
    buildAvatarTimeline(userId),
    buildUsernameTimeline(userId),
  ])

  return {
    user,
    profile: bundle?.profile
      ? {
          bio: bundle.profile.user_profile?.bio || null,
          pronouns: bundle.profile.user_profile?.pronouns || null,
          badges: bundle.profile.badges
            ? processProfileBadges(bundle.profile.badges, bundle.profile.premium_since, bundle.profile.premium_guild_since)
            : [],
          connectedAccounts: bundle.profile.connected_accounts || [],
        }
      : null,
    avatarHistory,
    usernameTimeline,
    tracking: isTracked(userId),
  }
}

/**
 * Captura um snapshot do usuário e salva avatar/banner atuais.
 */
export async function captureSnapshot(userId: string) {
  if (!/^\d{15,21}$/.test(userId)) return null

  const cred = resolveCredential()
  const bundle = cred ? await fetchProfileBundle(cred.value, userId) : null
  if (!bundle) return null

  const user = normalizeUser(userId, bundle.user)
  const snapshot: OsintSnapshot = {
    userId,
    username: user.username,
    globalName: user.globalName,
    avatarHash: user.avatarHash,
    avatarUrl: user.avatarUrl,
    bannerHash: user.bannerHash,
    bannerUrl: user.bannerUrl,
    capturedAt: new Date().toISOString(),
  }

  appendHistory(snapshot)
  if (cred) await saveUserAssets(userId, bundle.user).catch(() => {})
  return snapshot
}

/* -------------------------------------------------------------------------- */
/*                          Busca de mensagens do alvo                        */
/* -------------------------------------------------------------------------- */

export interface MessageSearchOptions {
  guildId?: string
  channelId?: string
  has?: string
  content?: string
  limit?: number
}

/**
 * Puxa mensagens de um usuário em servidores em comum usando a busca nativa
 * do Discord (funciona via REST, sem gateway). Suporta filtros de mídia,
 * arquivo, link, embed e palavra-chave.
 */
export async function searchUserMessages(userId: string, options: MessageSearchOptions = {}, tokenId?: string) {
  if (!/^\d{15,21}$/.test(userId)) {
    throw Object.assign(new Error('ID de usuário inválido'), { statusCode: 400 })
  }

  const cred = resolveCredential(tokenId)
  if (!cred) {
    throw Object.assign(new Error('Nenhuma conta disponível. Adicione uma conta para consultar.'), { statusCode: 400 })
  }

  const limit = Math.max(1, Math.min(options.limit ?? 100, 500))
  const myGuilds = await getMyGuilds(cred.value)
  let targets = myGuilds.map((g) => ({ id: g.id, name: g.name }))

  if (options.guildId) {
    const found = targets.find((g) => g.id === options.guildId)
    targets = found ? [found] : [{ id: options.guildId, name: options.guildId }]
  }

  if (targets.length === 0) {
    return { total: 0, fetched: 0, messages: [], guilds: [], filters: options }
  }

  const perGuild = Math.max(SEARCH_PAGE_SIZE, Math.min(Math.ceil(limit / targets.length), 150))
  const results = await withTimeout(
    mapLimit(targets, 3, async (guild) => {
      try {
        return await searchGuildMessages(cred.value, guild, userId, {
          has: options.has,
          content: options.content,
          channelId: options.channelId,
          limit: perGuild,
        })
      } catch {
        return { guild, total: 0, hits: [] } as GuildSearchResult
      }
    }),
    60_000,
    [] as GuildSearchResult[],
  )

  const messages = results
    .flatMap((r) => r.hits)
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, limit)

  return {
    total: results.reduce((sum, r) => sum + r.total, 0),
    fetched: messages.length,
    messages,
    guilds: results.map((r) => ({
      guildId: r.guild.id,
      guildName: r.guild.name,
      total: r.total,
      sampled: r.hits.length,
    })),
    filters: {
      guildId: options.guildId || null,
      channelId: options.channelId || null,
      has: options.has || 'any',
      content: options.content || null,
      limit,
    },
    tracking: isTracked(userId),
  }
}

/* -------------------------------------------------------------------------- */
/*                                   Scraper                                  */
/* -------------------------------------------------------------------------- */

export interface ScraperConfig {
  guildId?: string
  channelId?: string
  extensions?: string[]
  limit?: number
  maxSizeMB?: number
  maxChannels?: number
}

export async function scanFiles(cfg: ScraperConfig) {
  const client = tryGetClient()
  if (!client) throw Object.assign(new Error('Nenhuma conta conectada ao gateway'), { statusCode: 400 })

  const exts = (cfg.extensions && cfg.extensions.length > 0 ? cfg.extensions : DEFAULT_SCRAPER_EXTS)
    .map((e) => (e.startsWith('.') ? e.toLowerCase() : '.' + e.toLowerCase()))
  const limit = Math.max(1, Math.min(cfg.limit ?? 100, 500))
  const maxBytes = Math.max(1, cfg.maxSizeMB ?? 10) * 1024 * 1024
  const maxChannels = Math.max(1, Math.min(cfg.maxChannels ?? 5, 20))

  const channelIds: string[] = []
  if (cfg.channelId) {
    channelIds.push(cfg.channelId)
  } else if (cfg.guildId) {
    const guild = client.guilds.cache.get(cfg.guildId) || await client.guilds.fetch(cfg.guildId).catch(() => null)
    if (!guild) throw Object.assign(new Error('Servidor não encontrado'), { statusCode: 404 })
    for (const ch of guild.channels.cache.values()) {
      if (ch.type === 'GUILD_TEXT' && ch.viewable !== false) channelIds.push(ch.id)
      if (channelIds.length >= maxChannels) break
    }
  } else {
    throw Object.assign(new Error('Informe guildId ou channelId'), { statusCode: 400 })
  }

  const saved: Array<{ name: string; ext: string; size: number; channelId: string; channelName: string; url: string; savedTo: string }> = []
  const outRoot = path.join(baseDir(), SCRAPED_DIR)
  ensureDir(outRoot)

  for (const channelId of channelIds) {
    const channel = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null)
    if (!channel?.messages?.fetch) continue

    let messages: any
    try {
      messages = await channel.messages.fetch({ limit })
    } catch {
      continue
    }

    const outDir = path.join(outRoot, channelId)
    ensureDir(outDir)

    for (const message of messages.values()) {
      for (const attachment of message.attachments?.values?.() || []) {
        const name = attachment.name || `file-${attachment.id}`
        const ext = path.extname(name).toLowerCase()
        if (!exts.includes(ext)) continue
        if (Number(attachment.size || 0) > maxBytes) continue

        const safeName = `${message.id}-${path.basename(name).replace(/[^\w.\-]/g, '_')}`
        const dest = path.join(outDir, safeName)
        if (!fs.existsSync(dest)) {
          const ok = await downloadTo(attachment.url, dest)
          if (!ok) continue
        }

        saved.push({
          name,
          ext,
          size: Number(attachment.size || 0),
          channelId,
          channelName: (channel as any).name || channelId,
          url: attachment.url,
          savedTo: dest,
        })
      }
    }
  }

  logger.info('OSINT', `Auto-scraper: ${saved.length} arquivo(s) coletado(s)`)
  return { total: saved.length, files: saved, extensions: exts }
}
