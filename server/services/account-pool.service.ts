import fs from 'fs'
import path from 'path'
import { Readable } from 'stream'
import { config } from '../config'
import { storage } from './storage.service'
import { scopedAccounts } from './scoped-accounts.service'
import { discord } from './discord.service'
import { logger } from '../core/logger'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Client } = require('discord.js-selfbot-v13')

// Garante que o ffmpeg empacotado (ffmpeg-static) esteja acessível fora do asar.
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  let ffmpegPath: string | null = require('ffmpeg-static')
  if (ffmpegPath) {
    if (ffmpegPath.includes('app.asar')) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked')
    process.env.FFMPEG_PATH = ffmpegPath
    process.env.PATH = `${path.dirname(ffmpegPath)}${path.delimiter}${process.env.PATH || ''}`
    // prism-media usa require('ffmpeg-static') direto; substitui o cache pelo caminho real.
    try {
      const resolved = require.resolve('ffmpeg-static')
      const cached = require.cache[resolved]
      if (cached) cached.exports = ffmpegPath
    } catch {}
  }
} catch {}

const PLATFORM_PROPERTIES = {
  $os: 'Windows 10',
  $browser: 'Discord Client',
  $device: '',
}

/**
 * Desde março/2026 o Discord exige E2EE (protocolo DAVE) em todas as calls.
 * O stack de voz antigo do fork não negocia DAVE e o servidor fecha a conexão
 * com 4017, que aparecia apenas como "Connection not established within 15
 * seconds". Usamos @discordjs/voice (com @snazzah/davey) como motor principal e
 * mantemos o stack antigo apenas como fallback para calls de DM.
 */
let djsVoice: any = null
let djsVoiceLoaded = false

function getDjsVoice(): any {
  if (djsVoiceLoaded) return djsVoice
  djsVoiceLoaded = true
  try {
    djsVoice = require('@discordjs/voice')
    // @discordjs/voice só habilita DAVE se a lib nativa estiver presente.
    require('@snazzah/davey')
    logger.info('AccountPool', 'Motor de voz @discordjs/voice carregado (DAVE/E2EE ativo)')
  } catch (err: any) {
    djsVoice = null
    logger.error(
      'AccountPool',
      `Não foi possível carregar @discordjs/voice/@snazzah/davey: ${err?.message || err}. ` +
      'A voz pode falhar porque o Discord exige DAVE.',
    )
  }
  return djsVoice
}

export interface VoiceSource {
  kind: 'noise' | 'file' | 'recording' | 'url'
  path?: string
  url?: string
  volume?: number
  loop?: boolean
  duration?: number
}

interface PoolEntry {
  tokenId: string
  token: string
  client: any
  ready: boolean
  voiceChannelId: string | null
  connection: any
  playing: boolean
  loop: boolean
  source: VoiceSource | null
  dispatcher: any
  lastError: string | null
  shared?: boolean
  /** Motor de voz usado pela conta: @discordjs/voice (DAVE) ou fork legado. */
  voiceMode?: 'djs' | 'legacy'
  djsConnection?: any
  djsPlayer?: any
  guildId?: string | null
  group?: string
}

class AccountPoolService {
  private entries = new Map<string, PoolEntry>()
  private connecting = new Map<string, Promise<PoolEntry>>()
  private shuttingDown = false

  constructor() {
    // Carrega o motor de voz no boot: se o módulo nativo do DAVE falhar no
    // pacote, o log aponta o motivo antes de o usuário tentar entrar na call.
    getDjsVoice()
  }

  private get voiceDir() {
    const dir = path.join(config.storage.dataPath, 'voice')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  private get recordingsDir() {
    const dir = path.join(this.voiceDir, 'recordings')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  private async login(tokenId: string, token: string, platform = 'desktop'): Promise<PoolEntry> {
    const client = new Client({ checkUpdate: false, ws: { properties: PLATFORM_PROPERTIES } })
    client.on('error', (err: any) => logger.warn('AccountPool', `Cliente ${tokenId}: ${err?.message || err}`))

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        try { client.destroy() } catch {}
        reject(new Error('Timeout ao conectar conta (30s)'))
      }, 30_000)
      client.once('ready', () => { clearTimeout(timeout); resolve() })
      client.login(token).catch((err: Error) => { clearTimeout(timeout); reject(err) })
    })

    const entry: PoolEntry = {
      tokenId,
      token,
      client,
      ready: true,
      voiceChannelId: null,
      connection: null,
      playing: false,
      loop: false,
      source: null,
      dispatcher: null,
      lastError: null,
    }
    this.entries.set(tokenId, entry)
    logger.info('AccountPool', `Conta conectada: ${client.user?.username || tokenId}`)
    return entry
  }

  async connect(tokenId: string): Promise<PoolEntry> {
    const stored = storage.getTokenById(tokenId) || scopedAccounts.getTokenById(tokenId)
    if (!stored?.token) throw new Error('Conta não encontrada')

    const existing = this.entries.get(tokenId)
    if (existing?.ready && existing.token === stored.token && existing.client?.isReady?.()) return existing

    // Evita duas sessões do mesmo token: se a conta já é a ativa do app,
    // reutiliza o cliente existente em vez de abrir outra conexão no gateway.
    const activeToken = discord.getActiveToken()
    let activeClient: any = null
    try { activeClient = discord.getActiveClient() } catch {}
    if (activeToken && activeToken === stored.token && activeClient?.isReady?.()) {
      if (existing && !existing.shared) {
        try { existing.connection?.disconnect?.() } catch {}
      }
      const entry: PoolEntry = {
        tokenId,
        token: stored.token,
        client: activeClient,
        ready: true,
        voiceChannelId: null,
        connection: null,
        playing: false,
        loop: false,
        source: null,
        dispatcher: null,
        lastError: null,
        shared: true,
      }
      this.entries.set(tokenId, entry)
      logger.info('AccountPool', `Conta reutilizada do cliente ativo: ${activeClient.user?.username || tokenId}`)
      return entry
    }

    if (existing) await this.disconnect(tokenId)

    const pending = this.connecting.get(tokenId)
    if (pending) return pending

    const promise = this.login(tokenId, stored.token).finally(() => this.connecting.delete(tokenId))
    this.connecting.set(tokenId, promise)
    return promise
  }

  async connectMany(tokenIds: string[], concurrency = 3): Promise<Array<{ tokenId: string; success: boolean; error?: string; username?: string }>> {
    const unique = Array.from(new Set(tokenIds.map(String).filter(Boolean)))
    const results: Array<{ tokenId: string; success: boolean; error?: string; username?: string }> = []
    let index = 0

    const worker = async () => {
      while (index < unique.length) {
        const current = unique[index++]
        try {
          const entry = await this.connect(current)
          results.push({ tokenId: current, success: true, username: entry.client?.user?.username })
        } catch (err: any) {
          results.push({ tokenId: current, success: false, error: err?.message || String(err) })
        }
      }
    }

    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, unique.length)) }, () => worker()))
    return results
  }

  async disconnect(tokenId: string): Promise<void> {
    const entry = this.entries.get(tokenId)
    if (!entry) return
    try { this.stopAudio(tokenId) } catch {}
    try {
      entry.djsConnection?.destroy?.()
    } catch {}
    if (entry.voiceMode === 'djs' && entry.guildId && entry.group) {
      try { getDjsVoice()?.getVoiceConnection?.(entry.guildId, entry.group)?.destroy?.() } catch {}
    }
    try { entry.connection?.disconnect?.() } catch {}
    if (!entry.shared) {
      try { entry.client?.destroy?.() } catch {}
    }
    this.entries.delete(tokenId)
    logger.info('AccountPool', `Conta desconectada: ${tokenId}`)
  }

  async disconnectMany(tokenIds?: string[]): Promise<number> {
    const list = tokenIds?.length ? tokenIds : Array.from(this.entries.keys())
    for (const id of list) await this.disconnect(id)
    return list.length
  }

  async disconnectAll(): Promise<void> {
    this.shuttingDown = true
    await this.disconnectMany()
    this.shuttingDown = false
  }

  getEntry(tokenId: string): PoolEntry | null {
    return this.entries.get(tokenId) || null
  }

  private async ensure(tokenId: string): Promise<PoolEntry> {
    const existing = this.entries.get(tokenId)
    if (existing?.ready && existing.client?.isReady?.()) return existing
    return this.connect(tokenId)
  }

  private bindConnection(entry: PoolEntry, connection: any) {
    if (!connection || connection.__wavePoolBound) return
    connection.__wavePoolBound = true
    connection.on('debug', (message: any) => {
      const text = typeof message === 'string' ? message : message?.message
      if (!text) return
      if (/\[WS\] closed|\[WS\] Error|\[UDP\] Error|VOICE_CONNECTION|ERROR|failed|timed? ?out/i.test(text)) {
        entry.lastError = String(text).slice(0, 240)
        logger.warn('VoiceDebug', `${entry.tokenId}: ${entry.lastError}`)
      }
    })
    // Mantém um listener permanente: sem ele um erro posterior de voz
    // derruba o processo inteiro por falta de handler.
    connection.on('error', (error: any) => {
      entry.lastError = error?.message || String(error)
      logger.warn('VoiceDebug', `${entry.tokenId}: erro de voz: ${entry.lastError}`)
    })
    connection.on('failed', (reason: any) => {
      entry.lastError = typeof reason === 'string' ? reason : reason?.message || 'conexão de voz falhou'
      logger.warn('VoiceDebug', `${entry.tokenId}: falha de voz: ${entry.lastError}`)
    })
  }

  private djsStatusToNumber(connection: any): number | null {
    const status = connection?.state?.status
    switch (status) {
      case 'ready': return 0
      case 'signalling':
      case 'connecting': return 1
      case 'authenticating': return 2
      case 'disconnected':
      case 'destroyed': return 4
      default: return null
    }
  }

  private voiceCloseMessage(code: number | undefined, fallback: string): string {
    switch (code) {
      case 4004:
        return 'O Discord recusou a autenticação da voz (token/sessão inválidos). Reconecte a conta.'
      case 4006:
        return 'A sessão de voz expirou. Entre na call novamente.'
      case 4014:
        return 'A conta foi desconectada da call pelo Discord (kick ou movida de canal).'
      case 4015:
        return 'O servidor de voz pediu reconexão. Tente entrar na call de novo.'
      case 4016:
        return 'O modo de criptografia de voz não é suportado por esta versão.'
      case 4017:
        return 'O Discord exigiu E2EE/DAVE e o módulo @snazzah/davey não carregou. Reinstale o app ou avise o suporte.'
      default:
        return code ? `${fallback} (código ${code})` : fallback
    }
  }

  private bindDjsConnection(entry: PoolEntry, connection: any) {
    if (!connection || connection.__hellDjsBound) return
    connection.__hellDjsBound = true

    connection.on('stateChange', (oldState: any, newState: any) => {
      if (entry.djsConnection !== connection) return
      const from = oldState?.status
      const to = newState?.status
      const code = newState?.closeCode
      logger.info('AccountPool', `Voz ${entry.tokenId}: ${from} -> ${to}${code ? ` (código ${code})` : ''}`)
      if (to === 'ready') {
        entry.lastError = null
      } else if (to === 'disconnected' || to === 'destroyed') {
        entry.playing = false
        entry.voiceChannelId = null
        if (to === 'disconnected') {
          entry.lastError = this.voiceCloseMessage(
            code,
            'A conexão de voz caiu. Entre na call novamente.',
          )
        }
      }
    })

    connection.on('error', (err: any) => {
      if (entry.djsConnection !== connection) return
      entry.lastError = err?.message || String(err)
      logger.warn('AccountPool', `Voz ${entry.tokenId}: ${entry.lastError}`)
    })
  }

  private async joinDjsVoice(
    entry: PoolEntry,
    channel: any,
    normalizedId: string,
    options: { selfMute?: boolean; selfDeaf?: boolean },
  ): Promise<any> {
    const djs = getDjsVoice()
    const guild = channel.guild
    const guildId = String(guild.id)
    // Grupo único por conta: sem isso o @discordjs/voice reaproveita a MESMA
    // conexão para todas as contas no mesmo servidor e só uma entra na call.
    const group = `hell:${entry.client.user.id}`

    if (
      entry.djsConnection &&
      entry.djsConnection.state?.status === 'ready' &&
      String(entry.djsConnection.joinConfig?.channelId) === normalizedId
    ) {
      entry.voiceChannelId = normalizedId
      entry.lastError = null
      return entry.djsConnection
    }

    const previous = entry.djsConnection
    entry.djsConnection = null
    try { previous?.destroy?.() } catch {}
    try {
      const stale = djs.getVoiceConnection(guildId, group)
      stale?.destroy?.()
    } catch {}

    const connection = djs.joinVoiceChannel({
      channelId: normalizedId,
      guildId,
      group,
      adapterCreator: guild.voiceAdapterCreator,
      selfMute: !!options.selfMute,
      selfDeaf: !!options.selfDeaf,
      daveEncryption: true,
      debug: true,
    })

    entry.voiceMode = 'djs'
    entry.djsConnection = connection
    entry.guildId = guildId
    entry.group = group
    this.bindDjsConnection(entry, connection)

    try {
      await djs.entersState(connection, djs.VoiceConnectionStatus.Ready, 30_000)
    } catch {
      const state = connection.state
      const code = state?.status === 'disconnected' ? state.closeCode : undefined
      entry.djsConnection = null
      entry.voiceChannelId = null
      try { connection.destroy() } catch {}
      throw new Error(this.voiceCloseMessage(
        code,
        state?.status === 'disconnected'
          ? 'A conexão de voz foi encerrada antes de ficar pronta.'
          : 'A conexão de voz não ficou pronta em 30s (rede/UDP bloqueado?).',
      ))
    }

    entry.connection = null
    entry.voiceChannelId = normalizedId
    entry.lastError = null
    logger.info('AccountPool', `Conta ${entry.tokenId} entrou na call ${normalizedId} via DAVE`)
    return connection
  }

  private createDjsPlayer(entry: PoolEntry): any {
    const djs = getDjsVoice()
    if (entry.djsPlayer) return entry.djsPlayer

    const player = djs.createAudioPlayer({
      behaviors: { noSubscriber: 'play', maxMissedFrames: 250 },
    })

    player.on('error', (err: any) => {
      if (entry.djsPlayer !== player) return
      entry.lastError = err?.message || String(err)
      entry.playing = false
      logger.warn('AccountPool', `Áudio ${entry.tokenId}: ${entry.lastError}`)
    })

    player.on('stateChange', (oldState: any, newState: any) => {
      if (entry.djsPlayer !== player) return
      if (newState.status === 'playing') {
        entry.lastError = null
        logger.info('AccountPool', `Áudio ${entry.tokenId} tocando`)
      } else if (newState.status === 'idle') {
        if (entry.playing && entry.loop && entry.source) {
          setTimeout(() => {
            if (entry.playing && entry.loop && entry.source && entry.djsPlayer === player) {
              try { this.startDjsResource(entry) } catch (err: any) {
                entry.playing = false
                entry.lastError = err?.message || String(err)
              }
            }
          }, 250)
        } else {
          entry.playing = false
        }
      }
      void oldState
    })

    entry.djsPlayer = player
    return player
  }

  private buildDjsResource(source: VoiceSource): any {
    const djs = getDjsVoice()
    const volume = typeof source.volume === 'number' ? Math.max(0.1, Math.min(3, source.volume)) : 1.5

    if (source.kind === 'noise') {
      // PCM s16le 48 kHz estéreo direto: independe de ffmpeg.
      const resource = djs.createAudioResource(this.createNoiseStream(1), {
        inputType: djs.StreamType.Raw,
        inlineVolume: true,
      })
      resource.volume?.setVolume(Math.min(1, volume))
      return resource
    }

    const resolved = this.resolveResource(source)
    if (source.kind === 'recording' && /\.webm$/i.test(resolved.resource)) {
      const resource = djs.createAudioResource(fs.createReadStream(resolved.resource), {
        inputType: djs.StreamType.WebmOpus,
        inlineVolume: true,
      })
      resource.volume?.setVolume(Math.min(1, resolved.volume))
      return resource
    }

    const resource = djs.createAudioResource(resolved.resource, { inlineVolume: true })
    resource.volume?.setVolume(Math.min(1, resolved.volume))
    return resource
  }

  private startDjsResource(entry: PoolEntry) {
    const player = entry.djsPlayer
    const source = entry.source
    if (!player || !source) throw new Error('Nada para tocar')
    const resource = this.buildDjsResource(source)
    player.play(resource)
  }

  private async playDjs(entry: PoolEntry, source: VoiceSource): Promise<void> {
    const djs = getDjsVoice()
    const connection = entry.djsConnection
    if (!djs || !connection) throw new Error('A conta não está em uma call')

    if (connection.state?.status !== 'ready') {
      try {
        await djs.entersState(connection, djs.VoiceConnectionStatus.Ready, 15_000)
      } catch {
        throw new Error(
          `A call ainda não está pronta (${connection.state?.status || 'desconhecida'}). ` +
          (entry.lastError ? `${entry.lastError} ` : '') +
          'Aguarde alguns segundos ou entre na call novamente.',
        )
      }
    }

    const player = this.createDjsPlayer(entry)
    // subscribe é idempotente para o mesmo player; recria se necessário.
    if (!connection.subscribe(player)) {
      throw new Error('Não foi possível vincular o player à conexão de voz')
    }

    entry.source = source
    entry.loop = source.loop !== false
    entry.playing = true
    entry.lastError = null
    this.startDjsResource(entry)

    setTimeout(() => {
      if (entry.djsPlayer !== player || !entry.playing) return
      const status = player.state?.status
      if (status !== 'playing' && status !== 'buffering') {
        entry.lastError = 'O áudio não começou a tocar. Verifique o arquivo/URL ou reconecte a conta na call.'
        logger.warn('AccountPool', `Áudio ${entry.tokenId}: ${entry.lastError}`)
      }
    }, 3_000)
  }

  async joinVoice(tokenId: string, channelId: string, options: { selfMute?: boolean; selfDeaf?: boolean } = {}): Promise<any> {
    const entry = await this.ensure(tokenId)
    const client = entry.client
    if (!client?.user?.id) throw new Error('Conta não está conectada ao Discord')

    const normalizedId = String(channelId || '').replace(/[^0-9]/g, '')
    if (!normalizedId) throw new Error('Informe o ID do canal de voz')

    let channel: any = client.channels.cache.get(normalizedId) || null
    if (!channel) {
      channel = await client.channels.fetch(normalizedId).catch((err: any) => {
        throw new Error(
          `Canal ${normalizedId} não encontrado ou a conta não tem acesso (${err?.message || 'fetch falhou'}). ` +
          'Confira se o ID é do canal de voz e se a conta está dentro do servidor.',
        )
      })
    }

    // Garante que o canal venha com a guild associada (cache pode devolver raw).
    if (!channel.guild && channel.guildId) {
      const guild = client.guilds.cache.get(channel.guildId) || await client.guilds.fetch(channel.guildId).catch(() => null)
      if (guild) {
        channel = guild.channels.cache.get(normalizedId) || await guild.channels.fetch(normalizedId).catch(() => channel)
      }
    }

    const type = String(channel?.type)
    const voiceTypes = ['GUILD_VOICE', 'GUILD_STAGE_VOICE', '2', '13', 'DM', 'GROUP_DM']
    if (!voiceTypes.includes(type)) {
      throw new Error(`O ID ${normalizedId} é de um canal do tipo ${type || 'desconhecido'}, não de voz.`)
    }

    if (channel.guild) {
      // Sem o membro em cache, o fork calcula joinable como false por engano.
      if (!channel.guild.members.cache.has(client.user.id)) {
        await channel.guild.members.fetch(client.user.id).catch(() => {})
      }
      if (channel.joinable === false) {
        let canConnect: boolean | undefined
        try {
          const perms = channel.permissionsFor?.(client.user)
          if (perms?.has) canConnect = perms.has('CONNECT', false)
        } catch {}
        if (channel.full) throw new Error('O canal de voz está cheio e a conta não tem permissão de mover membros.')
        if (canConnect === false) throw new Error('A conta não tem permissão de Conectar nesse canal de voz.')
        throw new Error('A conta não pode entrar nesse canal de voz (sem permissão de Conectar ou canal bloqueado).')
      }
    }

    const manager = entry.client.voice
    // Caminho principal: @discordjs/voice com DAVE (exigido pelo Discord).
    if (getDjsVoice() && channel.guild) {
      if (entry.connection) {
        try { entry.connection.disconnect?.() } catch {}
        entry.connection = null
      }
      return this.joinDjsVoice(entry, channel, normalizedId, options)
    }

    // Fallback legado (DM/Group DM ou módulo indisponível).
    const isReadyConnection = (conn: any) =>
      !!conn && String(conn.channel?.id) === normalizedId && conn.status === 0 && !!conn.authentication?.secret_key

    const liveConnection = manager?.connection
    if (isReadyConnection(liveConnection)) {
      entry.connection = liveConnection
      entry.voiceChannelId = normalizedId
      entry.lastError = null
      this.bindConnection(entry, liveConnection)
      return liveConnection
    }

    logger.info('AccountPool', `Conectando ${tokenId} ao canal ${normalizedId} (tipo=${type})`)

    // Se a conta já está em outra call, o fork reaproveita o mesmo objeto e
    // mantém a chave antiga; desconecta antes para forçar um handshake novo.
    if (liveConnection && String(liveConnection.channel?.id) !== normalizedId) {
      try { liveConnection.disconnect?.() } catch {}
      const clearDeadline = Date.now() + 3_000
      while (manager?.connection && Date.now() < clearDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    if (entry.connection) {
      try { entry.connection.disconnect?.() } catch {}
      entry.connection = null
      entry.voiceChannelId = null
    }

    let joinError: any = null
    let connection: any = null

    for (let attempt = 0; attempt < 2 && !connection; attempt++) {
      if (attempt > 0) {
        // Descarta uma conexão travada e força um handshake novo.
        const stale = manager?.connection
        try { stale?.disconnect?.() } catch {}
        for (let i = 0; i < 12 && manager?.connection; i++) {
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
        logger.info('AccountPool', `Reconectando voz de ${tokenId} (tentativa ${attempt + 1})`)
      }

      joinError = null
      try {
        // Não aguardamos a promise do fork: em algumas versões o evento
        // 'ready' nunca dispara, mesmo com o áudio já funcional.
        Promise.resolve(manager.joinChannel(channel, {
          selfMute: !!options.selfMute,
          selfDeaf: !!options.selfDeaf,
        })).catch((err: any) => {
          joinError = err
          logger.warn('AccountPool', `joinChannel ${tokenId}: ${err?.message || err}`)
        })
      } catch (err) {
        joinError = err
      }

      const deadline = Date.now() + 15_000
      while (Date.now() < deadline) {
        const current = manager?.connection
        // secret_key é o que realmente libera o envio de áudio.
        if (isReadyConnection(current)) {
          connection = current
          break
        }
        if (joinError && !manager?.connection) break
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    }

    if (!connection) {
      const message = joinError?.message || String(joinError || '')
      if (/VOICE_JOIN_CHANNEL/i.test(message)) {
        throw new Error('O Discord recusou entrar no canal (permissão de Conectar ou canal cheio).')
      }
      if (/timeout|tempo esgotado/i.test(message)) {
        throw new Error('Tempo esgotado ao conectar na call. Verifique a conexão/proxy da conta e tente de novo.')
      }
      throw new Error(
        'A conta entrou no canal, mas o handshake de áudio do Discord não completou. ' +
        'Isso costuma ser UDP bloqueado, VPN/proxy ativo ou região. Desative VPN/proxy, troque de rede ou teste outra conta.' +
        (message ? ` (${message})` : ''),
      )
    }

    entry.connection = connection
    entry.voiceChannelId = normalizedId
    entry.lastError = null
    this.bindConnection(entry, connection)
    connection.once('disconnect', () => {
      if (entry.connection === connection) {
        entry.connection = null
        entry.voiceChannelId = null
        entry.playing = false
      }
    })
    logger.info('AccountPool', `Conta ${tokenId} entrou na call ${normalizedId}`)
    return connection
  }

  async joinVoiceMany(tokenIds: string[], channelId: string, options: { selfMute?: boolean; selfDeaf?: boolean; concurrency?: number } = {}) {
    const unique = Array.from(new Set(tokenIds.map(String).filter(Boolean)))
    const results: Array<{ tokenId: string; success: boolean; error?: string; username?: string }> = []
    let index = 0
    const worker = async () => {
      while (index < unique.length) {
        const current = unique[index++]
        try {
          await this.joinVoice(current, channelId, options)
          const entry = this.entries.get(current)
          results.push({ tokenId: current, success: true, username: entry?.client?.user?.username })
        } catch (err: any) {
          results.push({ tokenId: current, success: false, error: err?.message || String(err) })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(options.concurrency || 3, unique.length)) }, () => worker()))
    return results
  }

  async leaveVoice(tokenId: string): Promise<boolean> {
    const entry = this.entries.get(tokenId)
    if (!entry) return false
    try { this.stopAudio(tokenId) } catch {}

    if (entry.voiceMode === 'djs' || entry.djsConnection) {
      const connection = entry.djsConnection
      entry.djsConnection = null
      entry.voiceChannelId = null
      entry.playing = false
      try { entry.djsPlayer?.stop?.(true) } catch {}
      try { connection?.destroy?.() } catch {}
      // Garante remoção do cache global mesmo se a referência se perdeu.
      try {
        const djs = getDjsVoice()
        if (djs && entry.guildId && entry.group) {
          djs.getVoiceConnection?.(entry.guildId, entry.group)?.destroy?.()
        }
      } catch {}
      try { entry.connection?.disconnect?.() } catch {}
      entry.connection = null
      entry.voiceMode = 'legacy'
      return !!connection
    }

    const candidates = new Set<any>()
    if (entry.connection) candidates.add(entry.connection)
    const live = entry.client?.voice?.connection
    if (live) candidates.add(live)

    let had = false
    for (const conn of candidates) {
      had = true
      try { conn.disconnect?.() } catch {}
      try { conn._disconnect?.() } catch {}
    }

    entry.connection = null
    entry.voiceChannelId = null
    entry.playing = false
    return had
  }

  async leaveVoiceMany(tokenIds?: string[]): Promise<number> {
    const list = tokenIds?.length ? tokenIds : Array.from(this.entries.keys())
    let count = 0
    for (const id of list) {
      if (await this.leaveVoice(id)) count++
    }
    return count
  }

  async ensureNoiseFile(duration = 20): Promise<string> {
    const file = path.join(this.voiceDir, `noise-${duration}s.wav`)
    if (fs.existsSync(file) && fs.statSync(file).size > 1000) return file

    const sampleRate = 48000
    const channels = 2
    const totalFrames = sampleRate * duration
    const dataSize = totalFrames * channels * 2
    const buffer = Buffer.alloc(44 + dataSize)
    buffer.write('RIFF', 0)
    buffer.writeUInt32LE(36 + dataSize, 4)
    buffer.write('WAVE', 8)
    buffer.write('fmt ', 12)
    buffer.writeUInt32LE(16, 16)
    buffer.writeUInt16LE(1, 20)
    buffer.writeUInt16LE(channels, 22)
    buffer.writeUInt32LE(sampleRate, 24)
    buffer.writeUInt32LE(sampleRate * channels * 2, 28)
    buffer.writeUInt16LE(channels * 2, 32)
    buffer.writeUInt16LE(16, 34)
    buffer.write('data', 36)
    buffer.writeUInt32LE(dataSize, 40)

    let phase = 0
    let offset = 44
    for (let i = 0; i < totalFrames; i++) {
      const t = i / sampleRate
      const sweep = 520 + 620 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * t))
      phase += (2 * Math.PI * sweep) / sampleRate
      const tone = Math.sin(phase) * 0.55 + Math.sin(phase * 1.5) * 0.25
      const noise = (Math.random() * 2 - 1) * 0.35
      const gate = Math.sin(2 * Math.PI * 2.2 * t) > -0.2 ? 1 : 0.35
      const sample = Math.max(-1, Math.min(1, (tone + noise) * gate * 0.95))
      const value = Math.round(sample * 32767)
      buffer.writeInt16LE(value, offset)
      buffer.writeInt16LE(value, offset + 2)
      offset += 4
    }

    fs.writeFileSync(file, buffer)
    return file
  }

  private resolveResource(source: VoiceSource): { resource: string; volume: number; loop: boolean } {
    const volume = typeof source.volume === 'number' ? Math.max(0.1, Math.min(3, source.volume)) : 1.5
    const loop = source.loop !== false
    if (source.kind === 'noise') {
      // Arquivo síncrono garantido; usamos a versão curta e loop.
      const file = path.join(this.voiceDir, 'noise-20s.wav')
      if (!fs.existsSync(file)) {
        // gera de forma síncrona mínima se ainda não existir
        const sampleRate = 48000
        const channels = 2
        const duration = 20
        const totalFrames = sampleRate * duration
        const dataSize = totalFrames * channels * 2
        const buffer = Buffer.alloc(44 + dataSize)
        buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + dataSize, 4); buffer.write('WAVE', 8)
        buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20)
        buffer.writeUInt16LE(channels, 22); buffer.writeUInt32LE(sampleRate, 24)
        buffer.writeUInt32LE(sampleRate * channels * 2, 28); buffer.writeUInt16LE(channels * 2, 32)
        buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(dataSize, 40)
        let phase = 0
        let offset = 44
        for (let i = 0; i < totalFrames; i++) {
          const t = i / sampleRate
          phase += (2 * Math.PI * (520 + 620 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * t)))) / sampleRate
          const sample = Math.max(-1, Math.min(1, (Math.sin(phase) * 0.55 + Math.sin(phase * 1.5) * 0.25 + (Math.random() * 2 - 1) * 0.35) * 0.95))
          const value = Math.round(sample * 32767)
          buffer.writeInt16LE(value, offset); buffer.writeInt16LE(value, offset + 2); offset += 4
        }
        fs.writeFileSync(file, buffer)
      }
      return { resource: file, volume, loop }
    }
    if (source.kind === 'url') {
      if (!source.url) throw new Error('URL de áudio não informada')
      return { resource: source.url, volume, loop }
    }
    const file = source.path
    if (!file) throw new Error('Arquivo de áudio não informado')
    const resolved = path.resolve(file)
    if (!fs.existsSync(resolved)) throw new Error('Arquivo de áudio não encontrado')
    return { resource: resolved, volume, loop }
  }

  private createNoiseStream(volume = 1.5): Readable {
    const sampleRate = 48000
    const channels = 2
    const framesPerChunk = 960
    let frameIndex = 0
    let phase = 0
    const gain = Math.max(0.1, Math.min(3, volume))
    return new Readable({
      read() {
        const buffer = Buffer.alloc(framesPerChunk * channels * 2)
        let offset = 0
        for (let i = 0; i < framesPerChunk; i++) {
          const t = (frameIndex + i) / sampleRate
          const sweep = 520 + 620 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * t))
          phase += (2 * Math.PI * sweep) / sampleRate
          if (phase > 2 * Math.PI) phase -= 2 * Math.PI
          const tone = Math.sin(phase) * 0.55 + Math.sin(phase * 1.5) * 0.25
          const noise = (Math.random() * 2 - 1) * 0.35
          const gate = Math.sin(2 * Math.PI * 2.2 * t) > -0.2 ? 1 : 0.35
          const sample = Math.max(-1, Math.min(1, (tone + noise) * gate * 0.95 * gain))
          const value = Math.round(sample * 32767)
          buffer.writeInt16LE(value, offset)
          buffer.writeInt16LE(value, offset + 2)
          offset += 4
        }
        frameIndex += framesPerChunk
        this.push(buffer)
      },
    })
  }

  async play(tokenId: string, source: VoiceSource): Promise<void> {
    const entry = this.entries.get(tokenId)
    if (!entry) throw new Error('Conta não encontrada na pool de voz')

    if (getDjsVoice() && entry.voiceMode === 'djs' && entry.djsConnection) {
      return this.playDjs(entry, source)
    }

    // Prefere a conexão viva do manager: depois de um reconnect do gateway ela
    // pode ser outra instância, e a antiga guardada em entry.connection morre.
    let connection = entry.client?.voice?.connection || entry.connection
    if (!connection) throw new Error('A conta não está em uma call')

    // Aguarda o handshake de voz (status CONNECTED + chave de criptografia),
    // que é o que realmente libera o envio de áudio.
    const deadline = Date.now() + 10_000
    while (Date.now() < deadline) {
      const live = entry.client?.voice?.connection || connection
      connection = live
      const ready = typeof connection.status === 'number' ? connection.status === 0 : true
      const hasKey = !!connection.authentication?.secret_key
      if (ready && hasKey && connection.sockets?.udp) break
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    if (typeof connection.status === 'number' && connection.status !== 0) {
      throw new Error('A call ainda não terminou de conectar. Aguarde alguns segundos e toque o áudio de novo.')
    }
    if (!connection.authentication?.secret_key) {
      throw new Error(
        'A conta entrou no canal, mas o servidor de voz do Discord não completou o handshake (UDP bloqueado, VPN/proxy ou região). ' +
        'Desative VPN/proxy, troque de rede ou teste com outra conta.',
      )
    }

    entry.connection = connection
    this.bindConnection(entry, connection)
    if (!entry.voiceChannelId && connection.channel?.id) entry.voiceChannelId = String(connection.channel.id)

    const loop = source.loop !== false
    const volume = typeof source.volume === 'number' ? Math.max(0.1, Math.min(3, source.volume)) : 1.5

    // Recriado a cada início: streams de leitura e PCM não podem ser
    // reutilizados no loop (o segundo play recebia um stream já consumido).
    const buildSource = (): { resource: any; options: any } => {
      if (source.kind === 'noise') {
        // PCM 16-bit estéreo 48 kHz direto no encoder: não depende de ffmpeg.
        return {
          resource: this.createNoiseStream(volume),
          options: { type: 'converted', volume: false, highWaterMark: 8 },
        }
      }
      const resolved = this.resolveResource(source)
      if (source.kind === 'recording' && /\.webm$/i.test(resolved.resource)) {
        // WebM do MediaRecorder já é Opus; demux direto evita depender do ffmpeg.
        return {
          resource: fs.createReadStream(resolved.resource),
          options: { type: 'webm/opus', volume: false },
        }
      }
      return { resource: resolved.resource, options: { volume: resolved.volume } }
    }

    entry.source = source
    entry.loop = loop
    entry.playing = true
    entry.lastError = null

    const start = () => {
      if (!entry.connection || !entry.playing) return
      try {
        const { resource, options } = buildSource()
        const dispatcher = entry.connection.playAudio(resource, options)
        entry.dispatcher = dispatcher
        let packets = 0

        const noteSendFailure = (message: string) => {
          if (!message) return
          entry.lastError = message
          logger.warn('AccountPool', `Áudio ${tokenId}: ${message}`)
        }

        dispatcher.on('debug', (message: any) => {
          const text = typeof message === 'string' ? message : message?.message
          if (text && /failed to send|no udp socket|not connected/i.test(String(text))) {
            noteSendFailure(String(text))
          }
        })

        dispatcher.once('finish', () => {
          if (entry.playing && entry.loop && entry.connection) {
            setTimeout(() => { if (entry.playing) start() }, 250)
          } else {
            entry.playing = false
          }
        })
        dispatcher.once('error', (err: any) => {
          entry.lastError = err?.message || String(err)
          entry.playing = false
          logger.warn('AccountPool', `Áudio ${tokenId}: ${entry.lastError}`)
        })

        // Watchdog: se nada foi enviado em ~1,5s, o áudio não está saindo.
        setTimeout(() => {
          if (!entry.playing || entry.dispatcher !== dispatcher) return
          packets = Number(dispatcher.count) || 0
          if (packets === 0) {
            noteSendFailure('Nenhum pacote de áudio foi enviado. Reconecte a conta na call e toque novamente.')
          } else {
            const live = entry.client?.voice?.connection
            logger.info(
              'AccountPool',
              `Áudio ${tokenId} ativo: ${packets} pacotes (voz status ${typeof live?.status === 'number' ? live.status : '?'})`,
            )
          }
        }, 1_500)
      } catch (err: any) {
        entry.lastError = err?.message || String(err)
        entry.playing = false
        logger.warn('AccountPool', `Falha ao tocar áudio em ${tokenId}: ${entry.lastError}`)
        throw err
      }
    }

    start()
  }

  async playMany(tokenIds: string[], source: VoiceSource) {
    const results: Array<{ tokenId: string; success: boolean; error?: string }> = []
    for (const tokenId of Array.from(new Set(tokenIds.map(String).filter(Boolean)))) {
      try {
        await this.play(tokenId, source)
        results.push({ tokenId, success: true })
      } catch (err: any) {
        results.push({ tokenId, success: false, error: err?.message || String(err) })
      }
    }
    return results
  }

  stopAudio(tokenId: string): boolean {
    const entry = this.entries.get(tokenId)
    if (!entry) return false
    entry.playing = false
    entry.loop = false
    try { entry.djsPlayer?.stop?.(true) } catch {}
    try { entry.dispatcher?.destroy?.() } catch {}
    try { entry.client?.voice?.connection?.player?.destroyDispatcher?.() } catch {}
    entry.dispatcher = null
    return true
  }

  stopAllAudio(tokenIds?: string[]): number {
    const list = tokenIds?.length ? tokenIds : Array.from(this.entries.keys())
    let count = 0
    for (const id of list) if (this.stopAudio(id)) count++
    return count
  }

  saveRecording(name: string, base64: string): { path: string; name: string } {
    const clean = (name || 'gravacao').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'gravacao'
    const data = base64.includes(',') ? base64.split(',').pop() || '' : base64
    const buffer = Buffer.from(data, 'base64')
    if (!buffer.length) throw new Error('Áudio vazio')
    if (buffer.length > 40 * 1024 * 1024) throw new Error('Áudio maior que 40 MB')
    const file = path.join(this.recordingsDir, `${clean}-${Date.now()}.webm`)
    fs.writeFileSync(file, buffer)
    return { path: file, name: path.basename(file) }
  }

  listRecordings(): Array<{ name: string; path: string; size: number; createdAt: string }> {
    try {
      return fs.readdirSync(this.recordingsDir)
        .filter((file) => /\.(webm|ogg|mp3|wav|m4a)$/i.test(file))
        .map((file) => {
          const full = path.join(this.recordingsDir, file)
          const stat = fs.statSync(full)
          return { name: file, path: full, size: stat.size, createdAt: stat.birthtime.toISOString() }
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    } catch {
      return []
    }
  }

  status() {
    return Array.from(this.entries.values()).map((entry) => {
      const live = entry.client?.voice?.connection
      const djs = entry.voiceMode === 'djs' ? entry.djsConnection : null
      const djsChannel = djs?.joinConfig?.channelId
      return {
        tokenId: entry.tokenId,
        username: entry.client?.user?.username || null,
        id: entry.client?.user?.id || null,
        ready: !!entry.ready && !!entry.client?.isReady?.(),
        ping: Math.max(0, Math.round(entry.client?.ws?.ping || 0)),
        guilds: entry.client?.guilds?.cache?.size || 0,
        voiceChannelId: entry.voiceChannelId || (djsChannel ? String(djsChannel) : null) || (live?.channel?.id ? String(live.channel.id) : null),
        voiceStatus: djs ? this.djsStatusToNumber(djs) : (live && typeof live.status === 'number' ? live.status : null),
        playing: entry.playing,
        lastError: entry.lastError,
      }
    })
  }
}

export const accountPool = new AccountPoolService()
