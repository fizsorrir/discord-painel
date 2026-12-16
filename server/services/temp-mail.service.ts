import fs from 'fs'
import path from 'path'
import { config } from '../config'
import { logger } from '../core/logger'

const GUERRILLA_API = 'https://api.guerrillamail.com/ajax.php'

/** Provedores com API tipo Mail.tm (Mail.tm e Mail.gw compartilham o mesmo contrato). */
const MAILTM_BASES: Record<string, string> = {
  mailtm: 'https://api.mail.tm',
  mailgw: 'https://api.mail.gw',
}

export interface TempInbox {
  id: string
  email: string
  sidToken: string
  provider: string
  createdAt: string
  label?: string
  password?: string
  accountId?: string
  token?: string
  domain?: string
  note?: string
}

export interface TempMessage {
  id: string
  from: string
  subject: string
  excerpt: string
  timestamp: number
  read: boolean
  body?: string
  bodyText?: string
  codes?: string[]
  links?: string[]
}

export interface TempProvider {
  id: string
  name: string
  description: string
  domains: string[]
  recommended?: boolean
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function extractCodes(text: string): string[] {
  const found = text.match(/\b\d{4,8}\b/g) || []
  return Array.from(new Set(found)).slice(0, 10)
}

function extractLinks(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s"'<>]+/g) || []
  return Array.from(new Set(found)).slice(0, 12)
}

function randomToken(length = 16): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let out = ''
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)]
  return out
}

function isMailtm(inbox: TempInbox): boolean {
  return inbox.provider === 'mailtm' || inbox.provider === 'mailgw'
}

class TempMailService {
  private inboxes: TempInbox[] = []
  private loaded = false
  private domainCache = new Map<string, { at: number; domains: string[] }>()

  private get filePath() {
    return path.join(config.storage.dataPath, 'temp-emails.json')
  }

  private load() {
    if (this.loaded) return
    this.loaded = true
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
        if (Array.isArray(raw)) {
          this.inboxes = raw.filter((item: any) => item?.email && (item?.sidToken || item?.password || item?.token))
        }
      }
    } catch (err) {
      logger.warn('TempMail', `Erro ao carregar caixas: ${err}`)
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.inboxes, null, 2), 'utf8')
    } catch (err) {
      logger.warn('TempMail', `Erro ao salvar caixas: ${err}`)
    }
  }

  private async mailtmRequest(base: string, endpoint: string, options: RequestInit = {}, token?: string): Promise<any> {
    const res = await fetch(`${base}${endpoint}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(25_000),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      const error: any = new Error(`Provedor HTTP ${res.status}: ${body.slice(0, 160)}`)
      error.status = res.status
      throw error
    }
    if (res.status === 204) return null
    return res.json().catch(() => null)
  }

  async getDomains(provider: 'mailtm' | 'mailgw'): Promise<string[]> {
    const cached = this.domainCache.get(provider)
    if (cached && Date.now() - cached.at < 10 * 60_000 && cached.domains.length) return cached.domains
    const base = MAILTM_BASES[provider]
    try {
      const data = await this.mailtmRequest(base, '/domains?page=1')
      const list = (data?.['hydra:member'] || data?.['hydra:Member'] || data || []) as any[]
      const domains = list
        .filter((item) => item?.isActive !== false && item?.isPrivate !== true && item?.domain)
        .map((item) => String(item.domain).toLowerCase())
      if (domains.length) {
        this.domainCache.set(provider, { at: Date.now(), domains })
        return domains
      }
    } catch (err) {
      logger.warn('TempMail', `Falha ao listar domínios ${provider}: ${err}`)
    }
    if (cached?.domains?.length) return cached.domains
    return []
  }

  async getProviders(): Promise<TempProvider[]> {
    const [mailtmDomains, mailgwDomains] = await Promise.all([
      this.getDomains('mailtm'),
      this.getDomains('mailgw'),
    ])
    return [
      {
        id: 'gmail-alias',
        name: 'Gmail com alias (+)',
        description: 'Gera seunome+algo@gmail.com. O Discord aceita esse formato e o código cai na sua caixa Gmail real. Informe seu Gmail no campo de nome (sem @gmail.com).',
        domains: ['gmail.com'],
        recommended: true,
      },
      {
        id: 'mailtm',
        name: 'Mail.tm',
        description: 'API estável, caixa real e domínios variados. Alguns domínios podem ser recusados pelo Discord; se falhar, tente outro domínio.',
        domains: mailtmDomains,
      },
      {
        id: 'mailgw',
        name: 'Mail.gw',
        description: 'Mesma API do Mail.tm. Use como alternativa se um domínio for recusado pelo Discord.',
        domains: mailgwDomains,
      },
      {
        id: 'guerrillamail',
        name: 'Guerrilla Mail',
        description: 'Fallback sem login. Alguns serviços recusam o domínio guerrillamailblock.com.',
        domains: ['guerrillamailblock.com', 'sharklasers.com', 'guerrillamail.info'],
      },
      {
        id: 'temp-mail.asia',
        name: 'Temp Mail Asia / 1SecMail',
        description: 'Provedor solicitado. O site não expõe API pública estável; o painel usa Mail.tm/Mail.gw como alternativa funcional.',
        domains: ['1secmail.com', '1secmail.net', '1secmail.org', 'wwjmp.com', 'esiix.com'],
      },
    ]
  }

  listInboxes(): TempInbox[] {
    this.load()
    return this.inboxes.map((item) => ({ ...item }))
  }

  private async guerrilla(params: Record<string, string>) {
    const url = `${GUERRILLA_API}?${new URLSearchParams(params).toString()}`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`Guerrilla Mail HTTP ${res.status}`)
    const text = await res.text()
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`Resposta inválida do provedor: ${text.slice(0, 80)}`)
    }
  }

  private async createGuerrillaInbox(label?: string): Promise<TempInbox> {
    const data = await this.guerrilla({ f: 'get_email_address', lang: 'en' })
    if (!data?.email_addr || !data?.sid_token) throw new Error('Provedor não retornou e-mail/sessão')

    let email = data.email_addr as string
    let sidToken = data.sid_token as string
    const clean = (label || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18)
    if (clean.length >= 3) {
      try {
        const renamed = await this.guerrilla({
          f: 'set_email_user',
          email_user: `${clean}${Math.floor(Math.random() * 9000 + 1000)}`,
          sid_token: sidToken,
          lang: 'en',
        })
        if (renamed?.email_addr) {
          email = renamed.email_addr
          sidToken = renamed.sid_token || sidToken
        }
      } catch {}
    }

    return {
      id: `mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      email,
      sidToken,
      provider: 'guerrillamail',
      createdAt: new Date().toISOString(),
      label,
    }
  }

  private async createMailtmInbox(provider: 'mailtm' | 'mailgw', label?: string, domain?: string): Promise<TempInbox> {
    const base = MAILTM_BASES[provider]
    const domains = await this.getDomains(provider)
    if (!domains.length) throw new Error('Nenhum domínio disponível no provedor. Tente Mail.gw ou Guerrilla Mail.')

    const clean = (label || 'howishell').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'howishell'
    let lastError: any = null

    for (let attempt = 0; attempt < 4; attempt++) {
      const chosen = (domain && domains.includes(domain.toLowerCase()) ? domain : domains[attempt % domains.length]).toLowerCase()
      const address = `${clean}${Math.floor(Math.random() * 900000 + 100000)}@${chosen}`
      const password = randomToken(18)
      try {
        const account = await this.mailtmRequest(base, '/accounts', {
          method: 'POST',
          body: JSON.stringify({ address, password }),
        })
        if (!account?.id) throw new Error('Conta não criada pelo provedor')
        const auth = await this.mailtmRequest(base, '/token', {
          method: 'POST',
          body: JSON.stringify({ address, password }),
        })
        if (!auth?.token) throw new Error('Token de acesso não retornado')
        return {
          id: `mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          email: address,
          sidToken: '',
          provider,
          createdAt: new Date().toISOString(),
          label,
          password,
          accountId: account.id,
          token: auth.token,
          domain: chosen,
        }
      } catch (err: any) {
        lastError = err
        // 422 normalmente significa endereço já em uso: tenta outro aleatório/domínio.
        if (err?.status && err.status !== 422 && err.status !== 429) break
      }
    }
    throw new Error(`Falha ao criar e-mail em ${provider}: ${lastError?.message || lastError}`)
  }

  private createGmailAlias(label?: string): TempInbox {
    const raw = (label || '').trim().toLowerCase()
    const local = raw.replace(/@gmail\.com$/i, '').replace(/[^a-z0-9.]/g, '').slice(0, 40)
    if (!local) {
      throw Object.assign(new Error('Para o alias do Gmail, informe seu Gmail no campo de nome (ex: seunome, sem @gmail.com).'), { statusCode: 400 })
    }
    const tag = Math.random().toString(36).slice(2, 8)
    return {
      id: `mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      email: `${local}+${tag}@gmail.com`,
      sidToken: '',
      provider: 'gmail-alias',
      createdAt: new Date().toISOString(),
      label,
      note: 'O código chega na sua caixa Gmail normal (aba Todos os e-mails). O Discord aceita este formato.',
    }
  }

  async createInbox(label?: string, provider = 'mailtm', domain?: string): Promise<TempInbox> {
    this.load()
    let inbox: TempInbox
    if (provider === 'gmail-alias') {
      inbox = this.createGmailAlias(label)
    } else if (provider === 'mailtm' || provider === 'mailgw') {
      inbox = await this.createMailtmInbox(provider, label, domain)
    } else if (provider === 'guerrillamail') {
      inbox = await this.createGuerrillaInbox(label)
    } else {
      // Provedor solicitado mas sem API estável: usa Mail.tm como fallback funcional.
      inbox = await this.createMailtmInbox('mailtm', label, domain)
    }
    this.inboxes.unshift(inbox)
    this.save()
    logger.info('TempMail', `Caixa criada (${inbox.provider}): ${inbox.email}`)
    return { ...inbox }
  }

  private findInbox(id: string): TempInbox {
    this.load()
    const inbox = this.inboxes.find((item) => item.id === id)
    if (!inbox) throw Object.assign(new Error('Caixa de e-mail não encontrada'), { statusCode: 404 })
    return inbox
  }

  private async ensureMailToken(inbox: TempInbox): Promise<string> {
    if (inbox.token) return inbox.token
    if (!inbox.password) throw new Error('Sessão do provedor expirada. Crie outra caixa.')
    const base = MAILTM_BASES[inbox.provider]
    const auth = await this.mailtmRequest(base, '/token', {
      method: 'POST',
      body: JSON.stringify({ address: inbox.email, password: inbox.password }),
    })
    if (!auth?.token) throw new Error('Não foi possível renovar a sessão do e-mail')
    inbox.token = auth.token
    this.save()
    return auth.token
  }

  private async withMailToken<T>(inbox: TempInbox, run: (token: string) => Promise<T>): Promise<T> {
    try {
      return await run(await this.ensureMailToken(inbox))
    } catch (err: any) {
      if (err?.status === 401) {
        inbox.token = undefined
        return run(await this.ensureMailToken(inbox))
      }
      throw err
    }
  }

  async listMessages(id: string): Promise<{ inbox: TempInbox; messages: TempMessage[] }> {
    const inbox = this.findInbox(id)

    if (inbox.provider === 'gmail-alias') {
      return { inbox: { ...inbox }, messages: [] }
    }

    if (isMailtm(inbox)) {
      const base = MAILTM_BASES[inbox.provider]
      const data = await this.withMailToken(inbox, (token) =>
        this.mailtmRequest(base, '/messages?page=1', {}, token),
      )
      const list = (data?.['hydra:member'] || data?.['hydra:Member'] || []) as any[]
      const messages: TempMessage[] = list.map((item: any) => ({
        id: String(item.id),
        from: String(item.from?.address || item.from?.name || ''),
        subject: String(item.subject || '(sem assunto)'),
        excerpt: String(item.intro || '').slice(0, 240),
        timestamp: new Date(item.createdAt || Date.now()).getTime(),
        read: !!item.seen,
      }))
      return { inbox: { ...inbox }, messages }
    }

    const data = await this.guerrilla({ f: 'get_email_list', offset: '0', sid_token: inbox.sidToken, lang: 'en' })
    const list = Array.isArray(data?.list) ? data.list : []
    const messages: TempMessage[] = list.map((item: any) => ({
      id: String(item.mail_id),
      from: String(item.mail_from || ''),
      subject: String(item.mail_subject || '(sem assunto)'),
      excerpt: String(item.mail_excerpt || '').slice(0, 240),
      timestamp: Number(item.mail_timestamp || 0) * 1000 || Date.now(),
      read: !!Number(item.mail_read),
    }))
    return { inbox: { ...inbox }, messages }
  }

  async readMessage(id: string, messageId: string): Promise<TempMessage> {
    const inbox = this.findInbox(id)

    if (inbox.provider === 'gmail-alias') {
      throw Object.assign(new Error('Este alias entrega na sua caixa Gmail. Abra o Gmail para ler o código.'), { statusCode: 400 })
    }

    if (isMailtm(inbox)) {
      const base = MAILTM_BASES[inbox.provider]
      const data = await this.withMailToken(inbox, (token) =>
        this.mailtmRequest(base, `/messages/${messageId}`, {}, token),
      )
      if (!data) throw new Error('Mensagem não encontrada')
      const html = Array.isArray(data.html) ? data.html.join('\n') : ''
      const body = html || String(data.text || '')
      const bodyText = String(data.text || stripHtml(html))
      await this.withMailToken(inbox, (token) =>
        this.mailtmRequest(base, `/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ seen: true }) }, token),
      ).catch(() => {})
      return {
        id: String(messageId),
        from: String(data.from?.address || data.from?.name || ''),
        subject: String(data.subject || '(sem assunto)'),
        excerpt: bodyText.slice(0, 240),
        timestamp: new Date(data.createdAt || Date.now()).getTime(),
        read: true,
        body,
        bodyText,
        codes: extractCodes(`${data.subject || ''}\n${bodyText}`),
        links: extractLinks(`${body}\n${bodyText}`),
      }
    }

    const data = await this.guerrilla({ f: 'fetch_email', email_id: messageId, sid_token: inbox.sidToken, lang: 'en' })
    if (!data || data.mail_id === undefined) throw new Error('Mensagem não encontrada')
    const body = String(data.mail_body || '')
    const bodyText = stripHtml(body)
    return {
      id: String(data.mail_id),
      from: String(data.mail_from || ''),
      subject: String(data.mail_subject || '(sem assunto)'),
      excerpt: bodyText.slice(0, 240),
      timestamp: Number(data.mail_timestamp || 0) * 1000 || Date.now(),
      read: true,
      body,
      bodyText,
      codes: extractCodes(`${data.mail_subject || ''}\n${bodyText}`),
      links: extractLinks(`${body}\n${bodyText}`),
    }
  }

  async deleteInbox(id: string): Promise<void> {
    const inbox = this.findInbox(id)
    try {
      if (inbox.provider === 'gmail-alias') {
        // Nada para apagar no provedor.
      } else if (isMailtm(inbox) && inbox.accountId) {
        const base = MAILTM_BASES[inbox.provider]
        await this.withMailToken(inbox, (token) =>
          this.mailtmRequest(base, `/accounts/${inbox.accountId}`, { method: 'DELETE' }, token),
        )
      } else {
        await this.guerrilla({ f: 'forget_me', sid_token: inbox.sidToken, lang: 'en' })
      }
    } catch {}
    this.inboxes = this.inboxes.filter((item) => item.id !== id)
    this.save()
    logger.info('TempMail', `Caixa removida: ${inbox.email}`)
  }

  async deleteAll(): Promise<void> {
    const copy = [...this.inboxes]
    this.inboxes = []
    this.save()
    for (const inbox of copy) {
      try {
        if (inbox.provider === 'gmail-alias') continue
        if (isMailtm(inbox) && inbox.accountId) {
          const base = MAILTM_BASES[inbox.provider]
          await this.withMailToken(inbox, (token) =>
            this.mailtmRequest(base, `/accounts/${inbox.accountId}`, { method: 'DELETE' }, token),
          )
        } else {
          await this.guerrilla({ f: 'forget_me', sid_token: inbox.sidToken, lang: 'en' })
        }
      } catch {}
    }
  }
}

export const tempMail = new TempMailService()
