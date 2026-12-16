/**
 * Rotas de configurações do painel
 * @returns {Router} Leitura, atualização e reset das configurações
 */
import { Router } from 'express'
import { storage } from '../services/storage.service'
import { stats } from '../services/stats.service'
import { z } from 'zod'
import { validate } from '../middleware/validation.middleware'

const router = Router()

const updateSettingsSchema = z.object({
  rpc: z.object({
    applicationId: z.string(),
    detalhes: z.string(),
    estado: z.string(),
    nome: z.string(),
    imagemUrl: z.string(),
    botoes: z.array(z.object({ label: z.string(), url: z.string() })),
    desativado: z.boolean(),
  }).optional(),
  corPainel: z.string().optional(),
  tema: z.string().optional(),
  delay: z.number().min(50).max(15000).optional(),
  aguardarFetch: z.boolean().optional(),
  aparencia: z.object({
    bloomIntensidade: z.enum(['desligado', 'sutil', 'normal', 'intenso']),
    estiloCards: z.enum(['flat', 'glass', 'bordered']),
    tamanhoFonte: z.enum(['pequeno', 'normal', 'grande']),
    mostrarGrade: z.boolean(),
  }).optional(),
  general: z.object({
    language: z.string(),
    notifications: z.boolean(),
    minimizeToTray: z.boolean(),
    logLevel: z.enum(['debug', 'info', 'warn', 'error']),
  }).optional(),
  storage: z.object({
    backupsDir: z.string(),
    logsDir: z.string(),
  }).optional(),
  safety: z.object({
    enabled: z.boolean(),
    minDelay: z.number().min(0).max(60_000),
    maxDelay: z.number().min(0).max(60_000),
    cooldownEvery: z.number().int().min(0).max(10_000),
    cooldownMs: z.number().min(0).max(3_600_000),
    presenceRotation: z.boolean(),
    presenceMinMinutes: z.number().min(1).max(720),
    presenceMaxMinutes: z.number().min(1).max(1440),
    autoPauseOnRateLimit: z.boolean(),
    maxActionsPerHour: z.number().int().min(0).max(100_000),
    typingSimulation: z.boolean(),
  }).partial().optional(),
  background: z.object({
    mode: z.enum(['none', 'url', 'local']),
    url: z.string(),
    path: z.string(),
    opacity: z.number().min(0).max(1),
    blur: z.number().min(0).max(40),
    dim: z.number().min(0).max(1),
  }).partial().optional(),
  proxy: z.object({
    enabled: z.boolean(),
    autoLoad: z.boolean(),
    autoTest: z.boolean(),
  }).partial().optional(),
  bot: z.object({
    applicationId: z.string(),
    token: z.string(),
    inviteUrl: z.string(),
    useByDefault: z.boolean(),
    mentionEveryone: z.boolean(),
  }).partial().optional(),
}).partial()

/**
 * Retorna as configurações atuais do painel
 * @returns {Object} Configurações completas
 */
router.get('/', (_req, res) => {
  const settings = storage.getSettings()
  res.json({ success: true, data: settings, timestamp: new Date().toISOString() })
})

/**
 * Atualiza parcialmente as configurações
 * @returns {Object} Configurações atualizadas
 */
router.patch('/', validate(updateSettingsSchema), (req, res) => {
  const updated = storage.saveSettings(req.body)
  res.json({ success: true, data: updated, timestamp: new Date().toISOString() })
})

/**
 * Limpa todos os dados armazenados (reset total)
 * @returns {Object} Resultado da limpeza
 */
router.post('/clear-all', (_req, res) => {
  try {
    const result = storage.clearAllData()
    stats.load()
    res.json({ success: true, data: result, timestamp: new Date().toISOString() })
  } catch (err) {
    res.status(500).json({ success: false, error: `Erro ao limpar dados: ${err}` })
  }
})

export default router
