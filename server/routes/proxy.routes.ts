import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../middleware'
import { proxyService } from '../services/proxy.service'
import { storage } from '../services/storage.service'

const router = Router()

router.get('/', async (_req, res) => {
  res.json({
    success: true,
    data: proxyService.getProxies(),
    entries: proxyService.getEntries(),
    status: proxyService.getStatus(),
  })
})

const configSchema = z.object({
  enabled: z.boolean().optional(),
  autoLoad: z.boolean().optional(),
  autoTest: z.boolean().optional(),
})

router.patch('/config', validate(configSchema), async (req, res) => {
  const updated = storage.saveSettings({ proxy: req.body })
  res.json({ success: true, data: updated.proxy, status: proxyService.getStatus() })
})

router.post('/bootstrap', async (_req, res) => {
  await proxyService.bootstrap()
  res.json({ success: true, status: proxyService.getStatus() })
})

router.post('/fetch', async (_req, res) => {
  const proxies = await proxyService.fetchFreeProxies()
  res.json({ success: true, data: proxies })
})

const setSchema = z.object({
  proxies: z.array(z.string()).max(5000),
})

router.put('/', validate(setSchema), async (req, res) => {
  const proxies = proxyService.setProxies(req.body.proxies)
  res.json({ success: true, data: proxies })
})

const addSchema = z.object({
  proxies: z.array(z.string()).max(5000),
})

router.post('/add', validate(addSchema), async (req, res) => {
  const proxies = proxyService.addProxies(req.body.proxies)
  res.json({ success: true, data: proxies })
})

router.delete('/:encodedUrl', async (req, res) => {
  const url = decodeURIComponent(req.params.encodedUrl)
  const proxies = proxyService.removeProxy(url)
  res.json({ success: true, data: proxies })
})

const testSchema = z.object({
  limit: z.number().int().min(1).max(500).optional(),
})

router.post('/test', validate(testSchema), async (req, res) => {
  const results = await proxyService.testAll(req.body.limit ?? 60)
  res.json({ success: true, data: results })
})

export default router
