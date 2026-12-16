import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware'
import { asyncHandler, requireConnected } from '../_shared'
import { clonarServidor, previewClonarServidor } from './clonar-servidor.service'

const router = Router()

const clonarServidorSchema = z.object({
  tokenId: z.string(),
  sourceGuildId: z.string().regex(/^\d{15,21}$/),
  targetGuildId: z.string().regex(/^\d{15,21}$/),
  cleanTarget: z.boolean().optional(),
  cloneRoles: z.boolean().optional(),
  cloneChannels: z.boolean().optional(),
  cloneEmojis: z.boolean().optional(),
  cloneStickers: z.boolean().optional(),
  cloneSettings: z.boolean().optional(),
  cloneIcon: z.boolean().optional(),
  cloneBanner: z.boolean().optional(),
})

router.get('/clonar-servidor/preview', asyncHandler(async (req, res) => {
  const sourceGuildId = String(req.query.sourceGuildId || '')
  const targetGuildId = String(req.query.targetGuildId || '')
  if (!/^\d{15,21}$/.test(sourceGuildId) || !/^\d{15,21}$/.test(targetGuildId)) {
    res.status(400).json({ success: false, error: 'Informe IDs de servidor válidos' })
    return
  }
  const data = await previewClonarServidor(sourceGuildId, targetGuildId)
  res.json({ success: true, data })
}))

router.post('/clonar-servidor', validate(clonarServidorSchema), asyncHandler(async (req, res) => {
  await requireConnected(req.body.tokenId)
  const result = await clonarServidor(req.body)
  res.status(201).json({ success: true, data: result, timestamp: new Date().toISOString() })
}))

export default router
