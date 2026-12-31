// OpenVulcan model catalog API. Node built-ins only; npm metadata is always treated as data.
// OpenVulcan 模型目录接口。只使用 Node 内置模块，绝不加载远端可执行代码。
import { createHash, randomUUID, verify } from 'node:crypto'
import { rename, mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const imagesVersion = 2
const pricingVersion = 3
const inferenceVersion = 4
const usageVersion = 5
const serviceVersion = 6
const webVersion = 7
const stepAudioVersion = 8
const tokenPlanVersion = 9
const tokenRhythmVersion = 10
const studioVersion = 11
const stepPlanAudioVersion = 12
const designVersion = 13
const capabilitiesVersion = 14
export const toolVersion = capabilitiesVersion
export const rateScale = 1000
export const packageName = 'openvulcan-models'
export const compatibilityName = '@openvulcan/models'
// Provider packages keep their own versions and scoped identities.
// 供应商数据包独立版本化，新旧客户端共用同一份签名数据。
export const providerPackage = (id: string) => compatibilityName + '-' + id
export const providerLimit = 512 * 1024
export const indexLimit = 64 * 1024
const metadataLimit = 2 * 1024 * 1024
const idPattern = /^[a-z][a-z0-9-]{0,63}$/
const semver = /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/
const calendar = /^[1-9]\d{3}\.(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12]\d|3[01])\.[1-9]\d{0,7}$/

export interface ToolRange { min: number; max?: number }
export interface Descriptor { version: string; name: string; tool: ToolRange; sha256: string }
export interface Index {
  schemaVersion: 1
  version: string
  providers: Record<string, Descriptor>
  signature: string
}
const responseFeatures = ['supportsStrictMode', 'supportsOpenAIGrammarTools', 'supportsAdditionalTools',
  'supportsToolSearch', 'supportsMidConvoSystemMessages', 'supportsExplicitPromptCacheMode'] as const

const protocols = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai'] as const
export type ModelApi = (typeof protocols)[number]
const formatsByKind = {
  image: ['png', 'jpeg', 'webp'], audio: ['wav', 'mp3'], file: ['pdf'], video: ['mp4'],
}
export type InputKind = keyof typeof formatsByKind
export interface InputCheck {
  api: ModelApi
  format: string
  tested: string
  method: string
  status: 'passed' | 'upstream_error' | 'http_error' | 'no_content'
  http?: number
}
export interface InputCapability {
  kind: InputKind
  formats: string[]
  checks?: InputCheck[]
}
export interface ModelCapabilities {
  inputs?: InputCapability[]
  thinking?: 'adaptive' | 'budget'
}
export interface PlanLimit { plans: string[]; resolution: string; seconds?: number }
export interface PlanPolicy {
  credits?: { shared: boolean; base: string; baseOnly: string[]; overflow: 'premium' | 'stop'; premiumDirect: string[] }
  offers?: { id: string; limits: PlanLimit[] }[]
}
export interface GenerationSpec {
  resolutions: string[]
  ratios: string[]
  duration?: [number, number]
  firstFrame?: 'advertised' | 'allowMissingRole'
  offer?: string
}
export interface ModelSpec {
  capabilities?: ModelCapabilities
  api?: ModelApi
  id: string
  name: string
  input: ('text' | 'image')[]
  contextWindow: number
  maxContextWindow: number
  maxOutputTokens?: number
  responsesFeatures?: (typeof responseFeatures[number])[]
  reasoningEfforts: string[]
}
export interface Entry {
  id: string
  binding: { kind: 'native' | 'plugin'; providerId: string }
  protocol: 'openai-responses.v1' | 'pi-ai.v1'
  models: ModelSpec[]
}
export interface ImagePrice {
  asOf: string
  unit: 'usd-per-million-tokens'
  textInput: number
  imageInput: number
  imageOutput: number
}
export interface ImageModel {
  price?: string
  id: string
  name: string
  actions: ('generate' | 'edit')[]
  quality: string[]
  formats: ('png' | 'jpeg' | 'webp')[]
  maxImages: number
  mask: boolean
  markup: boolean
  complexity?: string[]
}
// Only named native routes can authorize a query. Manifests may move a read endpoint
// within its API namespace, never select an origin, credentials or executable code.
// 只允许原生线路授权。清单可调整同一 API 下的读取路径，不可指定域名、凭据或代码。
const usageRoutes = {
  'commandcode.v1': ['commandcode', '/alpha/', 'commandcode'],
  'stepfun.v1': ['stepfun', '/step_plan/v1/', 'stepfun-plan-cn', 'stepfun-plan-global'],
  'tavily.v1': ['tavily', '/', 'tavily'],
  'open-design.v1': ['open-design', '/api/v1/', 'open-design-account'],
  'codex.v1': ['openai', '/backend-api/wham/', 'openai-codex'],
  'minimax.v1': ['minimax', '/v1/token_plan/', 'minimax', 'minimax-cn'],
  'go.v1': ['opencode', '/console/api/go/', 'opencode-go'],
  'kimi.v1': ['moonshotai', '/coding/v1/', 'kimi-coding'],
  'deepseek.v1': ['deepseek', '/user/', 'deepseek', 'deepseek-official'],
  'openrouter.v1': ['openrouter', '/api/v1/', 'openrouter'],
  'mimo-balance.v1': ['xiaomi', '/v1/platform/', 'xiaomi'],
  'mimo-plan.v1': ['xiaomi', '/v1/platform/', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams'],
} as const
export interface UsageSpec {
  providerId: string
  protocol: keyof typeof usageRoutes
  path: string
  card: 'windows' | 'balance'
  bar: 'primary' | 'model' | 'tightest' | 'balance' | 'off'
  bucket?: string
  refreshSeconds: number
}
export interface MediaEntry {
  providerId: string
  models: {
    id: string
    name: string
    action: 'image_gen' | 'video_gen' | 'speech' | 'vision' | 'search' | 'fetch' | 'transcribe' | 'audio_read' | 'audio_gen' | 'music_gen' | 'model_3d'
    billing: 'plan' | 'api' | 'both'
    generation?: GenerationSpec
    design?: {
      resolutions: string[]
      ratios: string[]
      duration?: [number, number]
      promotion?: 'image' | 'magi' | 'happywan'
    }
  }[]
}

const studioUtilities = {
  embedding: ['qwen3.7-text-embedding', 'qwen3.7-text-embedding-flash', 'text-embedding-v4'],
  rerank: ['qwen3.7-text-rerank', 'qwen3-rerank'],
  decision: ['decision-model'],
}
export type UtilityKind = keyof typeof studioUtilities
export interface UtilitySpec { id: string; name: string; kind: UtilityKind }

const studioMedia: Partial<Record<MediaEntry['models'][number]['action'], string[]>> = {
  image_gen: ['qwen-image-3.0-pro', 'wan2.7-image', 'wan2.7-image-pro'],
  video_gen: ['happywan', 'happywan-prime', 'happyhorse-1.1-t2v', 'happyhorse-1.1-i2v', 'happyhorse-1.1-r2v', 'wan3.0-video', 'wan3.0-video-prime'],
  speech: ['qwen-audio-3.1-tts-plus', 'qwen-audio-3.1-tts-flash'],
  transcribe: ['qwen-audio-3.1-asr-flash'],
  audio_read: ['qwen-audio-3.1-understanding'],
  audio_gen: ['qwen-audio-3.1-tts-next'],
  music_gen: ['happyshrimp-2.0'],
  model_3d: ['Tripo/Tripo-P1.0', 'Tripo/Tripo-H3.1'],
}

export interface Provider {
  plans?: PlanPolicy
  media?: MediaEntry[]
  utilities?: UtilitySpec[]
  schemaVersion: 1
  provider: string
  name: string
  version: string
  tool: ToolRange
  entries: Entry[]
  usage?: UsageSpec[]
  images?: {
    protocol: 'openai-images.v1'
    binding: { kind: 'native'; providerId: 'openai' }
    prices?: Record<string, ImagePrice>
    models: ImageModel[]
  }
}
export interface Snapshot { index: Index; document: string }
export interface Change { added: string[]; removed: string[]; changed: string[] }
export interface CatalogInfo {
  version: string
  toolVersion: number
  providers: { id: string; descriptor: Descriptor; compatible: boolean; installed?: Provider; changes?: Change }[]
  issue?: 'offline' | 'catalogMissing' | 'providerMissing' | 'registryDenied' | 'invalid' | 'storage'
}

class InvalidCatalog extends Error {}

function ensure(ok: unknown): asserts ok {
  if (!ok) throw new InvalidCatalog('Invalid or untrusted OpenVulcan catalog.')
}

function only(value: unknown, fields: string[]) {
  ensure(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(id => fields.includes(id)))
}
function positive(n: number) { return Number.isSafeInteger(n) && n > 0 }
function title(name: string, length: number) {
  return typeof name === 'string' && !!name.trim() && name.length <= length && !/[\u0000-\u001f\u007f]/.test(name)
}
function identifier(id: string) { return typeof id === 'string' && idPattern.test(id) }
export function compatible(tool: ToolRange, level = toolVersion) {
  return level >= tool.min && (tool.max === undefined || level <= tool.max)
}
export function compare(a: string, b: string) {
  const right = b.split('.')
  for (const [i, n] of a.split('.').entries()) {
    const delta = Number(n) - Number(right[i])
    if (delta) return delta
  }
  return 0
}
export function npmVersion(version: string) {
  ensure(typeof version === 'string' && calendar.test(version))
  const [year, month, day, revision] = version.split('.')
  ensure(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDate() === Number(day))
  return [year, Number(month! + day!), revision].join('.')
}
// Only this explicitly retired route can disappear across a signed upgrade.
// 仅允许已明确下架的供应商从新版签名目录中移除，其他供应商仍要求逐一校验。
const retired = (id: string, version: string) => id === 'nodeai' && compare(version, '2026.12.27.2') >= 0

export function validateIndex(index: Index, publicKey: string): Index {
  only(index, ['schemaVersion', 'version', 'providers', 'signature'])
  const { signature, ...body } = index
  ensure(index.schemaVersion === 1 && typeof index.version === 'string' && calendar.test(index.version)
    && typeof signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(signature)
    && Buffer.byteLength(JSON.stringify(index)) <= indexLimit
    && verify(null, Buffer.from(JSON.stringify(body)), publicKey, Buffer.from(signature, 'base64')))
  npmVersion(index.version)
  ensure(index.providers && typeof index.providers === 'object' && !Array.isArray(index.providers)
    && Object.hasOwn(index.providers, 'openai'))
  for (const [id, meta] of Object.entries(index.providers)) {
    only(meta, ['version', 'name', 'tool', 'sha256'])
    only(meta.tool, ['min', 'max'])
    ensure(!retired(id, index.version) && id !== 'index' && identifier(id) && title(meta.name, 80) && typeof meta.version === 'string' && semver.test(meta.version)
      && positive(meta.tool.min) && (meta.tool.max === undefined || (positive(meta.tool.max) && meta.tool.max >= meta.tool.min))
      && typeof meta.sha256 === 'string' && /^[a-f0-9]{64}$/.test(meta.sha256))
  }
  return index
}

function choices(items: unknown, allowed: string[]) {
  return Array.isArray(items) && items.length > 0 && items.length <= allowed.length
    && items.every(value => allowed.includes(value)) && new Set(items).size === items.length
}

function validatePrices(images: NonNullable<Provider['images']>, min: number) {
  const prices = images.prices
  if (prices === undefined) return
  ensure(min >= pricingVersion && prices && typeof prices === 'object' && !Array.isArray(prices))
  const rows = Object.entries(prices)
  ensure(rows.length > 0 && rows.length <= images.models.length)
  for (const [id, price] of rows) {
    only(price, ['asOf', 'unit', 'textInput', 'imageInput', 'imageOutput'])
    ensure(identifier(id) && price.unit === 'usd-per-million-tokens' && typeof price.asOf === 'string'
      && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(price.asOf) && Number.isFinite(Date.parse(price.asOf))
      && new Date(price.asOf).toISOString().slice(0, 10) === price.asOf)
    for (const rate of [price.textInput, price.imageInput, price.imageOutput]) {
      ensure(typeof rate === 'number' && rate >= 0 && Number.isSafeInteger(Math.round(rate * rateScale))
        && Math.round(rate * rateScale) / rateScale === rate)
    }
  }
}

// Publication and the dependency-free reader enforce the same media boundary.
// 发布校验和不依赖外部库的读取器共同执行媒体入口约束。
export function validateImages(data: Provider) {
  ensure(data.entries.every(entry => entry.models.every(model => !model.id.startsWith('gpt-image-'))))
  const images = data.images
  if (images === undefined) return
  only(images, ['protocol', 'binding', 'models', 'prices'])
  only(images.binding, ['kind', 'providerId'])
  ensure(data.provider === 'openai' && data.tool.min >= imagesVersion && images.protocol === 'openai-images.v1'
    && images.binding.kind === 'native' && images.binding.providerId === 'openai'
    && Array.isArray(images.models) && images.models.length <= 1024)
  validatePrices(images, data.tool.min)
  const used = new Set<string>()
  const seen = new Set<string>()
  for (const model of images.models) {
    only(model, ['id', 'name', 'actions', 'quality', 'formats', 'maxImages', 'mask', 'markup', 'complexity', 'price'])
    if (model.price !== undefined) {
      ensure(identifier(model.price) && images.prices && Object.hasOwn(images.prices, model.price))
      used.add(model.price)
    }
    ensure(typeof model.id === 'string' && model.id.length <= 128 && /^gpt-image-[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(model.id)
      && !seen.has(model.id) && title(model.name, 100) && choices(model.actions, ['generate', 'edit'])
      && choices(model.quality, ['low', 'medium', 'high', 'xhigh', 'max', 'auto'])
      && choices(model.formats, ['png', 'jpeg', 'webp'])
      && (model.complexity === undefined || choices(model.complexity, ['low', 'medium', 'high']))
      && typeof model.mask === 'boolean' && typeof model.markup === 'boolean')
    if (model.actions.includes('edit')) ensure(positive(model.maxImages) && model.maxImages <= 16)
    else ensure(model.maxImages === 0 && !model.mask && !model.markup)
    seen.add(model.id)
  }
  ensure(used.size === Object.keys(images.prices ?? {}).length)
}

// A complete plan descriptor is usable without any host catalog entry. Keep the
// protocol options closed: signed data cannot set endpoints, headers or credentials.
// 完整套餐声明无需宿主内置条目。协议选项仅限能力标志，不能写入地址、请求头或凭据。
// The transport differs by region and plan. Never allow an API-only model on a plan key.
// 各区域与套餐支持的语音接口不同，套餐密钥不能走按量专属模型。
function stepAudio(id: string, m: MediaEntry['models'][number], level: number) {
  const plan = id.startsWith('stepfun-plan-')
  const cn = id.endsWith('-cn')
  if (m.billing !== (plan ? 'plan' : 'api')) return false
  const v3 = !plan || level >= stepPlanAudioVersion
  switch (m.action) {
    case 'speech': return m.id === 'stepaudio-2.5-tts' || !plan && cn && m.id === 'step-tts-mini' ||
      v3 && (m.id === 'stepaudio-3-tts' || cn && m.id === 'stepaudio-3-gen')
    case 'audio_read': return (cn || !plan) && m.id === 'stepaudio-2.5-chat' || v3 && m.id === 'stepaudio-3-chat'
    case 'transcribe': return m.id === 'stepaudio-2.5-asr' || !plan && cn && ['stepaudio-2-asr-pro', 'step-asr'].includes(m.id) ||
      v3 && (m.id === 'stepaudio-3-asr-max' || cn && m.id === 'stepaudio-3-asr')
    default: return false
  }
}

export function tokenPlanRegion(provider: string) {
  if (!/^qwen-token-plan(?:-individual)?(?:-cn)?$/.test(provider)) return
  return provider.endsWith('-cn') ? 'cn' : 'global'
}

// Keep the model allowlist paired with the built-in transports. Signed metadata cannot add URLs.
// 套餐能力与内置请求协议一一对应，签名清单不能指定请求地址。
function tokenPlanMedia(provider: string, model: MediaEntry['models'][number]) {
  if (model.billing !== 'plan') return false
  switch (model.action) {
    case 'image_gen':
      return ['qwen-image-3.0-pro', 'wan2.7-image', 'wan2.7-image-pro'].includes(model.id) ||
        !provider.includes('-individual') && ['qwen-image-2.0', 'qwen-image-2.0-pro'].includes(model.id)
    case 'video_gen':
      return ['happywan', 'wan3.0-video', 'happyhorse-1.1-t2v', 'happyhorse-1.1-i2v', 'happyhorse-1.1-r2v'].includes(model.id)
    case 'speech': return model.id === 'qwen-audio-3.0-tts-plus'
    case 'transcribe': return model.id === 'qwen-audio-3.0-asr-flash'
    default: return false
  }
}

// Retest the same format on the same protocol to lift a hold. A valid challenge
// may cover several declared formats but never substitutes for an account grant.
// 失败记录必须按相同格式和协议复测。通过的口令可覆盖声明的格式，不能替代账号授权。
export function inputEvidence(model: ModelSpec | undefined, kind: InputKind) {
  const input = model?.capabilities?.inputs?.find(i => i.kind === kind)
  if (!input) return
  const api = model?.api ?? 'openai-responses'
  const latest = new Map<string, InputCheck>()
  for (const check of input.checks ?? []) {
    if (check.api === api && check.tested > (latest.get(check.format)?.tested ?? '')) latest.set(check.format, check)
  }
  const failed = [...latest.values()].find(c => c.status !== 'passed')
  return { formats: input.formats, failed, verified: latest.size > 0 && !failed }
}

function validateCapabilities(model: ModelSpec, level: number) {
  const caps = model.capabilities
  if (caps === undefined) return
  ensure(level >= capabilitiesVersion)
  only(caps, ['inputs', 'thinking'])
  if (caps.thinking !== undefined) ensure(model.api === 'anthropic-messages' &&
    (caps.thinking === 'adaptive' || caps.thinking === 'budget'))
  if (caps.inputs === undefined) {
    ensure(caps.thinking !== undefined)
    return
  }
  ensure(Array.isArray(caps.inputs) && caps.inputs.length > 0 && caps.inputs.length <= Object.keys(formatsByKind).length)
  const kinds = new Set<string>()
  for (const input of caps.inputs) {
    only(input, ['kind', 'formats', 'checks'])
    ensure(typeof input.kind === 'string' && Object.hasOwn(formatsByKind, input.kind) && !kinds.has(input.kind))
    if (input.kind === 'image') ensure(model.input.includes('image'))
    kinds.add(input.kind)
    ensure(Array.isArray(input.formats) && input.formats.length > 0 &&
      input.formats.every(f => formatsByKind[input.kind].includes(f)) && new Set(input.formats).size === input.formats.length)
    if (input.checks === undefined) continue
    ensure(Array.isArray(input.checks) && input.checks.length > 0 && input.checks.length <= 64)
    const seen = new Set<string>()
    for (const c of input.checks) {
      only(c, ['api', 'format', 'tested', 'method', 'status', 'http'])
      ensure(protocols.includes(c.api) && input.formats.includes(c.format) && identifier(c.method) &&
        typeof c.tested === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.tested) &&
        Number.isFinite(Date.parse(c.tested)) && new Date(c.tested).toISOString().startsWith(c.tested))
      if (c.status === 'upstream_error' || c.status === 'http_error') {
        ensure(c.http !== undefined && positive(c.http) && c.http >= 400 && c.http <= 599)
      } else {
        ensure((c.status === 'passed' || c.status === 'no_content') &&
          (c.http === undefined || positive(c.http) && c.http >= 200 && c.http <= 299))
      }
      const key = [c.api, c.tested, c.format].join('/')
      ensure(!seen.has(key))
      seen.add(key)
    }
  }
}

function labels(values: string[]) {
  return Array.isArray(values) && values.length <= 64 && values.every(v => title(v, 64)) && new Set(values).size === values.length
}
function validatePlans(data: Provider) {
  const plans = data.plans
  if (plans === undefined) return
  ensure(data.tool.min >= capabilitiesVersion)
  only(plans, ['credits', 'offers'])
  const { credits, offers } = plans
  if (credits !== undefined) {
    only(credits, ['shared', 'base', 'baseOnly', 'overflow', 'premiumDirect'])
    ensure(typeof credits.shared === 'boolean' && title(credits.base, 64) && labels(credits.baseOnly) &&
      (credits.overflow === 'premium' || credits.overflow === 'stop') && labels(credits.premiumDirect))
  }
  if (offers === undefined) {
    ensure(credits !== undefined)
    return
  }
  ensure(Array.isArray(offers) && offers.length > 0 && offers.length <= 128)
  const seen = new Set<string>()
  for (const offer of offers) {
    only(offer, ['id', 'limits'])
    ensure(identifier(offer.id) && !seen.has(offer.id) && Array.isArray(offer.limits) &&
      offer.limits.length > 0 && offer.limits.length <= 64)
    seen.add(offer.id)
    const names = new Set<string>()
    for (const limit of offer.limits) {
      only(limit, ['plans', 'resolution', 'seconds'])
      ensure(labels(limit.plans) && limit.plans.length > 0 && title(limit.resolution, 16) &&
        (limit.seconds === undefined || positive(limit.seconds) && limit.seconds <= 3600))
      for (const name of limit.plans) {
        ensure(!names.has(name))
        names.add(name)
      }
    }
  }
}

function validateGeneration(data: Provider, model: MediaEntry['models'][number]) {
  const legacy = data.tool.min < capabilitiesVersion
  const spec = legacy ? model.design : model.generation
  const image = model.action === 'image_gen'
  ensure(spec && (image || model.action === 'video_gen'))
  only(spec, ['resolutions', 'ratios', 'duration', ...(legacy ? ['promotion'] : ['offer', 'firstFrame'])])
  const sizes = image ? ['1K', '1.5K', '2K', '4K', '8K'] : ['480p', '720p', '1080p', '4k']
  ensure(Array.isArray(spec.resolutions) && spec.resolutions.length > 0 &&
    spec.resolutions.every(r => sizes.includes(r)) && new Set(spec.resolutions).size === spec.resolutions.length)
  ensure(Array.isArray(spec.ratios) && spec.ratios.length > 0 && spec.ratios.length <= 32 &&
    spec.ratios.every(r => typeof r === 'string' && (/^[1-9][0-9]?:[1-9][0-9]?$/.test(r) || !image && r === 'adaptive')) &&
    new Set(spec.ratios).size === spec.ratios.length)
  const range = spec.duration
  ensure(image ? range === undefined : Array.isArray(range) && range.length === 2 &&
    positive(range[0]) && positive(range[1]) && range[0] <= range[1] && range[1] <= 120)
  if (legacy) {
    // Version 13 uses a provider-specific enum. Only its wire shape is read.
    // 第 13 版保留旧枚举的格式校验，不再由客户端解释优惠规则。
    const promotion = model.design?.promotion
    if (promotion !== undefined) ensure(image ? promotion === 'image' : promotion === 'magi' || promotion === 'happywan')
    return
  }
  const { firstFrame, offer } = model.generation!
  ensure(firstFrame === undefined || !image && (firstFrame === 'advertised' || firstFrame === 'allowMissingRole'))
  if (offer !== undefined) {
    const match = data.plans?.offers?.find(o => o.id === offer)
    ensure(match && match.limits.every(l => sizes.includes(l.resolution) && (!image || l.seconds === undefined)))
  }
}

function validateMedia(data: Provider) {
  if (data.media === undefined) return
  ensure(data.tool.min >= serviceVersion && Array.isArray(data.media) && data.media.length && data.media.length <= 16)
  const routes = new Set<string>()
  for (const route of data.media) {
    only(route, ['providerId', 'models'])
    const openai = data.provider === 'openai' && route.providerId === 'openai'
    const tavily = data.provider === 'tavily' && route.providerId === 'tavily' && data.tool.min >= webVersion
    const step = data.provider === 'stepfun' && data.tool.min >= stepAudioVersion &&
      /^stepfun-(plan-)?(cn|global)$/.test(route.providerId) &&
      data.entries.some(e => e.binding.kind === 'plugin' && e.binding.providerId === route.providerId)
    const tokenPlan = data.provider === 'qwen' && data.tool.min >= tokenPlanVersion &&
      tokenPlanRegion(route.providerId) && data.entries.some(e => e.protocol === 'pi-ai.v1' &&
        e.binding.kind === 'native' && e.binding.providerId === route.providerId)
    const tokenRhythm = data.provider === 'tokenrhythm' && data.tool.min >= tokenRhythmVersion &&
      route.providerId === data.provider && data.entries.some(e => e.protocol === 'pi-ai.v1' &&
        e.binding.kind === 'plugin' && e.binding.providerId === route.providerId)
    const studio = data.provider === 'modelstudio' && route.providerId === data.provider
    const design = data.provider === 'open-design' && data.tool.min >= designVersion && route.providerId === data.provider
    ensure(design || openai || step || tavily || tokenPlan || tokenRhythm || studio ||
      (data.provider === 'minimax' && ['minimax', 'minimax-cn'].includes(route.providerId)))
    ensure(!routes.has(route.providerId) && Array.isArray(route.models) && route.models.length <= 256)
    routes.add(route.providerId)
    const seen = new Set<string>()
    for (const m of route.models) {
      only(m, ['id', 'name', 'action', 'billing', ...(data.tool.min >= capabilitiesVersion ? ['generation'] : design ? ['design'] : [])])
      if (m.generation !== undefined || design) validateGeneration(data, m)
      const key = m.action + '/' + m.id
      if (studio) {
        ensure(m.billing === 'api' && typeof m.action === 'string' && Object.hasOwn(studioMedia, m.action)
          && studioMedia[m.action]?.includes(m.id)
          && !seen.has(key) && title(m.name, 100))
        seen.add(key)
        continue
      }
      ensure(typeof m.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(m.id) &&
        !seen.has(key) && title(m.name, 100))
      if (design) {
        ensure(m.billing === 'api' || data.tool.min >= capabilitiesVersion && (m.billing === 'plan' || m.billing === 'both'))
        ensure(!data.entries.some(e => e.models.some(chat => chat.id === m.id)))
        seen.add(key)
        continue
      }
      if (step || tokenPlan) {
        ensure(step ? stepAudio(route.providerId, m, data.tool.min) : tokenPlanMedia(route.providerId, m))
        seen.add(key)
        continue
      }
      if (tokenRhythm) {
        ensure(m.billing === 'api' && (
          (m.action === 'image_gen' && ['qwen-image-2.0', 'wan2.7-image'].includes(m.id)) ||
          (m.action === 'video_gen' && ['wan3.0-video', 'happywan', 'happywan-prime'].includes(m.id))))
        seen.add(key)
        continue
      }
      if (tavily) {
        ensure(m.billing === 'api' && ((m.action === 'search' && m.id === 'search') ||
          (m.action === 'fetch' && m.id === 'extract')))
        seen.add(key)
        continue
      }
      ensure(openai ? m.action === 'transcribe' : ['image_gen', 'video_gen', 'speech', 'vision', 'search'].includes(m.action))
      ensure(m.billing === (m.action === 'vision' || m.action === 'search' ? 'plan' : 'api'))
      seen.add(key)
    }
  }
}

export function validateInference(data: Provider) {
  validatePlans(data)
  validateMedia(data)
  if (data.utilities !== undefined) {
    ensure(data.provider === 'modelstudio' && Array.isArray(data.utilities) && data.utilities.length <= 64)
    const seen = new Set<string>()
    for (const model of data.utilities) {
      only(model, ['id', 'name', 'kind'])
      ensure(typeof model.kind === 'string' && Object.hasOwn(studioUtilities, model.kind)
        && studioUtilities[model.kind].includes(model.id)
        && title(model.name, 100) && !seen.has(model.id))
      seen.add(model.id)
    }
  }
  if (data.provider === 'modelstudio') {
    const dedicated = new Set([...Object.values(studioMedia).flat(), ...Object.values(studioUtilities).flat()])
    ensure(data.entries.every(entry => entry.models.every(model => !dedicated.has(model.id))))
  }
  if (data.provider === 'open-design' && data.tool.min >= designVersion) {
    ensure(data.entries.length === 1 && data.entries.every(entry => entry.protocol === 'pi-ai.v1' &&
      entry.binding.kind === 'plugin' && entry.binding.providerId === data.provider && entry.models.every(model =>
        data.tool.min >= capabilitiesVersion
          ? model.api === 'anthropic-messages' || model.api === 'openai-responses' || model.api === 'openai-completions'
          : model.api === (model.id.startsWith('claude-') ? 'anthropic-messages'
            : model.id.startsWith('gpt-') ? 'openai-responses' : 'openai-completions'))))
  }
  if (data.provider === 'tokenrhythm' || data.provider === 'modelstudio') {
    ensure(data.tool.min >= (data.provider === 'modelstudio' ? studioVersion : tokenRhythmVersion) && data.entries.length === 1 &&
      data.entries.every(e => e.binding.kind === 'plugin' && e.binding.providerId === data.provider &&
        e.protocol === 'pi-ai.v1' && e.models.every(m => m.api === 'openai-completions')))
  }
  for (const entry of data.entries) {
    const service = entry.protocol === 'pi-ai.v1'
    if (service) ensure(data.tool.min >= serviceVersion && data.provider !== 'openai')
    const plan = data.provider === 'openai' && entry.id === 'chatgpt-plan'
    for (const model of entry.models) {
      const { maxOutputTokens, responsesFeatures, reasoningEfforts } = model
      ensure(service ? model.api !== undefined && protocols.includes(model.api) : model.api === undefined)
      validateCapabilities(model, data.tool.min)
      const current = data.tool.min >= inferenceVersion
      if (!current) {
        ensure(maxOutputTokens === undefined && responsesFeatures === undefined)
      } else {
        ensure(maxOutputTokens === undefined ? service : positive(maxOutputTokens) && maxOutputTokens <= model.maxContextWindow)
        if (plan) {
          ensure(Array.isArray(responsesFeatures) && responsesFeatures.every(f => responseFeatures.includes(f))
            && new Set(responsesFeatures).size === responsesFeatures.length)
        } else ensure(responsesFeatures === undefined)
      }
      const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
      if (current) efforts.push('none', 'minimal')
      ensure(Array.isArray(reasoningEfforts) && reasoningEfforts.every(e => efforts.includes(e))
        && new Set(reasoningEfforts).size === reasoningEfforts.length
        && !(reasoningEfforts.length === 1 && reasoningEfforts[0] === 'none'))
    }
  }
}

export function validateUsage(data: Provider) {
  if (data.usage === undefined) return ensure(data.entries.length > 0)
  ensure(data.tool.min >= usageVersion && Array.isArray(data.usage) && data.usage.length > 0 && data.usage.length <= 64)
  const ids = new Set<string>()
  for (const rule of data.usage) {
    only(rule, ['providerId', 'protocol', 'path', 'card', 'bar', 'bucket', 'refreshSeconds'])
    ensure(typeof rule.protocol === 'string' && Object.hasOwn(usageRoutes, rule.protocol))
    const [owner, prefix, ...allowed] = usageRoutes[rule.protocol]
    if (['commandcode.v1', 'stepfun.v1', 'tavily.v1', 'open-design.v1'].includes(rule.protocol)) {
      ensure(data.tool.min >= serviceVersion)
    }
    const balance = ['deepseek.v1', 'openrouter.v1', 'mimo-balance.v1'].includes(rule.protocol)
    ensure(data.provider === owner && allowed.some(id => id === rule.providerId) && !ids.has(rule.providerId)
      && typeof rule.path === 'string' && rule.path.length <= 128 && rule.path.startsWith(prefix)
      && /^(?:\/[a-zA-Z0-9_-]+)+$/.test(rule.path)
      && (rule.protocol !== 'tavily.v1' || rule.path === '/usage')
      && rule.card === (balance ? 'balance' : 'windows')
      && (rule.bucket === undefined || (!balance && title(rule.bucket, 80)))
      && (rule.protocol === 'commandcode.v1' || balance ? ['balance', 'off'] : ['primary', 'tightest', 'model', 'off']).includes(rule.bar)
      && Number.isInteger(rule.refreshSeconds) && rule.refreshSeconds >= 60 && rule.refreshSeconds <= 86400)
    ids.add(rule.providerId)
  }
}

export function validateProvider(id: string, meta: Descriptor, document: string): Provider {
  ensure(compatible(meta.tool) && typeof document === 'string' && Buffer.byteLength(document) <= providerLimit
    && createHash('sha256').update(document).digest('hex') === meta.sha256)
  const data: Provider = JSON.parse(document)
  only(data, ['schemaVersion', 'provider', 'name', 'version', 'tool', 'entries', 'images', 'usage', 'media', 'utilities', 'plans'])
  ensure(data.schemaVersion === 1 && data.provider === id && data.name === meta.name && data.version === meta.version
    && JSON.stringify(data.tool) === JSON.stringify(meta.tool) && Array.isArray(data.entries)
    && data.entries.length <= 64)
  validateUsage(data)
  const entries = new Set<string>()
  const targets = new Set<string>()
  for (const entry of data.entries) {
    only(entry, ['id', 'protocol', 'binding', 'models'])
    only(entry.binding, ['kind', 'providerId'])
    ensure(identifier(entry.id) && !entries.has(entry.id) && ['openai-responses.v1', 'pi-ai.v1'].includes(entry.protocol)
      && ['plugin', 'native'].includes(entry.binding.kind) && identifier(entry.binding.providerId)
      && !targets.has(entry.binding.providerId) && Array.isArray(entry.models) && entry.models.length <= 1024)
    entries.add(entry.id)
    targets.add(entry.binding.providerId)
    const seen = new Set<string>()
    for (const model of entry.models) {
      only(model, ['id', 'name', 'contextWindow', 'maxContextWindow', 'input', 'reasoningEfforts', 'maxOutputTokens', 'responsesFeatures', 'api', 'capabilities'])
      ensure(typeof model.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(model.id) && !model.id.startsWith('gpt-image-') && !seen.has(model.id)
        && title(model.name, 100) && positive(model.contextWindow) && positive(model.maxContextWindow)
        && model.contextWindow <= model.maxContextWindow && Array.isArray(model.input) && model.input.includes('text')
        && model.input.every(m => m === 'text' || m === 'image') && new Set(model.input).size === model.input.length)
      seen.add(model.id)
    }
  }
  if (id === 'openai') ensure(data.entries.some(entry => entry.id === 'chatgpt-plan'
    && entry.binding.kind === 'plugin' && entry.binding.providerId === 'openvulcan-chatgpt'))
  validateInference(data)
  validateImages(data)
  return data
}

export function changes(previous: Provider | undefined, next: Provider): Change {
  function entries(p?: Provider) {
    const versions = new Map<string, string>()
    for (const entry of p?.entries ?? []) {
      for (const model of entry.models) versions.set(entry.id + '/' + model.id, JSON.stringify([entry.binding, model]))
    }
    for (const m of p?.utilities ?? []) versions.set('utilities/' + m.kind + '/' + m.id, JSON.stringify(m))
    for (const rule of p?.usage ?? []) versions.set('usage/' + rule.providerId, JSON.stringify(rule))
    if (p?.plans) versions.set('plans', JSON.stringify(p.plans))
    for (const route of p?.media ?? []) {
      for (const m of route.models) versions.set(route.providerId + '/media/' + m.action + '/' + m.id, JSON.stringify(m))
    }
    const images = p?.images
    if (images) {
      for (const model of images.models) {
        const price = model.price && images.prices?.[model.price]
        versions.set('images/' + model.id, JSON.stringify([images.binding, model, price]))
      }
    }
    return versions
  }
  const a = entries(previous)
  const b = entries(next)
  return {
    added: [...b.keys()].filter(id => !a.has(id)),
    removed: [...a.keys()].filter(id => !b.has(id)),
    changed: [...b.keys()].filter(id => a.has(id) && a.get(id) !== b.get(id)),
  }
}


class RegistryError extends Error {
  readonly issue: 'registryDenied' | 'catalogMissing' | 'providerMissing'

  constructor(name: string, version: string, status: number) {
    super('npm returned HTTP ' + status + ' for ' + name + '@' + version + '.')
    this.issue = status !== 404 ? 'registryDenied' : name === packageName ? 'catalogMissing' : 'providerMissing'
  }
}

function syncIssue(error: unknown, phase: CatalogInfo['issue']) {
  if (error instanceof RegistryError) return error.issue
  return error instanceof InvalidCatalog || error instanceof SyntaxError ? 'invalid' : phase
}

async function metadata(name: string, version: string, request: typeof fetch) {
  const url = 'https://registry.npmjs.org/' + name.replace('/', '%2f') + '/' + version
  const response = await request(url, {
    headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    if ([401, 403, 404].includes(response.status)) throw new RegistryError(name, version, response.status)
    throw new Error('Registry unavailable.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      ensure(length <= metadataLimit)
      chunks.push(value)
    }
  } finally { await reader.cancel() }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  ensure(data && data.name === name && (version === 'latest' || data.version === version))
  return data
}

export function checkUpgrade(prior: Index, next: Index) {
  const delta = compare(next.version, prior.version)
  ensure(delta > 0 || (delta === 0 && prior.signature === next.signature))
  for (const [id, old] of Object.entries(prior.providers)) {
    const fresh = next.providers[id]
    if (!fresh && retired(id, next.version) && delta > 0) continue
    ensure(fresh && (compare(fresh.version, old.version) > 0 ||
      (fresh.version === old.version && fresh.sha256 === old.sha256)))
  }
}

// Versioned snapshots let independent npx and DSH processes publish without replacing a newer file.
// 带版本的快照使 npx 和 DSH 并行更新时不会覆盖更新的版本。
export class Catalog {
  private directory: string
  private publicKey: string
  private index: Index
  private installed = new Map<string, Provider>()
  private changes = new Map<string, Change>()
  private issue?: CatalogInfo['issue']
  private request: typeof fetch
  private queue: Promise<void> = Promise.resolve()
  private notify: () => void

  constructor(home: string, publicKey: string, index: Index, seeds: Record<string, string>,
    notify = () => {}, request = globalThis.fetch) {
    this.directory = join(home, 'cache', 'openvulcan', 'models', 'v' + toolVersion)
    this.publicKey = publicKey
    this.index = validateIndex(index, publicKey)
    this.request = request
    this.notify = notify
    for (const [id, document] of Object.entries(seeds)) {
      this.installed.set(id, validateProvider(id, index.providers[id]!, document))
    }
  }

  provider(id: string) { return this.installed.get(id) }

  info(): CatalogInfo {
    return { version: this.index.version, toolVersion, issue: this.issue,
      providers: Object.entries(this.index.providers).map(([id, descriptor]) => ({
        id, descriptor, compatible: compatible(descriptor.tool),
        installed: this.provider(id), changes: this.changes.get(id),
      })),
    }
  }

  private adopt(index: Index) {
    this.index = index
    for (const id of this.installed.keys()) {
      if (retired(id, index.version)) {
        this.installed.delete(id)
        this.changes.delete(id)
        this.notify()
      }
    }
  }

  private activate(item: Provider) {
    const current = this.provider(item.provider)
    if (current && compare(current.version, item.version) >= 0) return
    this.changes.set(item.provider, changes(current, item))
    this.installed.set(item.provider, item)
    this.notify()
  }

  private async save(name: string, data: unknown) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const temp = join(this.directory, randomUUID() + '.tmp')
    const file = join(this.directory, name)
    try {
      await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
      await rename(temp, file)
    } finally { await unlink(temp).catch(() => {}) }
  }

  async restore() {
    let names: string[]
    try { names = await readdir(this.directory) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.issue = 'storage'
      return
    }
    for (const name of names) {
      if (!/^(?:index|[a-z][a-z0-9-]*)-[\d.]+\.json$/.test(name)) continue
      try {
        const path = join(this.directory, name)
        ensure((await stat(path)).size <= metadataLimit)
        const snapshot: Snapshot = JSON.parse(await readFile(path, 'utf8'))
        const index = validateIndex(snapshot.index, this.publicKey)
        const id = name.slice(0, name.lastIndexOf('-'))
        const meta = index.providers[id]
        if (id === 'index') ensure(name === 'index-' + index.version + '.json')
        else ensure(meta && name === id + '-' + meta.version + '.json')
        if (retired(id, this.index.version)) continue
        const item = id !== 'index' && meta && compatible(meta.tool)
          ? validateProvider(id, meta, snapshot.document) : undefined
        if (compare(index.version, this.index.version) >= 0) {
          checkUpgrade(this.index, index)
          this.adopt(index)
        } else checkUpgrade(index, this.index)
        if (item) this.activate(item)
      } catch { this.issue = 'invalid' }
    }
  }

  importSnapshot(id: string, snapshot: Snapshot) {
    const operation = this.queue.then(async () => {
      await this.restore()
      ensure(identifier(id))
      const { document } = snapshot
      const index = validateIndex(snapshot.index, this.publicKey)
      checkUpgrade(this.index, index)
      const provider = validateProvider(id, index.providers[id]!, document)
      await this.save(id + '-' + provider.version + '.json', { index, document })
      this.adopt(index)
      this.activate(provider)
      this.issue = undefined
    })
    this.queue = operation.catch(() => {})
    return operation
  }

  async download(id: string): Promise<Snapshot> {
    const index = this.index
    ensure(identifier(id) && Object.hasOwn(index.providers, id))
    const meta = index.providers[id]!
    ensure(compatible(meta.tool))
    const pack = await metadata(providerPackage(id), meta.version, this.request)
    const document = pack.openvulcanProvider
    validateProvider(id, meta, document)
    return { index, document }
  }

  // Explicit installs are queued behind a startup refresh, never merged into it.
  // 手动安装排在启动刷新之后，避免请求被合并丢失。
  sync(id?: string, checkOnly = false) {
    const operation = this.queue.then(() => this.refresh(id, checkOnly))
    this.queue = operation.catch(() => {})
    return operation
  }

  private async refresh(id: string | undefined, checkOnly: boolean) {
    this.issue = undefined
    await this.restore()
    let phase: CatalogInfo['issue'] = 'offline'
    try {
      const pkg = await metadata(packageName, 'latest', this.request)
      phase = 'invalid'
      const next = validateIndex(JSON.parse(pkg.openvulcanCatalog), this.publicKey)
      ensure(pkg.version === npmVersion(next.version))
      // A packaged catalog can precede public npm publication. Never install an older generation.
      // 新安装包可能先于 npm 发布，旧目录不能覆盖本地代际。
      if (compare(next.version, this.index.version) < 0) {
        checkUpgrade(next, this.index)
        return
      }
      checkUpgrade(this.index, next)
      if (next.version !== this.index.version) {
        phase = 'storage'
        await this.save('index-' + next.version + '.json', { index: next })
        this.adopt(next)
      }
      if (checkOnly) return
      if (id !== undefined) {
        phase = 'invalid'
        ensure(identifier(id) && Object.hasOwn(next.providers, id) && compatible(next.providers[id]!.tool))
      }
      for (const [key, meta] of Object.entries(next.providers)) {
        const installed = this.provider(key)
        if (id === undefined ? !installed : key !== id) continue
        if (!compatible(meta.tool) || installed?.version === meta.version) continue
        try {
          phase = 'offline'
          const pack = await metadata(providerPackage(key), meta.version, this.request)
          phase = 'invalid'
          const document = pack.openvulcanProvider
          const provider = validateProvider(key, meta, document)
          phase = 'storage'
          await this.save(key + '-' + meta.version + '.json', { index: next, document })
          this.activate(provider)
        } catch (error) { this.issue = syncIssue(error, phase) }
      }
    } catch (error) { this.issue = syncIssue(error, phase) }
  }
}
