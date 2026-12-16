import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import https from 'https'
import http from 'http'
import { storage } from '../services/storage.service'

const router = Router()

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

/**
 * Entrega o plano de fundo atual.
 * - local: lê o arquivo escolhido pelo usuário
 * - url: faz proxy da imagem (evita bloqueio de Referer/CORS)
 */
router.get('/background', (req, res) => {
  const cfg = storage.getSettings().background
  if (!cfg || cfg.mode === 'none') {
    res.status(404).json({ success: false, error: 'Sem plano de fundo configurado' })
    return
  }

  if (cfg.mode === 'local') {
    if (!cfg.path || !fs.existsSync(cfg.path)) {
      res.status(404).json({ success: false, error: 'Arquivo de plano de fundo não encontrado' })
      return
    }
    res.sendFile(path.resolve(cfg.path))
    return
  }

  if (cfg.mode === 'url') {
    if (!/^https?:\/\//i.test(cfg.url || '')) {
      res.status(400).json({ success: false, error: 'URL inválida' })
      return
    }
    const client = cfg.url.startsWith('https') ? https : http
    const request = client.get(cfg.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://discord.com/',
        Accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8',
      },
    }, (upstream) => {
      if (upstream.statusCode && upstream.statusCode >= 400) {
        res.status(upstream.statusCode).end()
        return
      }
      const ext = path.extname(new URL(cfg.url).pathname).toLowerCase()
      if (MIME[ext]) res.setHeader('Content-Type', MIME[ext])
      else if (upstream.headers['content-type']) res.setHeader('Content-Type', String(upstream.headers['content-type']))
      res.setHeader('Cache-Control', 'public, max-age=3600')
      upstream.pipe(res)
    })
    request.on('error', () => {
      if (!res.headersSent) res.status(502).json({ success: false, error: 'Falha ao carregar imagem' })
    })
    request.setTimeout(15_000, () => request.destroy())
    return
  }

  res.status(400).json({ success: false, error: 'Modo inválido' })
})

export default router
