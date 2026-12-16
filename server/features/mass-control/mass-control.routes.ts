
import { Router } from 'express'
import { asyncHandler } from '../_shared'
import * as massControl from './mass-control.service'

const router = Router()

router.get('/status', asyncHandler(async (req, res) => {
  const data = await massControl.getAccountsStatus()
  res.json({ success: true, data })
}))

router.post('/sync', asyncHandler(async (req, res) => {
  const { type, value, tokenIds } = req.body as { type: 'status' | 'activity' | 'presence'; value: any; tokenIds?: string[] }
  const data = await massControl.syncAllAccounts(type, value, tokenIds)
  res.json({ success: true, data })
}))

router.post('/join-server', asyncHandler(async (req, res) => {
  const { inviteCode, tokenIds } = req.body as { inviteCode: string; tokenIds?: string[] }
  const data = await massControl.massJoinServer(inviteCode, tokenIds)
  res.json({ success: true, data })
}))

router.post('/send-message', asyncHandler(async (req, res) => {
  const { channelId, message, tokenIds } = req.body as { channelId: string; message: string; tokenIds?: string[] }
  const data = await massControl.massSendMessage(channelId, message, tokenIds)
  res.json({ success: true, data })
}))

router.post('/join-call', asyncHandler(async (req, res) => {
  const { channelId, tokenIds, selfMute, selfDeaf } = req.body as { channelId: string; tokenIds?: string[]; selfMute?: boolean; selfDeaf?: boolean }
  const data = await massControl.massJoinCall(channelId, tokenIds, { selfMute, selfDeaf })
  res.json({ success: true, data })
}))

export default router
