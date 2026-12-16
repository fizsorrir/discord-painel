import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware'
import { asyncHandler, requireConnected } from '../_shared'
import { scraperIcons } from './scraper-icons.service'

const router = Router()

const scraperIconsSchema = z.object({
  tokenId: z.string(),
  sourceMode: z.enum(['channel', 'guild', 'user']).default('channel'),
  sourceChannelId: z.string().optional(),
  guildId: z.string().optional(),
  userId: z.string().optional(),
  maxImages: z.number().int().min(1).max(500).optional(),
  includeAvatars: z.boolean().optional(),
  includeGuildMedia: z.boolean().optional(),
  fileType: z.enum(['png/jpg', 'gif', 'todos']),
  sendMethod: z.enum(['webhook', 'channel']).default('channel'),
  webhookUrl: z.string().optional(),
  targetChannelId: z.string().optional(),
  imagesPerMessage: z.number().min(1).max(10).default(5),
  delay: z.number().min(100).max(15000).default(150),
})

router.post('/scraper-icons', validate(scraperIconsSchema), asyncHandler(async (req, res) => {
  await requireConnected(req.body.tokenId)
  const result = await scraperIcons(req.body)
  res.status(201).json({ success: true, data: result, timestamp: new Date().toISOString() })
}))

export default router
