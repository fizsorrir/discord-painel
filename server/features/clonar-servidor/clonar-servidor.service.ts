import { discord } from '../../services/discord.service'
import { storage } from '../../services/storage.service'
import { taskManager } from '../../services/task-manager.service'
import { sleep } from '../../utils/helpers'
import { logger } from '../../core/logger'
import { stats } from '../../services/stats.service'
import type { ClonarServidorConfig } from '../../../src/types/tools'

const API = 'https://discord.com/api/v10'
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const CHANNEL_CATEGORY = 4
const CHANNEL_TEXT = 0
const CHANNEL_VOICE = 2
const CHANNEL_ANNOUNCEMENT = 5
const CHANNEL_STAGE = 13
const CHANNEL_FORUM = 15
const CHANNEL_MEDIA = 16

const CLONEABLE_TYPES = new Set([CHANNEL_CATEGORY, CHANNEL_TEXT, CHANNEL_VOICE, CHANNEL_ANNOUNCEMENT, CHANNEL_STAGE, CHANNEL_FORUM, CHANNEL_MEDIA])

interface CloneState {
  token: string
  sourceId: string
  targetId: string
  rolesMap: Map<string, string>
  categoriesMap: Map<string, string>
  errors: number
}

function resolveToken(): string {
  const selectedId = discord.getSelectedTokenId()
  const selected = selectedId ? storage.getTokenById(selectedId) : undefined
  if (selected?.token) return selected.token
  const active = discord.getActiveToken()
  if (active) return active
  throw Object.assign(new Error('Conecte uma conta para clonar servidores'), { statusCode: 400 })
}

async function rest<T = any>(state: CloneState, pathname: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const res = await fetch(`${API}${pathname}`, {
    ...init,
    headers: {
      Authorization: state.token,
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_UA,
      'X-Discord-Locale': 'pt-BR',
      ...(init.headers || {}),
    },
  })

  if (res.status === 429) {
    const body = await res.json().catch(() => ({}))
    const retry = Number((body as any)?.retry_after ?? 1) * 1000
    if (attempt < 6) {
      await sleep(Math.min(retry + 200, 20_000))
      return rest<T>(state, pathname, init, attempt + 1)
    }
    throw Object.assign(new Error('Rate limit persistente'), { statusCode: 429 })
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw Object.assign(new Error(`Discord ${res.status}: ${text.slice(0, 160)}`), { statusCode: res.status })
  }

  if (res.status === 204) return null as T
  return (await res.json().catch(() => null)) as T
}

const pace = () => sleep(280 + Math.random() * 260)

function mimeFromUrl(url: string) {
  const clean = url.split('?')[0].toLowerCase()
  if (clean.endsWith('.gif')) return 'image/gif'
  if (clean.endsWith('.webp')) return 'image/webp'
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg'
  if (clean.endsWith('.json')) return 'application/json'
  return 'image/png'
}

async function urlToDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return `data:${mimeFromUrl(url)};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

/** Mapeia permission_overwrites do servidor original para o destino. */
function mapOverwrites(state: CloneState, overwrites: any[] | undefined): any[] | undefined {
  if (!overwrites || overwrites.length === 0) return undefined
  const mapped: any[] = []
  for (const ow of overwrites) {
    if (ow.type === 0) {
      const targetRole = state.rolesMap.get(String(ow.id))
      if (!targetRole) continue
      mapped.push({ id: targetRole, type: 0, allow: String(ow.allow ?? '0'), deny: String(ow.deny ?? '0') })
    } else if (ow.type === 1) {
      mapped.push({ id: String(ow.id), type: 1, allow: String(ow.allow ?? '0'), deny: String(ow.deny ?? '0') })
    }
  }
  return mapped.length ? mapped : undefined
}

/** Constrói o payload de criação de canal preservando todas as configurações. */
function buildChannelPayload(state: CloneState, channel: any): Record<string, unknown> {
  const type = CLONEABLE_TYPES.has(channel.type) ? channel.type : CHANNEL_TEXT
  const payload: Record<string, unknown> = {
    name: channel.name,
    type,
    position: channel.position ?? 0,
    permission_overwrites: mapOverwrites(state, channel.permission_overwrites),
  }

  if (channel.type !== CHANNEL_CATEGORY) {
    const parent = channel.parent_id ? state.categoriesMap.get(String(channel.parent_id)) : undefined
    payload.parent_id = parent ?? null
  }

  if ([CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM, CHANNEL_MEDIA].includes(type)) {
    if (channel.topic) payload.topic = String(channel.topic).slice(0, 1024)
    payload.nsfw = !!channel.nsfw
    if (typeof channel.rate_limit_per_user === 'number') payload.rate_limit_per_user = channel.rate_limit_per_user
    if (typeof channel.default_auto_archive_duration === 'number') payload.default_auto_archive_duration = channel.default_auto_archive_duration
    if (type === CHANNEL_FORUM || type === CHANNEL_MEDIA) {
      if (typeof channel.default_thread_rate_limit_per_user === 'number') payload.default_thread_rate_limit_per_user = channel.default_thread_rate_limit_per_user
    }
  }

  if ([CHANNEL_VOICE, CHANNEL_STAGE].includes(type)) {
    if (typeof channel.bitrate === 'number') payload.bitrate = Math.min(Math.max(channel.bitrate, 8000), 96000)
    if (typeof channel.user_limit === 'number') payload.user_limit = channel.user_limit
    if (typeof channel.rtc_region === 'string' && channel.rtc_region) payload.rtc_region = channel.rtc_region
    if (typeof channel.video_quality_mode === 'number') payload.video_quality_mode = channel.video_quality_mode
  }

  return payload
}

export async function previewClonarServidor(sourceGuildId: string, targetGuildId: string) {
  const token = resolveToken()
  const state: CloneState = {
    token,
    sourceId: sourceGuildId,
    targetId: targetGuildId,
    rolesMap: new Map(),
    categoriesMap: new Map(),
    errors: 0,
  }

  async function snapshot(guildId: string) {
    const [guild, channels, roles, emojis, stickers] = await Promise.all([
      rest<any>(state, `/guilds/${guildId}?with_counts=true`),
      rest<any[]>(state, `/guilds/${guildId}/channels`).catch(() => []),
      rest<any[]>(state, `/guilds/${guildId}/roles`).catch(() => []),
      rest<any[]>(state, `/guilds/${guildId}/emojis`).catch(() => []),
      rest<any[]>(state, `/guilds/${guildId}/stickers`).catch(() => []),
    ])
    const icon = guild?.icon
      ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${String(guild.icon).startsWith('a_') ? 'gif' : 'png'}?size=128`
      : null
    return {
      id: guild?.id || guildId,
      name: guild?.name || guildId,
      icon,
      description: guild?.description || null,
      memberCount: guild?.approximate_member_count ?? null,
      onlineCount: guild?.approximate_presence_count ?? null,
      ownerId: guild?.owner_id || null,
      channels: {
        total: channels.length,
        text: channels.filter((c) => [0, 5, 15, 16].includes(c.type)).length,
        voice: channels.filter((c) => [2, 13].includes(c.type)).length,
        categories: channels.filter((c) => c.type === 4).length,
        hidden: channels.filter((c) => (c.permission_overwrites || []).some((ow: any) => ow.type === 0 && (Number(ow.deny) & 1024))).length,
      },
      roles: roles.filter((r) => r.id !== guild?.id).length,
      emojis: emojis.length,
      stickers: stickers.length,
      isOwner: guild?.owner_id ? true : false,
    }
  }

  const [source, target] = await Promise.all([snapshot(sourceGuildId), snapshot(targetGuildId)])
  return { source, target }
}

export async function clonarServidor(cfg: ClonarServidorConfig) {
  const token = resolveToken()

  if (cfg.sourceGuildId === cfg.targetGuildId) {
    throw Object.assign(new Error('Origem e destino precisam ser servidores diferentes.'), { statusCode: 400 })
  }

  const state: CloneState = {
    token,
    sourceId: cfg.sourceGuildId,
    targetId: cfg.targetGuildId,
    rolesMap: new Map(),
    categoriesMap: new Map(),
    errors: 0,
  }

  const [sourceGuild, targetGuild] = await Promise.all([
    rest<any>(state, `/guilds/${cfg.sourceGuildId}?with_counts=true`),
    rest<any>(state, `/guilds/${cfg.targetGuildId}?with_counts=true`),
  ])

  if (!sourceGuild?.id) throw Object.assign(new Error('Servidor de origem inacessível.'), { statusCode: 400 })
  if (!targetGuild?.id) throw Object.assign(new Error('Servidor de destino inacessível.'), { statusCode: 400 })

  const task = taskManager.createTask('clonar-servidor', {
    ...(cfg as unknown as Record<string, unknown>),
    sourceGuildName: sourceGuild.name,
    targetGuildName: targetGuild.name,
    sourceGuildIcon: sourceGuild.icon ? `https://cdn.discordapp.com/icons/${sourceGuild.id}/${sourceGuild.icon}.png` : null,
    targetGuildIcon: targetGuild.icon ? `https://cdn.discordapp.com/icons/${targetGuild.id}/${targetGuild.icon}.png` : null,
  })
  const controller = taskManager.startTask(task.id)
  if (!controller) throw new Error('Falha ao iniciar task')

  executarClonagem(task.id, state, cfg).catch(() => {})

  return {
    taskId: task.id,
    sourceGuild: { id: sourceGuild.id, name: sourceGuild.name, icon: sourceGuild.icon ? `https://cdn.discordapp.com/icons/${sourceGuild.id}/${sourceGuild.icon}.png` : null },
    targetGuild: { id: targetGuild.id, name: targetGuild.name, icon: targetGuild.icon ? `https://cdn.discordapp.com/icons/${targetGuild.id}/${targetGuild.icon}.png` : null },
  }
}

async function executarClonagem(taskId: string, state: CloneState, cfg: ClonarServidorConfig) {
  const startTime = Date.now()
  const aborted = () => taskManager.isAborted(taskId)
  const fail = () => {
    taskManager.failTask(taskId, 'Cancelado pelo usuário')
    return true
  }
  let step = 0
  const total = 12
  const progress = (message: string) => {
    step++
    taskManager.updateProgress(taskId, step, total, message, 'cloning', { step: `${step}/${total}` })
  }

  try {
    progress('Lendo estrutura do servidor original...')
    const [sourceGuild, channels, roles, emojis, stickers] = await Promise.all([
      rest<any>(state, `/guilds/${cfg.sourceGuildId}?with_counts=true`),
      rest<any[]>(state, `/guilds/${cfg.sourceGuildId}/channels`),
      rest<any[]>(state, `/guilds/${cfg.sourceGuildId}/roles`),
      rest<any[]>(state, `/guilds/${cfg.sourceGuildId}/emojis`).catch(() => []),
      rest<any[]>(state, `/guilds/${cfg.sourceGuildId}/stickers`).catch(() => []),
    ])

    if (aborted()) return fail()

    // ===== 1. Aparência / configurações do servidor =====
    progress('Aplicando identidade do servidor...')
    const guildPatch: Record<string, unknown> = {}
    if (cfg.cloneIcon !== false && sourceGuild.icon) {
      const icon = await urlToDataUri(`https://cdn.discordapp.com/icons/${sourceGuild.id}/${sourceGuild.icon}.${String(sourceGuild.icon).startsWith('a_') ? 'gif' : 'png'}?size=1024`)
      if (icon) guildPatch.icon = icon
    }
    if (cfg.cloneBanner && sourceGuild.banner) {
      const banner = await urlToDataUri(`https://cdn.discordapp.com/banners/${sourceGuild.id}/${sourceGuild.banner}.${String(sourceGuild.banner).startsWith('a_') ? 'gif' : 'png'}?size=1024`)
      if (banner) guildPatch.banner = banner
    }
    if (sourceGuild.name) guildPatch.name = String(sourceGuild.name).slice(0, 100)
    if (cfg.cloneSettings !== false) {
      if (typeof sourceGuild.verification_level === 'number') guildPatch.verification_level = sourceGuild.verification_level
      if (typeof sourceGuild.explicit_content_filter === 'number') guildPatch.explicit_content_filter = sourceGuild.explicit_content_filter
      if (typeof sourceGuild.default_message_notifications === 'number') guildPatch.default_message_notifications = sourceGuild.default_message_notifications
      if (typeof sourceGuild.afk_timeout === 'number') guildPatch.afk_timeout = sourceGuild.afk_timeout
      if (typeof sourceGuild.system_channel_flags === 'number') guildPatch.system_channel_flags = sourceGuild.system_channel_flags
    }
    if (Object.keys(guildPatch).length) {
      try {
        await rest(state, `/guilds/${cfg.targetGuildId}`, { method: 'PATCH', body: JSON.stringify(guildPatch) })
        await pace()
      } catch (err: any) {
        state.errors++
        logger.warn('ClonarServidor', `Falha ao aplicar configurações: ${err.message}`)
      }
    }

    if (aborted()) return fail()

    // ===== 2. Limpar destino =====
    if (cfg.cleanTarget !== false) {
      progress('Limpando canais do destino...')
      const targetChannels = await rest<any[]>(state, `/guilds/${cfg.targetGuildId}/channels`)
      for (const ch of targetChannels) {
        if (aborted()) return fail()
        try {
          await rest(state, `/channels/${ch.id}`, { method: 'DELETE' })
        } catch {
          state.errors++
        }
        await pace()
      }
    }

    if (aborted()) return fail()

    // ===== 3. Cargos =====
    progress('Criando cargos na ordem correta...')
    const targetRoles = await rest<any[]>(state, `/guilds/${cfg.targetGuildId}/roles`)
    const everyoneTarget = targetRoles.find((r) => String(r.id) === String(cfg.targetGuildId))
    const everyoneSource = roles.find((r) => String(r.id) === String(cfg.sourceGuildId))
    if (everyoneTarget) state.rolesMap.set(cfg.sourceGuildId, String(everyoneTarget.id))

    if (cfg.cloneRoles !== false) {
      // Remove cargos existentes (exceto @everyone e gerenciados)
      if (cfg.cleanTarget !== false) {
        for (const r of targetRoles) {
          if (aborted()) return fail()
          if (String(r.id) === String(cfg.targetGuildId) || r.managed) continue
          try { await rest(state, `/guilds/${cfg.targetGuildId}/roles/${r.id}`, { method: 'DELETE' }) } catch { state.errors++ }
          await pace()
        }
      }

      // @everyone: aplica permissões base
      if (everyoneTarget && everyoneSource) {
        try {
          await rest(state, `/guilds/${cfg.targetGuildId}/roles/${everyoneTarget.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ permissions: String(everyoneSource.permissions || '0') }),
          })
        } catch { state.errors++ }
        await pace()
      }

      // Cria do menor para o maior para preservar a hierarquia
      const clones = roles
        .filter((r) => String(r.id) !== String(cfg.sourceGuildId) && !r.managed)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

      for (const role of clones) {
        if (aborted()) return fail()
        try {
          const created = await rest<any>(state, `/guilds/${cfg.targetGuildId}/roles`, {
            method: 'POST',
            body: JSON.stringify({
              name: role.name,
              permissions: String(role.permissions || '0'),
              color: role.color || 0,
              hoist: !!role.hoist,
              mentionable: !!role.mentionable,
              unicode_emoji: role.unicode_emoji || undefined,
            }),
          })
          if (created?.id) state.rolesMap.set(String(role.id), String(created.id))
        } catch {
          state.errors++
        }
        await pace()
      }

      // Reordena em lote para refletir as posições originais
      try {
        const positions = clones
          .map((role) => {
            const mapped = state.rolesMap.get(String(role.id))
            return mapped ? { id: mapped, position: role.position ?? 0 } : null
          })
          .filter(Boolean)
        if (positions.length) {
          await rest(state, `/guilds/${cfg.targetGuildId}/roles`, {
            method: 'PATCH',
            body: JSON.stringify(positions),
          })
        }
      } catch {
        state.errors++
      }
    }

    if (aborted()) return fail()

    // ===== 4. Categorias =====
    progress('Criando categorias...')
    const categories = (channels || [])
      .filter((c) => c.type === CHANNEL_CATEGORY)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

    if (cfg.cloneChannels !== false) {
      for (const category of categories) {
        if (aborted()) return fail()
        try {
          const created = await rest<any>(state, `/guilds/${cfg.targetGuildId}/channels`, {
            method: 'POST',
            body: JSON.stringify(buildChannelPayload(state, category)),
          })
          if (created?.id) state.categoriesMap.set(String(category.id), String(created.id))
        } catch {
          state.errors++
        }
        await pace()
      }
    }

    if (aborted()) return fail()

    // ===== 5. Canais (todos, inclusive invisíveis) =====
    progress('Criando canais de texto e fóruns...')
    const children = (channels || [])
      .filter((c) => c.type !== CHANNEL_CATEGORY && CLONEABLE_TYPES.has(c.type))
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

    const textLike = children.filter((c) => [CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM, CHANNEL_MEDIA].includes(c.type))
    const voiceLike = children.filter((c) => [CHANNEL_VOICE, CHANNEL_STAGE].includes(c.type))

    if (cfg.cloneChannels !== false) {
      for (const channel of textLike) {
        if (aborted()) return fail()
        try {
          await rest(state, `/guilds/${cfg.targetGuildId}/channels`, {
            method: 'POST',
            body: JSON.stringify(buildChannelPayload(state, channel)),
          })
        } catch (err: any) {
          // Canais de anúncio exigem comunidade; tenta como texto comum
          if (channel.type === CHANNEL_ANNOUNCEMENT) {
            try {
              await rest(state, `/guilds/${cfg.targetGuildId}/channels`, {
                method: 'POST',
                body: JSON.stringify({ ...buildChannelPayload(state, channel), type: CHANNEL_TEXT }),
              })
            } catch { state.errors++ }
          } else {
            state.errors++
          }
        }
        await pace()
      }

      progress('Criando canais de voz e palco...')
      for (const channel of voiceLike) {
        if (aborted()) return fail()
        try {
          await rest(state, `/guilds/${cfg.targetGuildId}/channels`, {
            method: 'POST',
            body: JSON.stringify(buildChannelPayload(state, channel)),
          })
        } catch {
          state.errors++
        }
        await pace()
      }
    }

    if (aborted()) return fail()

    // ===== 6. Ajustes finais de canais do sistema =====
    progress('Vinculando canais de sistema...')
    if (cfg.cloneSettings !== false) {
      try {
        const createdChannels = await rest<any[]>(state, `/guilds/${cfg.targetGuildId}/channels`)
        const patch: Record<string, unknown> = {}
        const findByName = (name?: string) => (name ? createdChannels.find((c) => c.name === name && (c.type === 0 || c.type === 2)) : undefined)
        const sourceAfk = channels.find((c) => String(c.id) === String(sourceGuild.afk_channel_id))
        if (sourceAfk) {
          const afk = findByName(sourceAfk.name)
          if (afk) patch.afk_channel_id = afk.id
        }
        const sourceSystem = channels.find((c) => String(c.id) === String(sourceGuild.system_channel_id))
        if (sourceSystem) {
          const sys = findByName(sourceSystem.name)
          if (sys) patch.system_channel_id = sys.id
        }
        if (Object.keys(patch).length) {
          await rest(state, `/guilds/${cfg.targetGuildId}`, { method: 'PATCH', body: JSON.stringify(patch) })
        }
      } catch {
        state.errors++
      }
    }

    // ===== 7. Emojis =====
    progress('Clonando emojis...')
    if (cfg.cloneEmojis !== false && emojis.length) {
      const existing = await rest<any[]>(state, `/guilds/${cfg.targetGuildId}/emojis`).catch(() => [])
      if (cfg.cleanTarget !== false) {
        for (const emoji of existing) {
          if (aborted()) return fail()
          try { await rest(state, `/guilds/${cfg.targetGuildId}/emojis/${emoji.id}`, { method: 'DELETE' }) } catch { state.errors++ }
          await pace()
        }
      }
      for (const emoji of emojis) {
        if (aborted()) return fail()
        try {
          const ext = emoji.animated ? 'gif' : 'png'
          const data = await urlToDataUri(`https://cdn.discordapp.com/emojis/${emoji.id}.${ext}?size=96`)
          if (data) {
            await rest(state, `/guilds/${cfg.targetGuildId}/emojis`, {
              method: 'POST',
              body: JSON.stringify({ name: emoji.name, image: data }),
            })
          }
        } catch {
          state.errors++
        }
        await pace()
      }
    }

    // ===== 8. Stickers =====
    progress('Clonando stickers...')
    if (cfg.cloneStickers !== false && stickers.length) {
      for (const sticker of stickers) {
        if (aborted()) return fail()
        try {
          const res = await fetch(`${API}/guilds/${cfg.targetGuildId}/stickers`, {
            method: 'POST',
            headers: { Authorization: state.token, 'User-Agent': BROWSER_UA },
            body: (() => {
              const form = new FormData()
              form.append('name', String(sticker.name).slice(0, 30))
              form.append('tags', sticker.tags || 'sticker')
              form.append('description', (sticker.description || '').slice(0, 100))
              form.append('file', new Blob([Buffer.from(JSON.stringify({ id: sticker.id, name: sticker.name, tags: sticker.tags, description: sticker.description, format_type: sticker.format_type }))], { type: 'application/json' }), 'sticker.json')
              return form
            })(),
          })
          if (!res.ok) state.errors++
        } catch {
          state.errors++
        }
        await sleep(900)
      }
    }

    // ===== 9. Concluir =====
    progress('Finalizando clonagem...')
    const duration = Math.floor((Date.now() - startTime) / 1000)
    stats.recordAction('clonar-servidor', duration, {
      sourceGuild: sourceGuild.name,
      targetGuild: cfg.targetGuildId,
      rolesCreated: state.rolesMap.size - 1,
      categoriesCreated: state.categoriesMap.size,
      channelsCloned: textLike.length + voiceLike.length,
      emojisCloned: cfg.cloneEmojis !== false ? emojis.length : 0,
      stickersCloned: cfg.cloneStickers !== false ? stickers.length : 0,
      errors: state.errors,
    })

    taskManager.completeTask(taskId)
    logger.success('ClonarServidor', `Servidor clonado: ${sourceGuild.name} → ${cfg.targetGuildId} (${state.errors} erros)`)
  } catch (err: any) {
    taskManager.failTask(taskId, err?.message || String(err))
    logger.error('ClonarServidor', `Erro durante clonagem: ${err?.message || err}`)
  }
}
