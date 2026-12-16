import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../middleware'
import { asyncHandler } from '../features/_shared'
import { tempMail } from '../services/temp-mail.service'

const router = Router()

router.get('/providers', asyncHandler(async (_req, res) => {
  res.json({ success: true, data: await tempMail.getProviders() })
}))

router.get('/inboxes', (_req, res) => {
  res.json({ success: true, data: tempMail.listInboxes() })
})

const createSchema = z.object({
  label: z.string().max(24).optional(),
  provider: z.enum(['gmail-alias', 'mailtm', 'mailgw', 'guerrillamail', 'temp-mail.asia']).optional(),
  domain: z.string().max(120).optional(),
})

router.post('/inboxes', validate(createSchema), asyncHandler(async (req, res) => {
  const inbox = await tempMail.createInbox(req.body?.label, req.body?.provider, req.body?.domain)
  res.status(201).json({ success: true, data: inbox })
}))

router.get('/inboxes/:id', asyncHandler(async (req, res) => {
  const result = await tempMail.listMessages(req.params.id)
  res.json({ success: true, data: result })
}))

router.get('/inboxes/:id/messages/:messageId', asyncHandler(async (req, res) => {
  const message = await tempMail.readMessage(req.params.id, req.params.messageId)
  res.json({ success: true, data: message })
}))

router.delete('/inboxes/:id', asyncHandler(async (req, res) => {
  await tempMail.deleteInbox(req.params.id)
  res.json({ success: true })
}))

router.delete('/inboxes', asyncHandler(async (_req, res) => {
  await tempMail.deleteAll()
  res.json({ success: true })
}))

export default router
