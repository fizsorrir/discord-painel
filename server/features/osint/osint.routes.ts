import { Router } from 'express'
import { z } from 'zod'
import path from 'path'
import { asyncHandler, requireConnected } from '../_shared'
import * as osint from './osint.service'
import * as deep from './osint-deep.service'
import { discord } from '../../services/discord.service'
import { validate } from '../../middleware'

const router = Router()

function resolveTokenId(req: any): string | undefined {
  return (req.query.tokenId as string) || discord.getSelectedTokenId() || undefined
}

router.get('/user/:id', asyncHandler(async (req, res) => {
  const data = await osint.lookupUser(req.params.id, resolveTokenId(req))
  res.json({ success: true, data })
}))

router.get('/invite/:code', asyncHandler(async (req, res) => {
  const data = await osint.lookupInvite(req.params.code)
  res.json({ success: true, data: data as any })
}))

router.get('/ip/self', asyncHandler(async (_req, res) => {
  const data = await osint.lookupSelfIP()
  res.json({ success: true, data: data as any })
}))

router.get('/ip/:ip', asyncHandler(async (req, res) => {
  const data = await osint.lookupIP(req.params.ip)
  res.json({ success: true, data: data as any })
}))

router.get('/social/:userId', asyncHandler(async (req, res) => {
  const data = await osint.getSocialOsint(req.params.userId, resolveTokenId(req))
  res.json({ success: true, data: data as any })
}))

router.get('/deep/:userId', asyncHandler(async (req, res) => {
  const data = await deep.deepLookup(req.params.userId, resolveTokenId(req))
  res.json({ success: true, data })
}))

router.get('/avatars/:userId', asyncHandler(async (req, res) => {
  const data = await deep.lookupAvatars(req.params.userId, resolveTokenId(req))
  res.json({ success: true, data })
}))

router.get('/messages/:userId', asyncHandler(async (req, res) => {
  const data = await deep.searchUserMessages(
    req.params.userId,
    {
      guildId: typeof req.query.guildId === 'string' ? req.query.guildId : undefined,
      channelId: typeof req.query.channelId === 'string' ? req.query.channelId : undefined,
      has: typeof req.query.has === 'string' ? req.query.has : undefined,
      content: typeof req.query.content === 'string' ? req.query.content : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    },
    resolveTokenId(req),
  )
  res.json({ success: true, data })
}))

router.get('/history/:userId', asyncHandler(async (req, res) => {
  res.json({ success: true, data: deep.getHistory(req.params.userId) })
}))

router.get('/watchlist', asyncHandler(async (_req, res) => {
  res.json({ success: true, data: deep.getWatchlist() })
}))

router.post('/watchlist', validate(z.object({ userId: z.string().regex(/^\d{15,21}$/) })), asyncHandler(async (req, res) => {
  res.json({ success: true, data: deep.addToWatchlist(req.body.userId) })
}))

router.delete('/watchlist/:userId', asyncHandler(async (req, res) => {
  res.json({ success: true, data: deep.removeFromWatchlist(req.params.userId) })
}))

router.get('/assets/:userId', asyncHandler(async (req, res) => {
  res.json({ success: true, data: deep.listUserAssets(req.params.userId) })
}))

router.get('/assets/:userId/:filename', asyncHandler(async (req, res) => {
  const file = deep.resolveUserAsset(req.params.userId, req.params.filename)
  if (!file) {
    res.status(404).json({ success: false, error: 'Arquivo não encontrado' })
    return
  }
  res.sendFile(path.resolve(file))
}))

const scraperSchema = z.object({
  guildId: z.string().optional(),
  channelId: z.string().optional(),
  extensions: z.array(z.string()).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  maxSizeMB: z.number().min(1).max(100).optional(),
  maxChannels: z.number().int().min(1).max(20).optional(),
})

router.post('/scraper/scan', validate(scraperSchema), asyncHandler(async (req, res) => {
  const tokenId = discord.getSelectedTokenId() || ''
  await requireConnected(tokenId)
  const data = await deep.scanFiles(req.body)
  res.json({ success: true, data })
}))


export default router
