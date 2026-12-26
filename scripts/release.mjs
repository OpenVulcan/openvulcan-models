import { createHash, sign, verify } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Ajv from 'ajv'
import { indexLimit, providerLimit, npmVersion, validateImages, validateInference, validateUsage } from '../src/runtime.ts'

const ajv = new Ajv({ strict: true, allErrors: true })
const validate = ajv.compile(JSON.parse(readFileSync(new URL('../schemas/provider.schema.json', import.meta.url))))
const bytes = text => Buffer.from(text)
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
export const encode = value => JSON.stringify(value, null, 2) + '\n'

function requireUnique(items) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('Duplicate entry or model ID.')
}

export function checkProvider(data, provider) {
  if (!validate(data)) throw new Error(ajv.errorsText(validate.errors))
  if (data.provider !== provider || provider === 'index') throw new Error('Provider filename mismatch or reserved ID.')
  if (!data.name.trim()) throw new Error('Empty provider name.')
  validateInference(data)
  validateImages(data)
  validateUsage(data)
  const targets = data.entries.map(entry => entry.binding.providerId)
  if (targets.length !== new Set(targets).size) throw new Error('Duplicate provider binding.')
  if (data.tool.max !== undefined && data.tool.min > data.tool.max) throw new Error('Invalid tool range.')
  requireUnique(data.entries)
  for (const entry of data.entries) {
    requireUnique(entry.models)
    for (const model of entry.models) {
      if (!model.name.trim() || model.contextWindow > model.maxContextWindow) throw new Error('Invalid model: ' + model.id)
    }
  }
  if (provider === 'openai' && !data.entries.some(entry => entry.id === 'chatgpt-plan'
      && entry.binding.kind === 'plugin' && entry.binding.providerId === 'openvulcan-chatgpt')) {
    throw new Error('The ChatGPT plan entry is required. Publish an empty model list to retire it.')
  }
}

export function sources(root) {
  const dir = join(root, 'providers')
  const files = new Map()
  const bindings = new Set()
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (!item.isFile() || !/^[a-z][a-z0-9-]{0,63}\.json$/.test(item.name)) throw new Error('Invalid provider file: ' + item.name)
    const id = item.name.slice(0, -5)
    const buffer = bytes(read(join(dir, item.name)))
    if (buffer.length > providerLimit) throw new Error('Provider document too large.')
    const provider = JSON.parse(buffer)
    checkProvider(provider, id)
    for (const entry of provider.entries) {
      if (bindings.has(entry.binding.providerId)) throw new Error('Duplicate provider binding.')
      bindings.add(entry.binding.providerId)
    }
    files.set(id, buffer)
  }
  if (!files.has('openai')) throw new Error('Missing openai.json.')
  return files
}

export function versionParts(version) {
  npmVersion(version)
  return version.split('.').map(Number)
}

export function newer(version, prior) {
  const a = versionParts(version)
  const b = versionParts(prior)
  return a.some((v, i) => v > b[i] && a.slice(0, i).every((n, j) => n === b[j]))
}

// Only this compact, ordered representation is signed. File digests cover the exact release bytes.
// 签名覆盖顺序固定的紧凑表示，文件摘要覆盖发布文件原始字节。
function manifest(version, files) {
  versionParts(version)
  const providers = Object.fromEntries([...files.keys()].sort().map(id => {
    const data = files.get(id)
    const { name, version, tool } = JSON.parse(data)
    return [id, { name, version, tool, sha256: createHash('sha256').update(data).digest('hex') }]
  }))
  return { schemaVersion: 1, version, providers }
}

export function signedIndex(version, files, key) {
  const body = manifest(version, files)
  return { ...body, signature: sign(null, bytes(JSON.stringify(body)), key).toString('base64') }
}

export function checkIndex(index, files, key) {
  const body = manifest(index.version, files)
  const expected = { ...body, signature: index.signature }
  if (Buffer.byteLength(encode(index)) > indexLimit || JSON.stringify(expected) !== JSON.stringify(index)
    || typeof index.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(index.signature)
    || !verify(null, bytes(JSON.stringify(body)), key, Buffer.from(index.signature, 'base64'))) {
    throw new Error('Index signature or provider digest mismatch.')
  }
}
