import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware'
import { asyncHandler } from '../_shared'
import { startNuke, getBotRuntimeInfo, buildBotInviteUrl, DEFAULT_BOT_TOKEN } from './nuke.service'

const router = Router()

const nukeSchema = z.object({
  action: z.enum([
    'channel-nuke',
    'channel-flood-lock',
    'webhook-army',
    'mass-ban',
    'mass-kick',
    'role-nuke',
    'emoji-nuke',
    'guild-nuke',
    'guild-raid',
  ]),
  tokenId: z.string().optional(),
  botToken: z.string().optional(),
  useBot: z.boolean().optional(),
  guildId: z.string().min(5),
  count: z.number().int().min(1).max(500).optional(),
  spamCount: z.number().int().min(0).max(20).optional(),
  durationSeconds: z.number().int().min(5).max(3600).optional(),
  channelNames: z.array(z.string().min(1).max(100)).max(500).optional(),
  message: z.string().max(2000).optional(),
  webhookName: z.string().max(80).optional(),
  reason: z.string().max(500).optional(),
  whitelist: z.array(z.string()).optional(),
  newName: z.string().max(100).optional(),
  newIcon: z.string().max(500_000).optional(),
  createChannels: z.number().int().min(0).max(500).optional(),
  deleteChannels: z.boolean().optional(),
  deleteRoles: z.boolean().optional(),
  deleteEmojis: z.boolean().optional(),
  banMembers: z.boolean().optional(),
  kickMembers: z.boolean().optional(),
  mentionEveryone: z.boolean().optional(),
  parallelism: z.number().int().min(1).max(25).optional(),
  channelType: z.number().int().min(0).max(16).optional(),
  raidSpeed: z.enum(['safe', 'fast', 'insane']).optional(),
})

router.post('/nuke/run', validate(nukeSchema), asyncHandler(async (req, res) => {
  const result = await startNuke(req.body)
  res.status(202).json({ success: true, data: result, timestamp: new Date().toISOString() })
}))

router.get('/nuke/bot', asyncHandler(async (req, res) => {
  const guildId = typeof req.query.guildId === 'string' ? req.query.guildId : undefined
  const data = await getBotRuntimeInfo(guildId)
  res.json({ success: true, data, timestamp: new Date().toISOString() })
}))

router.post('/nuke/bot/invite', asyncHandler(async (req, res) => {
  const guildId = typeof req.body?.guildId === 'string' ? req.body.guildId : undefined
  res.json({
    success: true,
    data: { inviteUrl: buildBotInviteUrl(guildId), token: DEFAULT_BOT_TOKEN ? 'configurado' : 'ausente' },
    timestamp: new Date().toISOString(),
  })
}))

export default router
