import { Router } from 'express'
import { safety } from '../services/safety.service'
import { storage } from '../services/storage.service'

const router = Router()

router.get('/status', (_req, res) => {
  res.json({ success: true, data: safety.getStatus(), timestamp: new Date().toISOString() })
})

router.post('/panic', (_req, res) => {
  const paused = safety.panic()
  res.json({ success: true, data: { paused }, message: `${paused} tarefa(s) pausada(s)`, timestamp: new Date().toISOString() })
})

router.post('/cooldown/reset', (_req, res) => {
  const settings = storage.getSettings()
  res.json({ success: true, data: settings.safety, timestamp: new Date().toISOString() })
})

export default router
