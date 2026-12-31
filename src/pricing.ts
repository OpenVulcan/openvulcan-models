import { verify, type KeyObject } from 'node:crypto'
import { npmVersion } from './runtime.ts'

export const pricePackage = '@openvulcan/model-prices'
export const priceLimit = 768 * 1024
export type Rates = [number, number, number | null, number | null]
export type Tier = { above: number; rates: Rates; thinkingOutput?: number; writeByTTL?: Record<string, number> }
export type Band = { days: number[]; start: number; end: number; tiers: Tier[] }
export type Offer = {
  currency: 'USD' | 'CNY'; url: string; mode: 'standard' | 'fast' | 'ultrafast'
  services?: string[]; from?: number; until?: number; maxPrompt?: number
  tiers: Tier[]; bands?: Band[]; offset?: number
}
export type Listing = {
  id: string; name: string; publisher: string; offers: Offer[]
  aliases?: string[]; serviceAliases?: Record<string,string[]>; legacy?: string[]
}
export type PriceCatalog = { schemaVersion: 1; version: string; updated: number; prices: Listing[] }
export type SignedPrices = PriceCatalog & { signature: string }

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid model pricing catalog.')
}
function fields(item: object, names: string) {
  check(item && typeof item === 'object' && !Array.isArray(item) &&
    Object.keys(item).every(k => names.split(' ').includes(k)))
}
function strings(a: string[]) {
  check(Array.isArray(a) && a.length <= 256 && new Set(a).size === a.length &&
    a.every(v => typeof v === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,191}$/i.test(v)))
}
const number = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1e9
function tiers(rows: Tier[]) {
  check(Array.isArray(rows) && rows.length && rows.length <= 32)
  rows.forEach((t,i) => {
    fields(t,'above rates writeByTTL thinkingOutput')
    if (t.thinkingOutput !== undefined) check(number(t.thinkingOutput))
    check(Number.isSafeInteger(t.above) && (i ? t.above > rows[i-1]!.above : t.above === 0))
    check(Array.isArray(t.rates) && t.rates.length === 4 &&
      t.rates.every((v,j) => v === null ? j >= 2 : number(v)))
    if (t.writeByTTL !== undefined) {
      fields(t.writeByTTL,'5m 30m 1h 12h')
      check(t.rates[3] === null && Object.keys(t.writeByTTL).length && Object.values(t.writeByTTL).every(number))
    }
  })
}
function validateOffer(p: Offer) {
  fields(p,'currency url mode services from until maxPrompt tiers bands offset')
  check(['USD','CNY'].includes(p.currency) && ['standard','fast','ultrafast'].includes(p.mode))
  check(typeof p.url === 'string' && p.url.startsWith('https://') && new URL(p.url).hostname)
  if (p.services !== undefined) { strings(p.services); check(p.services.length) }
  for (const v of [p.from,p.until,p.maxPrompt]) if (v !== undefined) check(Number.isSafeInteger(v) && v > 0)
  check((p.from ?? 0) < (p.until ?? Infinity))
  tiers(p.tiers)
  check(p.services || p.tiers.some(t=>t.rates.some(v=>v)))
  check(p.tiers.at(-1)!.above < (p.maxPrompt ?? Infinity))
  if (p.bands === undefined) return check(p.offset === undefined)
  check(Array.isArray(p.bands) && p.bands.length && p.bands.length <= 40 && Number.isInteger(p.offset) && Math.abs(p.offset!) <= 840)
  p.bands.forEach((b,i) => {
    fields(b,'days start end tiers')
    check(Array.isArray(b.days) && b.days.length && b.days.length <= 7 && new Set(b.days).size === b.days.length && b.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6))
    check(Number.isInteger(b.start) && Number.isInteger(b.end) && b.start >= 0 && b.end <= 1440 && b.start < b.end)
    check(!p.bands!.slice(0,i).some(v => v.start < b.end && b.start < v.end && b.days.some(d => v.days.includes(d))))
    tiers(b.tiers)
    check(b.tiers.at(-1)!.above < (p.maxPrompt ?? Infinity))
  })
}

export function checkPrices(data: PriceCatalog) {
  fields(data,'schemaVersion version updated prices')
  npmVersion(data.version)
  check(data.schemaVersion === 1 && Number.isSafeInteger(data.updated) && data.updated > 0 &&
    Array.isArray(data.prices) && data.prices.length && Buffer.byteLength(JSON.stringify(data)) <= priceLimit)
  const names = new Map<string,string>()
  function claim(key: string, id: string) {
    const k = key.toLowerCase()
    check(!names.has(k) || names.get(k) === id)
    names.set(k,id)
  }
  const ids = new Set<string>()
  for (const m of data.prices) {
    fields(m,'id name publisher offers aliases serviceAliases legacy')
    check(typeof m.id === 'string' && /^[a-z0-9][a-z0-9.-]{0,119}$/.test(m.id) && !ids.has(m.id))
    ids.add(m.id)
    check([m.name,m.publisher].every(v=>typeof v === 'string' && v.trim() && v.length <= 128))
    if (m.aliases !== undefined) strings(m.aliases)
    strings([m.id,...(m.aliases ?? [])])
    for (const name of [m.id,...(m.aliases ?? [])]) claim(name,m.id)
    if (m.legacy !== undefined) {
      strings(m.legacy)
      for (const ref of m.legacy) { check(/^(zen|deepseek):/.test(ref)); claim(ref,m.id) }
    }
    check(Array.isArray(m.offers) && m.offers.length && m.offers.length <= 40)
    check(m.offers.some(p=>p.mode==='standard'))
    m.offers.forEach((p,i) => {
      validateOffer(p)
      // Intervals are half open. Service-specific rates take precedence over the default.
      // 生效区间左闭右开。特定入口的原厂费率优先于默认费率。
      check(!m.offers.slice(0,i).some(o => o.mode === p.mode &&
        (o.from ?? 0) < (p.until ?? Infinity) && (p.from ?? 0) < (o.until ?? Infinity) &&
        (o.services ?? ['']).some(s => (p.services ?? ['']).includes(s))))
    })
  }
  for (const m of data.prices) if (m.serviceAliases !== undefined) {
    const keys = Object.keys(m.serviceAliases)
    strings(keys)
    fields(m.serviceAliases, keys.join(' '))
    for (const [service,aliases] of Object.entries(m.serviceAliases)) {
      strings(aliases)
      for (const alias of aliases) {
        const global = names.get(alias.toLowerCase())
        check(!global || global === m.id)
        claim(service + '\n' + alias,m.id)
      }
    }
  }
  return data
}

export function verifyPrices(signed: SignedPrices, key: string | KeyObject) {
  const { signature, ...data } = signed
  check(typeof signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
    verify(null, Buffer.from(JSON.stringify(data)), key, Buffer.from(signature, 'base64')))
  return checkPrices(data)
}

export const mediaUnits = [
  'input','output','read','textIn','textOut','imageIn','imageOut','audioIn','audioOut','videoIn','videoOut',
  'textRead','audioRead','imageRead','videoRead','processed','videoTokens','characters','bytes',
  'seconds','inputSeconds','audioSeconds','minutes','hours','images','inputImages','clips','tracks',
  'mpSeconds','extraMP','referenceMP','styles','credits',
] as const
export type MediaUnit = typeof mediaUnits[number]
export type MediaAmounts = Partial<Record<MediaUnit,number>>
const readerActions = ['audio_read','video_read'] as const
type ReaderAction = typeof readerActions[number]
export type MediaConditions = {
  action?: ReaderAction
  mode?: string; resolution?: string; duration?: number; videoInput?: boolean; layers?: boolean; reference?: boolean
  minPixels?: number; maxPixels?: number; minInput?: number; maxInput?: number
}
export type MediaRule = {
  currency: Offer['currency']; rates: MediaAmounts; when?: MediaConditions; services?: string[]
  minimum?: number; freeImages?: number; from?: number; until?: number; roundSeconds?: boolean
}
export type MediaPrice = {
  id: string; name: string; publisher: string; urls: string[]; aliases?: string[]; rules: MediaRule[]; pending?: ReaderAction[]
}
export type MediaCatalog = Omit<PriceCatalog,'prices'> & { media: MediaPrice[] }
export type SignedMedia = MediaCatalog & { signature: string }

// Compare only peers. A service-specific match intentionally overrides a global rule.
// 同一优先级不允许重叠，指定入口的规则可覆盖通用规则。
function overlaps(a: MediaRule,b: MediaRule) {
  if (!(a.services ?? ['']).some(s=>(b.services ?? ['']).includes(s)) ||
      (a.from ?? 0) >= (b.until ?? Infinity) || (b.from ?? 0) >= (a.until ?? Infinity)) return false
  const x = a.when ?? {}, y = b.when ?? {}
  for (const k of ['action','mode','resolution','duration','videoInput','layers','reference'] as const)
    if (x[k] !== undefined && y[k] !== undefined && x[k] !== y[k]) return false
  return Math.max(x.minPixels ?? -Infinity,y.minPixels ?? -Infinity) < Math.min(x.maxPixels ?? Infinity,y.maxPixels ?? Infinity) &&
    Math.max(x.minInput ?? -Infinity,y.minInput ?? -Infinity) < Math.min(x.maxInput ?? Infinity,y.maxInput ?? Infinity)
}

export function checkMedia(data: MediaCatalog) {
  fields(data,'schemaVersion version updated media')
  npmVersion(data.version)
  check(data.schemaVersion === 1 && Number.isSafeInteger(data.updated) && data.updated > 0 &&
    Array.isArray(data.media) && data.media.length && Buffer.byteLength(JSON.stringify(data)) <= priceLimit)
  const names = new Set<string>()
  for (const m of data.media) {
    fields(m,'id name publisher urls aliases rules pending')
    check(typeof m.id === 'string' && m.id.includes('/') && m.id === m.id.toLowerCase())
    const keys = [m.id,m.id.slice(m.id.indexOf('/')+1),...(m.aliases ?? [])]
    if (m.aliases !== undefined) strings(m.aliases)
    strings(keys)
    for (const key of keys) {
      check(!names.has(key.toLowerCase()))
      names.add(key.toLowerCase())
    }
    check([m.name,m.publisher].every(s=>typeof s === 'string' && s.trim() && s.length <= 128))
    if (m.pending !== undefined) {
      strings(m.pending)
      check(m.pending.length && m.pending.every(a=>readerActions.includes(a)))
    }
    check(Array.isArray(m.rules) && (m.rules.length || m.pending) && m.rules.length <= 64)
    check(Array.isArray(m.urls) && (!m.rules.length || m.urls.length) && m.urls.every(u=>typeof u === 'string' && u.startsWith('https://') && new URL(u).hostname))
    for (const [i,r] of m.rules.entries()) {
      fields(r,'currency rates when services minimum freeImages from until roundSeconds')
      check(['USD','CNY'].includes(r.currency))
      fields(r.rates,mediaUnits.join(' '))
      check(Object.keys(r.rates).length && Object.values(r.rates).every(number))
      if (r.services !== undefined) { strings(r.services); check(r.services.length) }
      if (r.minimum !== undefined) check(number(r.minimum))
      if (r.roundSeconds !== undefined) check(typeof r.roundSeconds === 'boolean')
      if (r.freeImages !== undefined) check(number(r.freeImages) && Number.isInteger(r.freeImages) && r.rates.inputImages !== undefined)
      for (const t of [r.from,r.until]) if (t !== undefined) check(Number.isSafeInteger(t) && t > 0)
      check((r.from ?? 0) < (r.until ?? Infinity))
      if (r.when !== undefined) {
        fields(r.when,'action mode resolution duration videoInput layers reference minPixels maxPixels minInput maxInput')
        for (const [key,v] of Object.entries(r.when)) {
          if (key === 'action') check(readerActions.includes(v as ReaderAction))
          else if (['mode','resolution'].includes(key)) { check(typeof v === 'string'); strings([v]) }
          else if (['videoInput','layers','reference'].includes(key)) check(typeof v === 'boolean')
          else check(typeof v === 'number' && number(v))
        }
        check((r.when.minPixels ?? 0) < (r.when.maxPixels ?? Infinity) && (r.when.minInput ?? 0) < (r.when.maxInput ?? Infinity))
      }
      check(!m.pending || (r.when?.action && !m.pending.includes(r.when.action)))
      if (m.rules.slice(0,i).some(other=>overlaps(r,other)))
        throw new Error('Overlapping media prices for ' + m.id + ' at rule ' + (i+1))
    }
  }
  return data
}

export function verifyMedia(signed: SignedMedia, key: string | KeyObject) {
  const { signature, ...data } = signed
  check(typeof signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
    verify(null, Buffer.from(JSON.stringify(data)), key, Buffer.from(signature, 'base64')))
  return checkMedia(data)
}
