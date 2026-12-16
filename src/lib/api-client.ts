import type { ApiResponse } from '@/types/api'

const API_BASE = 'http://127.0.0.1:3777/api'

/**
 * Cliente HTTP para a API REST local (porta 3777).
 * Wrapper tipado sobre fetch com métodos para cada endpoint
 */
class ApiClient {
  private baseUrl: string

  constructor(baseUrl = API_BASE) {
    this.baseUrl = baseUrl
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${endpoint}`
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })

    const data = await response.json()
    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`)
    }
    return data as ApiResponse<T>
  }

  async get<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint)
  }

  async post<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async patch<T>(endpoint: string, body: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  }

  async delete<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'DELETE' })
  }

  getTokens() { return this.get('/tokens') }
  addToken(label: string, token: string) { return this.post('/tokens', { label, token }) }
  removeToken(id: string) { return this.delete(`/tokens/${id}`) }
  checkToken(id: string) { return this.post(`/tokens/${id}/check`) }
  getTokenGuilds(id: string) { return this.get(`/tokens/${id}/guilds`) }
  getGuildChannels(tokenId: string, guildId: string) { return this.get(`/tokens/${tokenId}/guilds/${guildId}/channels`) }
  getTokenDms(id: string) { return this.get(`/tokens/${id}/dms`) }
  getTokenFriends(id: string) { return this.get(`/tokens/${id}/friends`) }
  hasAccounts() { return this.get<{ hasAccounts: boolean; count: number }>('/tokens/has-accounts') }
  scanTokens() { return this.post('/tokens/scan') }
  addScannedTokens(tokens: Array<{ token: string; username?: string }>) {
    return this.post('/tokens/scan/add', { tokens })
  }
  connectToken(id: string) { return this.post(`/tokens/${id}/connect`) }
  switchToken(id: string) { return this.post(`/tokens/${id}/switch`) }
  disconnectToken(id: string) { return this.post(`/tokens/${id}/disconnect`) }
  getActiveToken() { return this.get<{ connected: boolean; tokenId?: string }>('/tokens/active') }
  getProfile() { return this.get('/tokens/profile') }
  refreshProfile(tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.post(`/tokens/profile/refresh${qs}`)
  }
  getAccountStatus() { return this.get<{ status: string; platform: string; connected: boolean; customStatus?: string | null }>('/tokens/account-status') }
  setAccountStatus(data: { status?: string; platform?: string; customStatus?: string | null; customEmoji?: string; activityName?: string; activityType?: string; activityUrl?: string; tokenId?: string }) { return this.patch('/tokens/account-status', data) }
  updateAccountProfile(data: {
    tokenId?: string
    username?: string
    globalName?: string
    avatarUrl?: string
    avatarDataUri?: string
    avatarPath?: string
    bannerUrl?: string
    bannerDataUri?: string
    bannerPath?: string
    bio?: string
    accentColor?: number | null
  }) { return this.patch('/tokens/account-profile', data) }

  getTasks() { return this.get('/tools/tasks') }
  getRunningTasks() { return this.get('/tools/tasks/running') }
  cancelTask(id: string) { return this.post(`/tools/tasks/${id}/cancel`) }
  clearCompletedTasks() { return this.delete('/tools/tasks/completed') }

  runTool(tool: string, config: unknown) { return this.post(`/tools/${tool}`, config) }

  getBackups() { return this.get('/backups') }
  getBackupData(id: string) { return this.get(`/backups/${id}/data`) }
  deleteBackup(id: string) { return this.delete(`/backups/${id}`) }

  getSettings() { return this.get('/settings') }
  updateSettings(settings: unknown) { return this.patch('/settings', settings) }
  clearAllData() { return this.post('/settings/clear-all') }

  getRpcStatus() { return this.get('/rpc/status') }
  toggleRpc() { return this.post('/rpc/toggle') }
  restartRpc() { return this.post('/rpc/restart') }
  updateRpcConfig(config: unknown) { return this.patch('/rpc/config', config) }
  updateRpcPresence(data: { page?: string; details?: string; state?: string }) {
    return this.post('/rpc/presence', data)
  }
  getRpcAppInfo(appId: string) { return this.get(`/rpc/app-info/${appId}`) }

  getAnalytics() { return this.get('/analytics') }
  getMonitoringAggregate() { return this.get('/tools/monitoring/aggregate') }

  getMonitoringStatus() { return this.get('/tools/monitoring/status') }

  addMonitoringToken(token: string) { return this.post('/tools/monitoring/tokens', { token }) }
  removeMonitoringToken(id: string) { return this.delete(`/tools/monitoring/tokens/${id}`) }
  connectMonitoringToken(id: string) { return this.post(`/tools/monitoring/tokens/${id}/connect`) }
  disconnectMonitoringToken(id: string) { return this.post(`/tools/monitoring/tokens/${id}/disconnect`) }
  connectAllMonitoringTokens() { return this.post('/tools/monitoring/tokens/connect-all') }

  addMonitoredUser(userId: string) { return this.post('/tools/monitoring/users', { userId }) }
  importMonitoredMessages(
    userId: string,
    options: { tokenId?: string; guildId?: string; has?: string; content?: string; limit?: number } = {},
  ) {
    return this.post(`/tools/monitoring/users/${userId}/import`, { userId, ...options })
  }
  removeMonitoredUser(id: string) { return this.delete(`/tools/monitoring/users/${id}`) }
  getMonitoredUsers() { return this.get('/tools/monitoring/users') }

  getActiveSessions() { return this.get('/tools/monitoring/sessions/active') }
  getUserSessions(userId: string, limit?: number) {
    return this.get(`/tools/monitoring/users/${userId}/sessions${limit ? `?limit=${limit}` : ''}`)
  }
  getSessionDetail(userId: string, sessionId: string) {
    return this.get(`/tools/monitoring/users/${userId}/sessions/${sessionId}`)
  }

  getUserMonitoringLogs(userId: string, date?: string) {
    return this.get(`/tools/monitoring/users/${userId}/logs${date ? `?date=${date}` : ''}`)
  }
  getUserLogDates(userId: string) {
    return this.get(`/tools/monitoring/users/${userId}/logs/dates`)
  }

  getUserMessages(userId: string, date?: string, limit?: number) {
    const params = new URLSearchParams()
    if (date) params.set('date', date)
    if (limit) params.set('limit', String(limit))
    const qs = params.toString()
    return this.get(`/tools/monitoring/users/${userId}/messages${qs ? `?${qs}` : ''}`)
  }
  getDeletedMessages(userId: string, limit?: number) {
    return this.get(`/tools/monitoring/users/${userId}/messages/deleted${limit ? `?limit=${limit}` : ''}`)
  }
  getMentions(userId: string, limit?: number) {
    return this.get(`/tools/monitoring/users/${userId}/messages/mentions${limit ? `?limit=${limit}` : ''}`)
  }
  getUserMessageDates(userId: string) {
    return this.get(`/tools/monitoring/users/${userId}/messages/dates`)
  }
  getUserMediaList(userId: string, type?: string, limit?: number) {
    const params = new URLSearchParams()
    if (type) params.set('type', type)
    if (limit) params.set('limit', String(limit))
    const qs = params.toString()
    return this.get(`/tools/monitoring/users/${userId}/media${qs ? `?${qs}` : ''}`)
  }
  getMediaFileUrl(userId: string, filename: string) {
    return `${this.baseUrl}/tools/monitoring/users/${userId}/media/file/${encodeURIComponent(filename)}`
  }
  getUserMonitoringStats(userId: string) {
    return this.get(`/tools/monitoring/users/${userId}/stats`)
  }
  getDailyCallStats(userId: string, days?: number) {
    return this.get(`/tools/monitoring/users/${userId}/calls/daily${days ? `?days=${days}` : ''}`)
  }
  getUserInteractions(userId: string) {
    return this.get(`/tools/monitoring/users/${userId}/interactions`)
  }

  getStatus() { return this.get('/status') }
  safetyStatus() { return this.get('/safety/status') }
  safetyPanic() { return this.post('/safety/panic') }
  backgroundUrl() { return `http://127.0.0.1:3777/api/theme/background?v=${Date.now()}` }
  getLogs(limit?: number) { return this.get(`/logs${limit ? `?limit=${limit}` : ''}`) }
  clearLogs() { return this.delete('/logs') }

  // OSINT Methods
  osintLookupUser(userId: string, tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.get(`/tools/osint/user/${encodeURIComponent(userId)}${qs}`)
  }
  osintLookupInvite(inviteCode: string, tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.get(`/tools/osint/invite/${encodeURIComponent(inviteCode)}${qs}`)
  }
  osintLookupIP(ip: string) {
    return this.get(`/tools/osint/ip/${encodeURIComponent(ip)}`)
  }

  osintLookupSelfIP() {
    return this.get('/tools/osint/ip/self')
  }
  osintGetSocial(userId: string, tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.get(`/tools/osint/social/${encodeURIComponent(userId)}${qs}`)
  }
  osintDeepLookup(userId: string, tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.get(`/tools/osint/deep/${encodeURIComponent(userId)}${qs}`)
  }
  osintAvatars(userId: string, tokenId?: string) {
    const qs = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : ''
    return this.get(`/tools/osint/avatars/${encodeURIComponent(userId)}${qs}`)
  }
  osintWatchlist() {
    return this.get('/tools/osint/watchlist')
  }
  osintTrack(userId: string) {
    return this.post('/tools/osint/watchlist', { userId })
  }
  osintUntrack(userId: string) {
    return this.delete(`/tools/osint/watchlist/${encodeURIComponent(userId)}`)
  }
  osintHistory(userId: string) {
    return this.get(`/tools/osint/history/${encodeURIComponent(userId)}`)
  }
  osintMessages(
    userId: string,
    options: { guildId?: string; channelId?: string; has?: string; content?: string; limit?: number; tokenId?: string } = {},
  ) {
    const params = new URLSearchParams()
    if (options.guildId) params.set('guildId', options.guildId)
    if (options.channelId) params.set('channelId', options.channelId)
    if (options.has) params.set('has', options.has)
    if (options.content) params.set('content', options.content)
    if (options.limit) params.set('limit', String(options.limit))
    if (options.tokenId) params.set('tokenId', options.tokenId)
    const qs = params.toString()
    return this.get(`/tools/osint/messages/${encodeURIComponent(userId)}${qs ? `?${qs}` : ''}`)
  }
  osintAssets(userId: string) {
    return this.get(`/tools/osint/assets/${encodeURIComponent(userId)}`)
  }
  osintScraperScan(config: {
    guildId?: string
    channelId?: string
    extensions?: string[]
    limit?: number
    maxSizeMB?: number
    maxChannels?: number
  }) {
    return this.post('/tools/osint/scraper/scan', config)
  }
  // Mass Control Methods
  massControlGetStatus() {
    return this.get(`/tools/mass-control/status`)
  }
  massControlSync(type: string, value: any, tokenIds?: string[]) {
    return this.post(`/tools/mass-control/sync`, { type, value, tokenIds })
  }
  massControlJoinServer(inviteCode: string, tokenIds?: string[]) {
    return this.post(`/tools/mass-control/join-server`, { inviteCode, tokenIds })
  }
  massControlSendMessage(channelId: string, message: string, tokenIds?: string[]) {
    return this.post(`/tools/mass-control/send-message`, { channelId, message, tokenIds })
  }
  massControlJoinCall(channelId: string, tokenIds?: string[], options?: { selfMute?: boolean; selfDeaf?: boolean }) {
    return this.post(`/tools/mass-control/join-call`, { channelId, tokenIds, ...(options || {}) })
  }

  // Bot Tools Methods
  getNukeBot(guildId?: string) {
    return this.get(`/tools/nuke/bot${guildId ? `?guildId=${encodeURIComponent(guildId)}` : ''}`)
  }
  inviteNukeBot(guildId?: string) {
    return this.post('/tools/nuke/bot/invite', { guildId })
  }

  // Clone preview
  previewClone(sourceGuildId: string, targetGuildId: string) {
    return this.get(`/tools/clonar-servidor/preview?sourceGuildId=${encodeURIComponent(sourceGuildId)}&targetGuildId=${encodeURIComponent(targetGuildId)}`)
  }

  // Temporary e-mail (alt accounts)
  getTempEmailProviders() { return this.get('/email/providers') }
  listTempInboxes() { return this.get('/email/inboxes') }
  createTempInbox(label?: string, provider?: string, domain?: string) { return this.post('/email/inboxes', { label, provider, domain }) }
  getTempInbox(id: string) { return this.get(`/email/inboxes/${id}`) }
  readTempMessage(id: string, messageId: string) { return this.get(`/email/inboxes/${id}/messages/${messageId}`) }
  deleteTempInbox(id: string) { return this.delete(`/email/inboxes/${id}`) }
  deleteAllTempInboxes() { return this.delete('/email/inboxes') }

  // Proxy Methods
  getProxies() {
    return this.get(`/proxies`)
  }
  updateProxyConfig(config: { enabled?: boolean; autoLoad?: boolean; autoTest?: boolean }) {
    return this.patch('/proxies/config', config)
  }
  bootstrapProxies() {
    return this.post('/proxies/bootstrap')
  }
  fetchProxies() {
    return this.post(`/proxies/fetch`)
  }
  setProxies(proxies: string[]) {
    return this.request(`/proxies`, { method: 'PUT', body: JSON.stringify({ proxies }) })
  }
  addProxies(proxies: string[]) {
    return this.post(`/proxies/add`, { proxies })
  }
  removeProxy(url: string) {
    return this.delete(`/proxies/${encodeURIComponent(url)}`)
  }
  testProxies(limit?: number) {
    return this.post(`/proxies/test`, { limit })
  }

  // Voice (multi-conta)
  voiceStatus() { return this.get('/tools/voice/status') }
  voiceConnect(tokenIds?: string[], concurrency?: number) { return this.post('/tools/voice/connect', { tokenIds, concurrency }) }
  voiceDisconnect(tokenIds?: string[]) { return this.post('/tools/voice/disconnect', { tokenIds }) }
  voiceJoin(channelId: string, tokenIds?: string[], options?: { selfMute?: boolean; selfDeaf?: boolean }) {
    return this.post('/tools/voice/join', { channelId, tokenIds, ...(options || {}) })
  }
  voiceLeave(tokenIds?: string[]) { return this.post('/tools/voice/leave', { tokenIds }) }
  voicePlay(source: { kind: 'noise' | 'file' | 'recording' | 'url'; path?: string; url?: string; volume?: number; loop?: boolean }, tokenIds?: string[]) {
    return this.post('/tools/voice/play', { source, tokenIds })
  }
  voiceStop(tokenIds?: string[]) { return this.post('/tools/voice/stop', { tokenIds }) }
  voiceSaveRecording(name: string, data: string) { return this.post('/tools/voice/recording', { name, data }) }
  voiceRecordings() { return this.get('/tools/voice/recordings') }
  voiceScopedAccounts() { return this.get('/tools/voice/accounts') }
  voiceAddScopedAccount(token: string, label?: string) { return this.post('/tools/voice/accounts', { token, label }) }
  voiceRemoveScopedAccount(id: string) { return this.delete(`/tools/voice/accounts/${encodeURIComponent(id)}`) }

  // Compatibility Aliases for v4 Migrated Pages
  lookupUser(tokenId: string, userId: string) { return this.osintLookupUser(userId, tokenId) }
  lookupInvite(tokenId: string, inviteCode: string) { return this.osintLookupInvite(inviteCode, tokenId) }
  lookupIP(ip: string) { return this.osintLookupIP(ip) }
  getSocialOsint(tokenId: string, userId: string) { return this.osintGetSocial(userId, tokenId) }
  
  getMassControlStatus() { return this.massControlGetStatus() }
  massJoinServer(inviteCode: string, tokenIds?: string[]) { return this.massControlJoinServer(inviteCode, tokenIds) }
  massSendMessage(channelId: string, message: string, tokenIds?: string[]) { return this.massControlSendMessage(channelId, message, tokenIds) }
  massJoinCall(channelId: string, tokenIds?: string[], options?: { selfMute?: boolean; selfDeaf?: boolean }) { return this.massControlJoinCall(channelId, tokenIds, options) }
  syncAllAccounts(type: string, value: any, tokenIds?: string[]) { return this.massControlSync(type, value, tokenIds) }

}

export const api = new ApiClient()
