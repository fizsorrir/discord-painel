
import { discord } from '../../services/discord.service'
import axios from 'axios'
import { lookup as dnsLookup, reverse as dnsReverse } from 'dns/promises'
import { isIP } from 'net'
import { osintRestGet, resolveOsintCredential } from './osint-deep.service'
import { decodeBadges } from '../../utils/badges'

const USER_CACHE_TTL_MS = 30_000
const userLookupCache = new Map<string, { expiresAt: number; data: any }>()

export async function lookupUser(userId: string, tokenId?: string) {
  if (!/^\d{15,21}$/.test(userId)) {
    throw Object.assign(new Error('ID de usuário inválido'), { statusCode: 400 })
  }

  const cached = userLookupCache.get(userId)
  if (cached && cached.expiresAt > Date.now()) return cached.data
  if (cached) userLookupCache.delete(userId)

  const cred = resolveOsintCredential(tokenId)
  const client = (() => {
    try { return discord.getActiveClient() } catch { return null }
  })()

  // REST primeiro: /users/:id foi restringido para user tokens, então usamos /profile.
  let profile = cred ? await osintRestGet<any>(cred.value, `/users/${userId}/profile`) : null
  let raw = profile?.user || (cred ? await osintRestGet<any>(cred.value, `/users/${userId}`) : null)

  if (!raw && client) {
    const fetched = await client.users.fetch(userId, { force: true }).catch(() => null)
    if (fetched) {
      raw = {
        id: fetched.id,
        username: fetched.username,
        discriminator: fetched.discriminator,
        global_name: fetched.globalName,
        avatar: fetched.avatar,
        banner: fetched.banner,
        accent_color: fetched.accentColor,
        avatar_decoration_data: fetched.avatarDecorationData
          ? { asset: fetched.avatarDecorationData.asset }
          : null,
        bot: fetched.bot,
        system: fetched.system,
        public_flags: fetched.publicFlags?.bitfield ?? fetched.flags?.bitfield,
      }
    }
  }

  if (!raw) {
    throw Object.assign(new Error('Usuário não encontrado ou ID inválido'), { statusCode: 404 })
  }

  const creationDate = new Date((Number(BigInt(userId) >> BigInt(22)) + 1420070400000))
  const avatarHash: string | null = raw.avatar || null
  const bannerHash: string | null = raw.banner || null
  const decorationAsset: string | undefined = raw.avatar_decoration_data?.asset

  const accentColor = raw.accent_color ?? null
  const connectedAccounts = profile?.connected_accounts || []

  const data = {
    id: raw.id || userId,
    username: raw.username,
    discriminator: raw.discriminator || '0',
    tag: raw.discriminator && raw.discriminator !== '0' ? `${raw.username}#${raw.discriminator}` : raw.username,
    globalName: raw.global_name || null,
    avatar: avatarHash
      ? `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.${avatarHash.startsWith('a_') ? 'gif' : 'png'}?size=1024`
      : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(userId) >> BigInt(22)) % 6}.png`,
    banner: bannerHash
      ? `https://cdn.discordapp.com/banners/${userId}/${bannerHash}.${bannerHash.startsWith('a_') ? 'gif' : 'png'}?size=1024`
      : null,
    accentColor,
    accentColorHex: accentColor != null ? `#${Number(accentColor).toString(16).padStart(6, '0')}` : null,
    avatarDecoration: decorationAsset
      ? `https://cdn.discordapp.com/avatar-decoration-presets/${decorationAsset}.${decorationAsset.startsWith('a_') ? 'gif' : 'png'}?size=240`
      : null,
    createdAt: creationDate.toISOString(),
    ageDays: Math.floor((Date.now() - creationDate.getTime()) / 86_400_000),
    bot: !!raw.bot,
    system: !!raw.system,
    flags: raw.public_flags ? decodeBadges(raw.public_flags, profile?.premium_type || 0).map((b) => b.tooltip) : [],
    publicFlags: raw.public_flags ? String(raw.public_flags) : null,
    connectedAccounts,
    bio: profile?.user_profile?.bio || null,
    pronouns: profile?.user_profile?.pronouns || null,
    badges: decodeBadges(raw.public_flags, profile?.premium_type || 0),
    premiumType: profile?.premium_type || 0,
    profile: profile || null,
  }
  userLookupCache.set(userId, { expiresAt: Date.now() + USER_CACHE_TTL_MS, data })
  return data
}

export async function lookupInvite(inviteCode: string) {
  try {
    const code = inviteCode.replace(/https:\/\/discord\.gg\//, '').replace(/discord\.gg\//, '').replace(/discord\.com\/invite\//, '')

    // REST público primeiro: não exige gateway conectado.
    try {
      const rest = await axios.get(`https://discord.com/api/v10/invites/${encodeURIComponent(code)}?with_counts=true&with_expiration=true`, { timeout: 8000 })
      const inv = rest.data
      return {
        code: inv.code,
        guild: {
          id: inv.guild?.id,
          name: inv.guild?.name,
          icon: inv.guild?.icon ? `https://cdn.discordapp.com/icons/${inv.guild.id}/${inv.guild.icon}.${String(inv.guild.icon).startsWith('a_') ? 'gif' : 'png'}?size=512` : null,
          description: inv.guild?.description,
          verificationLevel: inv.guild?.verification_level,
          memberCount: inv.approximate_member_count ?? inv.member_count ?? 0,
          presenceCount: inv.approximate_presence_count ?? 0,
          approximateMemberCount: inv.approximate_member_count ?? 0,
          approximatePresenceCount: inv.approximate_presence_count ?? 0,
          nsfw: inv.guild?.nsfw_level ? inv.guild.nsfw_level > 1 : false,
        },
        channel: { id: inv.channel?.id, name: inv.channel?.name, type: inv.channel?.type },
        inviter: inv.inviter ? { id: inv.inviter.id, username: inv.inviter.username, tag: inv.inviter.username } : null,
        expiresAt: inv.expires_at || null,
      }
    } catch {}

    const client = (() => { try { return discord.getActiveClient() } catch { return null } })()
    if (!client) throw new Error('sem gateway')
    const invite = await client.fetchInvite(code)
    
    return {
      code: invite.code,
      guild: {
        id: invite.guild?.id,
        name: invite.guild?.name,
        icon: invite.guild?.iconURL({ dynamic: true, size: 512 }),
        description: (invite.guild as any).description,
        verificationLevel: invite.guild?.verificationLevel,
        memberCount: (invite as any).approximate_member_count ?? (invite as any).memberCount ?? 0,
        presenceCount: (invite as any).approximate_presence_count ?? (invite as any).presenceCount ?? 0,
        approximateMemberCount: (invite as any).approximate_member_count ?? 0,
        approximatePresenceCount: (invite as any).approximate_presence_count ?? 0,
        nsfw: (invite.guild as any).nsfwLevel !== 'SAFE'
      },
      channel: {
        id: invite.channel?.id,
        name: invite.channel?.name,
        type: invite.channel?.type
      },
      inviter: invite.inviter ? {
        id: invite.inviter.id,
        username: invite.inviter.username,
        tag: invite.inviter.tag
      } : null
    }
  } catch (err: any) {
    throw Object.assign(new Error('Invite inválido ou expirado'), { statusCode: 404 })
  }
}

/* -------------------------------------------------------------------------- */
/*                               Consulta de IP                               */
/* -------------------------------------------------------------------------- */

const IP_CACHE_TTL_MS = 5 * 60_000
const ipCache = new Map<string, { expiresAt: number; data: any }>()
const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i

async function fetchJson<T>(url: string, timeout = 6500): Promise<T> {
  const res = await axios.get<T>(url, {
    timeout,
    headers: { 'User-Agent': 'How-is-Hell-OSINT/1.0', Accept: 'application/json' },
    validateStatus: () => true,
  })
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
  return res.data
}

function emptyFlags() {
  return { proxy: false, vpn: false, tor: false, datacenter: false, mobile: false, crawler: false, abuser: false, bogon: false }
}

/** ipapi.is — HTTPS, sem chave. O free tier retorna campos achatados. */
async function lookupIpApiIs(ip: string) {
  const data = await fetchJson<any>(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`)
  if (!data?.ip) throw new Error(data?.error || 'sem dados')
  const loc = data.location || {}
  const asnText = typeof data.asn === 'string' ? data.asn : null
  const asnNumber = asnText ? Number(asnText.replace(/^AS/i, '').split(' ')[0]) || null : (data.asn?.asn ?? null)
  return {
    source: 'ipapi.is',
    country: loc.country ?? data.country ?? null,
    countryCode: loc.country_code ?? data.country_code ?? null,
    regionName: loc.state ?? data.region ?? null,
    city: loc.city ?? data.city ?? null,
    zip: loc.zip ?? data.zip ?? null,
    lat: loc.latitude ?? data.lat ?? null,
    lon: loc.longitude ?? data.lon ?? null,
    timezone: typeof loc.timezone === 'string' ? loc.timezone : (loc.timezone?.id ?? data.timezone ?? null),
    isp: asnText ?? data.company ?? loc.isp ?? null,
    org: data.company ?? asnText ?? null,
    as: asnText ?? (data.asn?.asn ? `AS${data.asn.asn} ${data.asn.descr ?? ''}`.trim() : null),
    asn: asnNumber,
    domain: data.asn?.domain ?? data.company?.domain ?? null,
    hostname: data.hostname ?? null,
    flags: {
      ...emptyFlags(),
      proxy: !!data.is_proxy,
      vpn: !!data.is_vpn,
      tor: !!data.is_tor,
      datacenter: !!data.is_datacenter,
      mobile: !!data.is_mobile,
      crawler: !!data.is_crawler,
      abuser: !!data.is_abuser,
      bogon: !!data.is_bogon,
    },
  }
}

/** ipwho.is — HTTPS, sem chave, ótimo fallback de geolocalização. */
async function lookupIpWhoIs(ip: string) {
  const data = await fetchJson<any>(`https://ipwho.is/${encodeURIComponent(ip)}`)
  if (!data?.ip || data.success === false) throw new Error(data?.message || 'sem dados')
  return {
    source: 'ipwho.is',
    country: data.country ?? null,
    countryCode: data.country_code ?? null,
    regionName: data.region ?? null,
    city: data.city ?? null,
    zip: data.postal ?? null,
    lat: data.latitude ?? null,
    lon: data.longitude ?? null,
    timezone: data.timezone?.id ?? null,
    isp: data.connection?.isp ?? null,
    org: data.connection?.org ?? null,
    as: data.connection?.asn ? `AS${data.connection.asn} ${data.connection.org ?? ''}`.trim() : null,
    asn: data.connection?.asn ?? null,
    domain: data.connection?.domain ?? null,
    flags: emptyFlags(),
  }
}

/** ipapi.co — HTTPS, sem chave (limite diário). */
async function lookupIpApiCo(ip: string) {
  const data = await fetchJson<any>(`https://ipapi.co/${encodeURIComponent(ip)}/json/`)
  if (!data?.ip || data.error) throw new Error(data?.reason || 'sem dados')
  return {
    source: 'ipapi.co',
    country: data.country_name ?? null,
    countryCode: data.country_code ?? null,
    regionName: data.region ?? null,
    city: data.city ?? null,
    zip: data.postal ?? null,
    lat: data.latitude ?? null,
    lon: data.longitude ?? null,
    timezone: data.timezone ?? null,
    isp: data.org ?? null,
    org: data.org ?? null,
    as: data.asn ? `AS${String(data.asn).replace(/^AS/i, '')}` : null,
    asn: data.asn ? Number(String(data.asn).replace(/^AS/i, '')) || null : null,
    domain: null,
    flags: emptyFlags(),
  }
}

/** ip-api.com — fallback em HTTP (o plano grátis não aceita HTTPS). */
async function lookupIpApiCom(ip: string) {
  const data = await fetchJson<any>(
    `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,proxy,hosting,mobile,query`,
  )
  if (data?.status !== 'success') throw new Error(data?.message || 'sem dados')
  return {
    source: 'ip-api.com',
    country: data.country ?? null,
    countryCode: data.countryCode ?? null,
    regionName: data.regionName ?? null,
    city: data.city ?? null,
    zip: data.zip ?? null,
    lat: data.lat ?? null,
    lon: data.lon ?? null,
    timezone: data.timezone ?? null,
    isp: data.isp ?? null,
    org: data.org ?? null,
    as: data.as ?? null,
    asn: data.as ? Number(String(data.as).replace(/^AS/i, '').split(' ')[0]) || null : null,
    domain: null,
    flags: {
      ...emptyFlags(),
      proxy: !!data.proxy,
      datacenter: !!data.hosting,
      mobile: !!data.mobile,
    },
  }
}

/**
 * Consulta um IP (IPv4/IPv6) ou resolve um domínio e retorna geolocalização,
 * ASN, ISP, DNS reverso e flags de segurança. Tenta múltiplos provedores
 * HTTPS para funcionar mesmo quando um deles está bloqueado ou limitado.
 */
export async function lookupIP(rawQuery: string) {
  const query = (rawQuery || '').trim().replace(/^\[|\]$/g, '')
  if (!query) {
    throw Object.assign(new Error('Informe um IP ou domínio'), { statusCode: 400 })
  }

  const cacheKey = query.toLowerCase()
  const cached = ipCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.data

  let ip = query
  let hostname: string | null = null

  if (!isIP(query)) {
    if (!HOSTNAME_RE.test(query)) {
      throw Object.assign(new Error('Endereço inválido. Use um IPv4, IPv6 ou domínio (ex: discord.com).'), { statusCode: 400 })
    }
    const resolved = await dnsLookup(query).catch(() => null)
    if (!resolved?.address) {
      throw Object.assign(new Error(`Não foi possível resolver o domínio "${query}".`), { statusCode: 404 })
    }
    hostname = query
    ip = resolved.address
  }

  const providers = [lookupIpApiCom, lookupIpWhoIs, lookupIpApiIs, lookupIpApiCo]
  const failures: string[] = []
  let base: any = null
  for (const provider of providers) {
    try {
      base = await provider(ip)
      break
    } catch (err: any) {
      failures.push(`${provider.name}: ${err?.message || err}`)
    }
  }

  if (!base) {
    throw Object.assign(
      new Error('Nenhum provedor de IP respondeu agora. Tente novamente em instantes.'),
      { statusCode: 502, details: failures },
    )
  }

  const reverseDns = await dnsReverse(ip).then((names) => names[0] || null).catch(() => null)
  const lat = base.lat
  const lon = base.lon
  const hasCoords = typeof lat === 'number' && typeof lon === 'number'

  const data = {
    ...base,
    ip,
    ipVersion: ip.includes(':') ? 'IPv6' : 'IPv4',
    hostname: hostname ?? base.hostname ?? null,
    reverseDns,
    // Campos legados usados por telas antigas.
    proxy: base.flags?.proxy || base.flags?.vpn || base.flags?.tor || false,
    lat,
    lon,
    mapUrl: hasCoords ? `https://www.google.com/maps?q=${lat},${lon}` : null,
    osmUrl: hasCoords ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}` : null,
    osmEmbed: hasCoords
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${lon - 0.08}%2C${lat - 0.05}%2C${lon + 0.08}%2C${lat + 0.05}&layer=mapnik&marker=${lat}%2C${lon}`
      : null,
    queriedAt: new Date().toISOString(),
  }

  ipCache.set(cacheKey, { expiresAt: Date.now() + IP_CACHE_TTL_MS, data })
  return data
}

/**
 * Consulta o IP público de saída do app (útil para checar proxy/VPN ativo).
 */
export async function lookupSelfIP() {
  const info = await fetchJson<any>('https://ipwho.is/')
  if (!info?.ip) throw Object.assign(new Error('Não foi possível descobrir o IP público'), { statusCode: 502 })
  return lookupIP(info.ip)
}

export async function getSocialOsint(userId: string, tokenId?: string) {
  const cred = resolveOsintCredential(tokenId)
  if (!cred) throw new Error('Nenhuma conta disponível')

  try {
    const profile = await osintRestGet<any>(cred.value, `/users/${userId}/profile`)
    if (!profile) throw new Error('Perfil não encontrado')

    const social: any = {
      connections: profile.connected_accounts || [],
      roblox: null
    }

    // Se tiver roblox, buscar info extra
    const robloxConn = profile.connected_accounts?.find((a: any) => a.type === 'roblox')
    if (robloxConn) {
      try {
        const rbRes = await axios.get(`https://users.roblox.com/v1/users/${robloxConn.id}`)
        social.roblox = {
          id: rbRes.data.id,
          name: rbRes.data.name,
          displayName: rbRes.data.displayName,
          description: rbRes.data.description,
          created: rbRes.data.created,
          isBanned: rbRes.data.isBanned,
          externalAppDisplayName: rbRes.data.externalAppDisplayName
        }
      } catch {}
    }

    return social
  } catch (err) {
    throw new Error('Não foi possível obter dados sociais')
  }
}

