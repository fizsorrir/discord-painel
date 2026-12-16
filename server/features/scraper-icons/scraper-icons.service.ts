import { storage } from '../../services/storage.service'
import { discord } from '../../services/discord.service'
import { taskManager } from '../../services/task-manager.service'
import { safety } from '../../services/safety.service'
import { sleep, chunkArray } from '../../utils/helpers'
import { logger } from '../../core/logger'
import { stats } from '../../services/stats.service'
import type { ScraperIconsConfig } from '../../../src/types/tools'

const API = 'https://discord.com/api/v10'
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MIN_OPERATION_DELAY_MS = 150

interface ScrapeCtx {
  token: string
  tokenId: string
}

function resolveToken(cfg: ScraperIconsConfig): ScrapeCtx {
  const byId = cfg.tokenId ? storage.getTokenById(cfg.tokenId) : undefined
  if (byId?.token) return { token: byId.token, tokenId: byId.id }
  const active = discord.getActiveToken()
  if (active) return { token: active, tokenId: cfg.tokenId || 'active' }
  throw Object.assign(new Error('Conecte uma conta para usar o scraper.'), { statusCode: 400 })
}

async function rest(ctx: ScrapeCtx, pathname: string, init: RequestInit = {}, attempt = 0): Promise<any> {
  const res = await fetch(`${API}${pathname}`, {
    ...init,
    headers: {
      Authorization: ctx.token,
      'User-Agent': BROWSER_UA,
      'X-Discord-Locale': 'pt-BR',
      ...(init.headers || {}),
    },
  })
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}))
    const retry = Number((body as any)?.retry_after ?? 1) * 1000
    safety.noteRateLimit(ctx.tokenId, retry)
    if (attempt < 6) {
      await sleep(Math.min(retry + 200, 20_000))
      return rest(ctx, pathname, init, attempt + 1)
    }
    throw new Error('Rate limit persistente')
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw Object.assign(new Error(`Discord ${res.status}: ${text.slice(0, 160)}`), { statusCode: res.status })
  }
  if (res.status === 204) return null
  return res.json().catch(() => null)
}

function extOf(url: string): string {
  const clean = url.split('?')[0].toLowerCase()
  const match = clean.match(/\.([a-z0-9]{2,5})$/)
  if (match) return match[1]
  if (clean.includes('.gif')) return 'gif'
  return 'png'
}

function isValidFileType(url: string, tipoArquivo: string): boolean {
  const clean = url.split('?')[0].toLowerCase()
  const ext = extOf(clean)
  switch (tipoArquivo) {
    case 'png/jpg': return ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp'
    case 'gif': return ext === 'gif'
    case 'todos': return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)
    default: return false
  }
}

function validateWebhookUrl(webhookUrl: string): string {
  try {
    const parsed = new URL(webhookUrl.trim())
    const host = parsed.hostname.toLowerCase()
    const validHost = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'].includes(host)
    if (parsed.protocol !== 'https:' || !validHost || !/^\/api\/(v\d+\/)?webhooks\/\d+\/[^/]+/.test(parsed.pathname)) {
      throw new Error('invalid')
    }
    return parsed.toString()
  } catch {
    throw Object.assign(new Error('URL de webhook inválida. Use um webhook HTTPS do Discord.'), { statusCode: 400 })
  }
}

async function baixarImagem(url: string, index: number): Promise<{ buffer: Buffer; name: string; type: string }> {
  const response = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`Falha ao baixar imagem (${response.status})`)
  const buffer = Buffer.from(await response.arrayBuffer())
  const ext = extOf(url)
  const type = ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png'
  return { buffer, name: `image-${index}.${ext === 'jpeg' ? 'jpg' : ext}`, type }
}

async function enviarViaWebhook(webhookUrl: string, imageUrls: string[], delay: number): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const formData = new FormData()
    for (let i = 0; i < imageUrls.length; i++) {
      const file = await baixarImagem(imageUrls[i], i)
      formData.append(`files[${i}]`, new Blob([new Uint8Array(file.buffer)], { type: file.type }), file.name)
    }

    const res = await fetch(`${webhookUrl}?wait=true`, { method: 'POST', body: formData })
    if (res.status === 429) {
      const body = await res.json().catch(() => ({}))
      const retry = Number((body as any)?.retry_after ?? res.headers.get('retry-after') ?? 1)
      await sleep(Math.min(20000, Math.max(MIN_OPERATION_DELAY_MS, retry * 1000)))
      continue
    }
    if (!res.ok) throw new Error(`Webhook HTTP ${res.status}`)
    await sleep(Math.max(MIN_OPERATION_DELAY_MS, delay))
    return
  }
  throw new Error('Webhook aplicou rate limit repetidamente.')
}

async function enviarViaConta(ctx: ScrapeCtx, channelId: string, imageUrls: string[], delay: number): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const formData = new FormData()
    formData.append('content', '')
    for (let i = 0; i < imageUrls.length; i++) {
      const file = await baixarImagem(imageUrls[i], i)
      formData.append(`files[${i}]`, new Blob([new Uint8Array(file.buffer)], { type: file.type }), file.name)
    }

    const res = await fetch(`${API}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { Authorization: ctx.token, 'User-Agent': BROWSER_UA },
      body: formData,
    })
    if (res.status === 429) {
      const body = await res.json().catch(() => ({}))
      const retry = Number((body as any)?.retry_after ?? 1)
      safety.noteRateLimit(ctx.tokenId, retry * 1000)
      await sleep(Math.min(20000, Math.max(MIN_OPERATION_DELAY_MS, retry * 1000)))
      continue
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Canal HTTP ${res.status}: ${text.slice(0, 120)}`)
    }
    await sleep(Math.max(MIN_OPERATION_DELAY_MS, delay))
    return
  }
  throw new Error('Canal aplicou rate limit repetidamente.')
}

function extractFromMessage(message: any, out: Set<string>, includeAvatars: boolean) {
  for (const attachment of message.attachments || []) {
    const url = attachment.url || attachment.proxy_url
    if (url) out.add(url)
  }
  for (const embed of message.embeds || []) {
    const candidates = [
      embed.image?.url,
      embed.image?.proxy_url,
      embed.thumbnail?.url,
      embed.thumbnail?.proxy_url,
      embed.url && /\.(png|jpe?g|gif|webp)(\?|$)/i.test(embed.url) ? embed.url : null,
    ]
    for (const url of candidates) if (url) out.add(url)
  }
  for (const sticker of message.sticker_items || []) {
    if (sticker?.id) out.add(`https://cdn.discordapp.com/stickers/${sticker.id}.png?size=320`)
  }
  if (includeAvatars && message.author?.id && message.author?.avatar) {
    const animated = String(message.author.avatar).startsWith('a_')
    out.add(`https://cdn.discordapp.com/avatars/${message.author.id}/${message.author.avatar}.${animated ? 'gif' : 'png'}?size=256`)
  }
}

async function collectFromChannel(ctx: ScrapeCtx, channelId: string, includeAvatars: boolean, maxImages: number, taskId: string, out: Set<string>) {
  let before: string | undefined
  for (let page = 0; page < 120; page++) {
    if (taskManager.isAborted(taskId)) return
    const batch = (await rest(ctx, `/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ''}`)) as any[]
    if (!Array.isArray(batch) || batch.length === 0) break
    for (const message of batch) extractFromMessage(message, out, includeAvatars)
    before = batch[batch.length - 1]?.id
    taskManager.updateProgress(taskId, out.size, maxImages, `${out.size} imagens coletadas...`, 'fetching')
    if (out.size >= maxImages) break
    if (batch.length < 100) break
    await sleep(260)
  }
}

async function collectFromGuild(ctx: ScrapeCtx, guildId: string, taskId: string, out: Set<string>, includeMedia = false, maxImages = 120) {
  const guild = await rest(ctx, `/guilds/${guildId}?with_counts=true`)
  if (guild?.icon) {
    const ext = String(guild.icon).startsWith('a_') ? 'gif' : 'png'
    out.add(`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=1024`)
  }
  if (guild?.banner) {
    const ext = String(guild.banner).startsWith('a_') ? 'gif' : 'png'
    out.add(`https://cdn.discordapp.com/banners/${guild.id}/${guild.banner}.${ext}?size=1024`)
  }
  if (guild?.splash) out.add(`https://cdn.discordapp.com/splashes/${guild.id}/${guild.splash}.png?size=1024`)

  const emojis = (await rest(ctx, `/guilds/${guildId}/emojis`).catch(() => [])) as any[]
  for (const emoji of emojis || []) {
    out.add(`https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? 'gif' : 'png'}?size=96`)
  }
  taskManager.updateProgress(taskId, out.size, 0, `${out.size} ícones do servidor coletados`, 'fetching')

  if (includeMedia) {
    const channels = (await rest(ctx, `/guilds/${guildId}/channels`).catch(() => [])) as any[]
    const mediaChannels = (channels || []).filter((channel) => [0, 5, 15, 16].includes(channel?.type))
    for (const channel of mediaChannels) {
      if (out.size >= maxImages) break
      if (taskManager.isAborted(taskId)) return
      try {
        await collectFromChannel(ctx, channel.id, false, maxImages, taskId, out)
      } catch {}
    }
    taskManager.updateProgress(taskId, out.size, maxImages, `${out.size} mídias coletadas nos canais`, 'fetching')
  }
}

async function collectFromUser(ctx: ScrapeCtx, userId: string, out: Set<string>) {
  let user: any = null
  try {
    const profile = await rest(ctx, `/users/${userId}/profile`)
    user = profile?.user || null
  } catch {
    try { user = await rest(ctx, `/users/${userId}`) } catch {}
  }
  if (!user?.id) throw Object.assign(new Error('Usuário não encontrado ou sem acesso.'), { statusCode: 400 })
  if (user.avatar) {
    const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png'
    out.add(`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=1024`)
    out.add(`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=1024`)
  }
  if (user.banner) {
    const ext = String(user.banner).startsWith('a_') ? 'gif' : 'png'
    out.add(`https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${ext}?size=1024`)
  }
}

export async function scraperIcons(cfg: ScraperIconsConfig) {
  const ctx = resolveToken(cfg)

  let webhookUrl: string | undefined
  if (cfg.sendMethod === 'webhook') {
    if (!cfg.webhookUrl) throw Object.assign(new Error('Informe a URL do webhook.'), { statusCode: 400 })
    webhookUrl = validateWebhookUrl(cfg.webhookUrl)
  } else if (!cfg.targetChannelId) {
    throw Object.assign(new Error('Informe um canal de destino autorizado.'), { statusCode: 400 })
  }

  const mode = cfg.sourceMode || 'channel'
  if (mode === 'channel' && !cfg.sourceChannelId) throw Object.assign(new Error('Informe o canal de origem.'), { statusCode: 400 })
  if (mode === 'guild' && !cfg.guildId) throw Object.assign(new Error('Informe o ID do servidor.'), { statusCode: 400 })
  if (mode === 'user' && !cfg.userId) throw Object.assign(new Error('Informe o ID do usuário.'), { statusCode: 400 })

  const task = taskManager.createTask('scraper-icons', {
    tokenId: cfg.tokenId,
    sourceMode: mode,
    sourceChannelId: cfg.sourceChannelId,
    fileType: cfg.fileType,
    sendMethod: cfg.sendMethod,
    targetChannelId: cfg.targetChannelId,
    imagesPerMessage: cfg.imagesPerMessage,
    delay: Math.max(MIN_OPERATION_DELAY_MS, cfg.delay),
  })
  const controller = taskManager.startTask(task.id)
  if (!controller) throw new Error('Falha ao iniciar task')
  executarScraper(task.id, cfg, ctx, webhookUrl).catch(() => {})
  return { taskId: task.id }
}

async function executarScraper(taskId: string, cfg: ScraperIconsConfig, ctx: ScrapeCtx, webhookUrl?: string) {
  const startTime = Date.now()
  try {
    const mode = cfg.sourceMode || 'channel'
    const maxImages = Math.max(1, Math.min(cfg.maxImages ?? 120, 500))
    const includeAvatars = !!cfg.includeAvatars
    const out = new Set<string>()
    taskManager.updateProgress(taskId, 0, maxImages, 'Coletando imagens...', 'fetching')

    if (mode === 'channel') {
      await collectFromChannel(ctx, cfg.sourceChannelId!, includeAvatars, maxImages, taskId, out)
    } else if (mode === 'guild') {
      await collectFromGuild(ctx, cfg.guildId!, taskId, out, !!cfg.includeGuildMedia, maxImages)
    } else {
      await collectFromUser(ctx, cfg.userId!, out)
    }

    const todasUrls = Array.from(out).filter((url) => isValidFileType(url, cfg.fileType)).slice(0, maxImages)

    if (todasUrls.length === 0) {
      taskManager.updateProgress(taskId, 0, 0, 'Nenhuma imagem encontrada com esse filtro', 'completed')
      taskManager.completeTask(taskId)
      return
    }

    const chunks = chunkArray(todasUrls, Math.min(10, Math.max(1, cfg.imagesPerMessage)))
    let enviadas = 0
    let erros = 0
    taskManager.updateProgress(taskId, 0, todasUrls.length, `Enviando 0/${todasUrls.length}...`, 'sending')

    for (const chunk of chunks) {
      if (taskManager.isAborted(taskId)) {
        taskManager.failTask(taskId, `Cancelado (${enviadas}/${todasUrls.length} enviadas)`)
        return
      }
      try {
        if (webhookUrl) await enviarViaWebhook(webhookUrl, chunk, cfg.delay)
        else await enviarViaConta(ctx, cfg.targetChannelId!, chunk, cfg.delay)
        enviadas += chunk.length
      } catch (err: any) {
        erros += chunk.length
        logger.warn('ScraperIcons', `Falha em um lote: ${err?.message || err}`)
      }
      taskManager.updateProgress(taskId, enviadas, todasUrls.length, `${enviadas}/${todasUrls.length} imagens enviadas${erros ? ` (${erros} erros)` : ''}`, 'sending')
    }

    const duration = Math.floor((Date.now() - startTime) / 1000)
    stats.recordAction('scraper-icons', duration, { imagesCollected: todasUrls.length, imagesSent: enviadas, errors: erros })
    taskManager.completeTask(taskId)
    logger.success('ScraperIcons', `Scraper concluído: ${enviadas}/${todasUrls.length} imagens enviadas (${erros} erros)`)
  } catch (err: any) {
    taskManager.failTask(taskId, err?.message || String(err))
    logger.error('ScraperIcons', `Erro: ${err?.message || err}`)
  }
}
