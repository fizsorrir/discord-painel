import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware'
import { asyncHandler } from '../_shared'
import { storage } from '../../services/storage.service'
import { accountPool } from '../../services/account-pool.service'
import { scopedAccounts } from '../../services/scoped-accounts.service'

const router = Router()

const tokenIdsSchema = z.array(z.string()).optional()

const connectSchema = z.object({
  tokenIds: tokenIdsSchema,
  concurrency: z.number().int().min(1).max(10).optional(),
})

const joinSchema = z.object({
  tokenIds: tokenIdsSchema,
  channelId: z.string().min(5),
  selfMute: z.boolean().optional(),
  selfDeaf: z.boolean().optional(),
  concurrency: z.number().int().min(1).max(10).optional(),
})

const playSchema = z.object({
  tokenIds: tokenIdsSchema,
  source: z.object({
    kind: z.enum(['noise', 'file', 'recording', 'url']),
    path: z.string().max(4096).optional(),
    url: z.string().max(4096).optional(),
    volume: z.number().min(0.1).max(3).optional(),
    loop: z.boolean().optional(),
    duration: z.number().int().min(1).max(300).optional(),
  }),
})

const recordingSchema = z.object({
  name: z.string().max(60).optional(),
  data: z.string().min(10).max(60_000_000),
})

const scopedAccountSchema = z.object({
  token: z.string().min(20).max(200),
  label: z.string().max(60).optional(),
})

function resolveTokenIds(ids?: string[]): string[] {
  if (ids?.length) return Array.from(new Set(ids))
  return [
    ...storage.getTokens().map((token) => token.id),
    ...scopedAccounts.ids('voice'),
  ]
}

/**
 * Contas adicionadas por token e vinculadas somente à função de voz.
 * Não entram na lista global de tokens do painel.
 */
router.get('/voice/accounts', asyncHandler(async (_req, res) => {
  res.json({ success: true, data: scopedAccounts.list('voice') })
}))

router.post('/voice/accounts', validate(scopedAccountSchema), asyncHandler(async (req, res) => {
  const added = await scopedAccounts.add('voice', req.body.token, req.body.label)
  res.status(201).json({ success: true, data: scopedAccounts.list('voice'), added })
}))

router.delete('/voice/accounts/:id', asyncHandler(async (req, res) => {
  const id = req.params.id
  try { await accountPool.disconnect(id) } catch {}
  const removed = scopedAccounts.remove('voice', id)
  if (!removed) {
    res.status(404).json({ success: false, error: 'Conta não encontrada nesta função' })
    return
  }
  res.json({ success: true, data: scopedAccounts.list('voice') })
}))

router.get('/voice/status', asyncHandler(async (_req, res) => {
  res.json({
    success: true,
    data: {
      pool: accountPool.status(),
      tokens: [
        ...storage.getTokens().map((t) => ({ id: t.id, label: t.label, username: t.user?.username, scoped: false })),
        ...scopedAccounts.list('voice').map((a) => ({ id: a.id, label: a.label, username: a.username, avatarUrl: a.avatarUrl, scoped: true })),
      ],
    },
  })
}))

router.post('/voice/connect', validate(connectSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const results = await accountPool.connectMany(ids, req.body?.concurrency || 3)
  res.json({ success: true, data: { results, pool: accountPool.status() } })
}))

router.post('/voice/disconnect', validate(connectSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const count = await accountPool.disconnectMany(ids)
  res.json({ success: true, data: { count, pool: accountPool.status() } })
}))

router.post('/voice/join', validate(joinSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const results = await accountPool.joinVoiceMany(ids, req.body.channelId, {
    selfMute: req.body?.selfMute,
    selfDeaf: req.body?.selfDeaf,
    concurrency: req.body?.concurrency || 3,
  })
  res.json({ success: true, data: { results, pool: accountPool.status() } })
}))

router.post('/voice/leave', validate(connectSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const count = await accountPool.leaveVoiceMany(ids)
  res.json({ success: true, data: { count, pool: accountPool.status() } })
}))

router.post('/voice/play', validate(playSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const results = await accountPool.playMany(ids, req.body.source)
  res.json({ success: true, data: { results, pool: accountPool.status() } })
}))

router.post('/voice/stop', validate(connectSchema), asyncHandler(async (req, res) => {
  const ids = resolveTokenIds(req.body?.tokenIds)
  const count = accountPool.stopAllAudio(ids)
  res.json({ success: true, data: { count, pool: accountPool.status() } })
}))

router.post('/voice/recording', validate(recordingSchema), asyncHandler(async (req, res) => {
  const saved = accountPool.saveRecording(req.body?.name || 'gravacao', req.body.data)
  res.status(201).json({ success: true, data: saved })
}))

router.get('/voice/recordings', asyncHandler(async (_req, res) => {
  res.json({ success: true, data: accountPool.listRecordings() })
}))

export default router
