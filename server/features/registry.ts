import { Router } from 'express'
import { limparDmRoutes } from './limpar-dm'
import { backupToolRoutes } from './backup'
import { limparPackageRoutes } from './limpar-package'
import { limparDmsAbertasRoutes } from './limpar-dms-abertas'
import { limparDmAmigosRoutes } from './limpar-dm-amigos'
import { removerAmigosRoutes } from './remover-amigos'
import { removerServidoresRoutes } from './remover-servidores'
import { clonarServidorRoutes } from './clonar-servidor'
import { scraperIconsRoutes } from './scraper-icons'
import { fecharDmsRoutes } from './fechar-dms'
import { callUtilsRoutes } from './call-utils'
import { prefixCommandsRoutes } from './prefix-commands'
import { monitoringRoutes } from './monitoring'
import osintRoutes from './osint/osint.routes'
import massControlRoutes from './mass-control/mass-control.routes'
import nukeRoutes from './nuke/nuke.routes'
import { voiceRoutes } from './voice'

const featureRouter = Router()

featureRouter.use('/', limparDmRoutes)
featureRouter.use('/', backupToolRoutes)
featureRouter.use('/', limparPackageRoutes)
featureRouter.use('/', limparDmsAbertasRoutes)
featureRouter.use('/', limparDmAmigosRoutes)
featureRouter.use('/', removerAmigosRoutes)
featureRouter.use('/', removerServidoresRoutes)
featureRouter.use('/', clonarServidorRoutes)
featureRouter.use('/', scraperIconsRoutes)
featureRouter.use('/', fecharDmsRoutes)
featureRouter.use('/', callUtilsRoutes)
featureRouter.use('/', prefixCommandsRoutes)
featureRouter.use('/', monitoringRoutes)
featureRouter.use('/osint', osintRoutes)
featureRouter.use('/mass-control', massControlRoutes)
featureRouter.use('/', nukeRoutes)
featureRouter.use('/', voiceRoutes)

export default featureRouter
