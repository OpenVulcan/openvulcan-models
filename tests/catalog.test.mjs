import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkIndex, checkProvider, encode, newer, signedIndex, sources, versionParts } from '../scripts/release.mjs'
import { Catalog, changes, checkUpgrade, compatible, inputEvidence, npmVersion, toolVersion, validateIndex, validateProvider } from '../src/runtime.ts'

const keys = generateKeyPairSync('ed25519')
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' })
const releaseCli = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url))

function temporaryHome(t) {
  const home = mkdtempSync(join(tmpdir(), 'openvulcan-models-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

function model(id) {
  return { id, name: id, input: ['text'], contextWindow: 100, maxContextWindow: 200, reasoningEfforts: ['low'] }
}

function provider(id = 'openai', version = '1.0.0', models = [model('first')]) {
  const plan = id === 'openai'
  return {
    schemaVersion: 1, provider: id, name: id, version, tool: { min: 1 },
    entries: [{
      id: plan ? 'chatgpt-plan' : 'api',
      binding: plan ? { kind: 'plugin', providerId: 'openvulcan-chatgpt' } : { kind: 'native', providerId: id },
      protocol: 'openai-responses.v1', models,
    }],
  }
}

function image(id = 'gpt-image-test') {
  return {
    id, name: id, actions: ['generate', 'edit'], quality: ['auto', 'high'], formats: ['png', 'jpeg', 'webp'],
    maxImages: 16, mask: true, markup: true, complexity: ['low', 'medium', 'high'],
  }
}

function withImages(models = [image()]) {
  return {
    ...provider('openai', '1.1.0'), tool: { min: 2 },
    images: { protocol: 'openai-images.v1', binding: { kind: 'native', providerId: 'openai' }, models },
  }
}

function readProvider(data) {
  const { provider, name, version, tool } = data
  const document = encode(data)
  const sha256 = createHash('sha256').update(document).digest('hex')
  return validateProvider(provider, { name, version, tool, sha256 }, document)
}

function release(version, ...providers) {
  const documents = {}
  const files = new Map()
  for (const data of providers) {
    checkProvider(data, data.provider)
    documents[data.provider] = encode(data)
    files.set(data.provider, Buffer.from(documents[data.provider]))
  }
  const index = signedIndex(version, files, keys.privateKey)
  checkIndex(index, files, keys.publicKey)
  return { index, documents, files }
}

const initial = release('2024.02.29.1', provider())

test('usage-only bindings can change the card and refresh schedule without a host upgrade', async t => {
  const spec = { providerId: 'minimax-cn', protocol: 'minimax.v1', path: '/v1/token_plan/remains',
    card: 'windows', bar: 'model', refreshSeconds: 300 }
  const source = { ...provider('minimax'), tool: { min: 5 }, entries: [], usage: [spec] }
  const seed = release('2024.03.01.1', provider(), source)
  const rule = { ...spec, path: '/v1/token_plan/limits', bar: 'off', refreshSeconds: 180 }
  const fresh = release('2024.03.02.1', provider(), { ...source, version: '1.1.0', usage: [rule] })
  const home = temporaryHome(t)
  const catalog = new Catalog(home, publicKey, seed.index, seed.documents, undefined, registry(fresh).request)
  await catalog.sync()
  assert.deepEqual(catalog.provider('minimax').usage, [rule])
  assert.deepEqual(catalog.info().providers.find(p => p.id === 'minimax').changes.changed, ['usage/minimax-cn'])
  const restarted = new Catalog(home, publicKey, seed.index, seed.documents)
  await restarted.restore()
  assert.deepEqual(restarted.provider('minimax').usage, [rule])
  for (const patch of [{ providerId: 'openrouter' }, { protocol: 'go.v1' }, { path: '//example.org' },
    { path: '/v1/token_plan/../secret' }, { path: '/account' }, { path: '/v1/token_plan/%2E%2E' },
    { headers: {} }, { refreshSeconds: 0 }, { card: 'balance' }, { bar: 'balance' }]) {
    const invalid = { ...source, usage: [{ ...spec, ...patch }] }
    assert.throws(() => checkProvider(invalid, source.provider))
    const document = encode(invalid)
    const meta = { ...seed.index.providers.minimax, sha256: createHash('sha256').update(document).digest('hex') }
    assert.throws(() => validateProvider(source.provider, meta, document))
  }
  for (const extra of [{ tool: { min: 4 } }, { usage: [] }, { usage: [spec, spec] }]) {
    assert.throws(() => checkProvider({ ...source, ...extra }, source.provider))
  }
})
const latest = 'https://registry.npmjs.org/openvulcan-models/latest'
const endpoint = (id, version) => 'https://registry.npmjs.org/@openvulcan%2fmodels-' + id + '/' + version

function registry({ index, documents }) {
  const calls = []
  const packages = new Map([[latest, {
    name: 'openvulcan-models', version: npmVersion(index.version), openvulcanCatalog: JSON.stringify(index),
  }]])
  for (const [id, document] of Object.entries(documents)) {
    const { version } = index.providers[id]
    packages.set(endpoint(id, version), { name: '@openvulcan/models-' + id, version, openvulcanProvider: document })
  }
  const request = async (url, options) => {
    calls.push(url)
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    return packages.has(url) ? Response.json(packages.get(url)) : new Response(null, { status: 404 })
  }
  return { calls, packages, request }
}

test('level four descriptors are complete, versioned and limited to protocol capabilities', () => {
  const spec = { ...model('future'), maxOutputTokens: 32, responsesFeatures: ['supportsStrictMode'],
    reasoningEfforts: ['none', 'minimal', 'high'] }
  const plan = (fields, min = 4) => ({ ...provider('openai', '1.3.0', [{ ...spec, ...fields }]), tool: { min } })
  checkProvider(plan({}), 'openai')
  assert.deepEqual(readProvider(plan({})), plan({}))
  for (const invalid of [plan({}, 3), plan({ maxOutputTokens: undefined }), plan({ maxOutputTokens: 201 }),
    plan({ maxOutputTokens: 0 }), plan({ responsesFeatures: undefined }), plan({ responsesFeatures: ['headers'] }),
    plan({ responsesFeatures: ['supportsStrictMode', 'supportsStrictMode'] }), plan({ baseURL: 'https://invalid' }),
    plan({ reasoningEfforts: ['none'] }), plan({ reasoningEfforts: ['unknown'] })]) {
    assert.throws(() => checkProvider(invalid, 'openai'))
    assert.throws(() => readProvider(invalid))
  }
})

test('newer bundled data wins over a lagging registry, then accepts signed model changes', async t => {
  const home = temporaryHome(t)
  const spec = { ...model('future'), maxOutputTokens: 20, responsesFeatures: [] }
  const newer = release('2024.03.02.1', { ...provider('openai', '1.3.0', [spec]), tool: { min: 4 } })
  const npm = registry(initial)
  const catalog = new Catalog(home, publicKey, newer.index, newer.documents, () => {}, npm.request)
  await catalog.sync()
  assert.equal(catalog.info().issue, undefined)
  assert.equal(catalog.info().version, newer.index.version)
  const next = release('2024.03.03.1', { ...provider('openai', '1.3.1', [spec, { ...spec, id: 'later' }]), tool: { min: 4 } })
  for (const [k, v] of registry(next).packages) npm.packages.set(k, v)
  await catalog.sync()
  assert.deepEqual(catalog.info().providers.find(p => p.id === 'openai').changes.added, ['chatgpt-plan/later'])
})

test('release and runtime agree on valid catalog versions and numeric ordering', () => {
  assert.deepEqual(versionParts('2024.02.29.10'), [2024, 2, 29, 10])
  assert.equal(npmVersion('2024.02.29.10'), '2024.229.10')
  assert.equal(newer('2024.02.29.10', '2024.02.29.9'), true)
  assert.equal(newer('2024.02.29.10', '2024.02.29.10'), false)
  assert.equal(newer('2024.02.29.10', '2024.03.01.1'), false)
  for (const bad of ['2024.2.29.1', '2024.13.01.1', '2023.02.29.1', '2024.04.31.1',
    '2024.02.29.0', '2024.02.29.01', '2024.02.29.100000000']) {
    assert.throws(() => versionParts(bad), bad)
    assert.throws(() => npmVersion(bad), bad)
  }
})

test('tool ranges start at one, have an optional inclusive ceiling and allow future releases', () => {
  assert.equal(compatible({ min: 1 }, 0), false)
  assert.equal(compatible({ min: 1 }, 1), true)
  assert.equal(compatible({ min: 1 }, 100), true)
  assert.equal(compatible({ min: 2, max: 3 }, 1), false)
  assert.equal(compatible({ min: 2, max: 3 }, 3), true)
  assert.equal(compatible({ min: 2, max: 3 }, 4), false)
  for (const tool of [{}, { min: 0 }, { min: 1.5 }, { min: 2, max: 1 }, { min: 1, max: null },
    { min: Number.MAX_SAFE_INTEGER + 1 }, { min: 1, max: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.throws(() => checkProvider({ ...provider(), tool }, 'openai'))
  }
})

test('schema and semantic checks reject unsupported shapes but allow model retirement', () => {
  const valid = provider()
  const [entry] = valid.entries
  const [item] = entry.models
  assert.doesNotThrow(() => checkProvider(provider('openai', '2.0.0', []), 'openai'))
  for (const version of ['1.0', '01.0.0', '1.0.0-beta', '1.0.0.0']) {
    assert.throws(() => checkProvider({ ...valid, version }, 'openai'))
  }
  for (const name of ['  ', 'hidden\ncontrol']) assert.throws(() => checkProvider({ ...valid, name }, 'openai'))
  assert.throws(() => checkProvider(valid, 'other'))
  assert.throws(() => checkProvider(provider('index'), 'index'))
  for (const entries of [
    [], [entry, entry], [entry, { ...entry, id: 'duplicate-binding' }], [{ ...entry, id: 'wrong-plan' }],
    [{ ...entry, protocol: 'unknown' }],
    [{ ...entry, binding: { kind: 'native', providerId: 'openvulcan-chatgpt' } }],
    [{ ...entry, models: [item, item] }],
  ]) assert.throws(() => checkProvider({ ...valid, entries }, 'openai'))
  for (const invalid of [
    { unsupported: true }, { name: '  ' }, { id: '../unsafe' }, { input: ['image'] }, { input: ['text', 'text'] },
    { reasoningEfforts: ['invalid'] }, { contextWindow: 0 }, { contextWindow: item.maxContextWindow + 1 },
  ]) assert.throws(() => checkProvider(provider('openai', '1.0.0', [{ ...item, ...invalid }]), 'openai'))
})

test('image catalogs require level two while chat-only catalogs remain readable at both levels', () => {
  const legacy = provider()
  const media = withImages()
  assert.equal(compatible(legacy.tool, 1), true)
  assert.equal(compatible(legacy.tool), true)
  assert.equal(compatible(media.tool, 1), false)
  assert.equal(compatible(media.tool, 2), true)
  assert.deepEqual(readProvider(legacy), legacy)
  assert.deepEqual(readProvider(media), media)
  assert.throws(() => readProvider({ ...legacy, tool: { min: 1, max: 1 } }))
  const generate = { ...image(), actions: ['generate'], maxImages: 0, mask: false, markup: false }
  delete generate.complexity
  for (const allowed of [withImages([]), withImages([generate]), withImages([{ ...image(), actions: ['edit'] }])]) {
    checkProvider(allowed, 'openai')
    assert.deepEqual(readProvider(allowed), allowed)
  }
})

test('publication and runtime reject untrusted image parameters and chat/media overlap', () => {
  const valid = withImages()
  const { images } = valid
  const cases = [
    { ...valid, tool: { min: 1 } },
    { ...provider('other'), tool: valid.tool, images },
    provider('openai', '1.0.0', [model(image().id)]),
    { ...valid, images: null },
    ...[
      { protocol: 'openai-responses.v1' }, { endpoint: 'https://example.invalid/' },
      { binding: { ...images.binding, kind: 'plugin' } }, { binding: { ...images.binding, providerId: 'other' } },
      { binding: { ...images.binding, apiKey: 'forbidden' } }, { models: [image(), image()] },
    ].map(fields => ({ ...valid, images: { ...images, ...fields } })),
    ...[
      { id: 'chat-model' }, { id: 'gpt-image-../test' }, { name: ' ' }, { extra_body: {} },
      { actions: [] }, { actions: ['edit', 'edit'] }, { actions: ['upload'] }, { actions: ['generate'] },
      { maxImages: 0 }, { maxImages: 17 }, { maxImages: 1.5 }, { mask: 1 }, { markup: null },
      { quality: [] }, { quality: ['other'] }, { quality: ['high', 'high'] }, { formats: ['svg'] },
      { formats: ['gif'] }, { formats: ['png', 'png'] }, { complexity: ['auto'] }, { complexity: [] },
    ].map(fields => withImages([{ ...image(), ...fields }])),
  ]
  for (const invalid of cases) {
    assert.throws(() => checkProvider(invalid, invalid.provider), encode(invalid))
    assert.throws(() => readProvider(invalid), encode(invalid))
  }
})

test('image prices require a supported catalog, a real date, numeric rates and an explicit model binding', () => {
  const rate = { asOf: '2026-01-02', unit: 'usd-per-million-tokens', textInput: 1.25, imageInput: 0, imageOutput: 9 }
  function priced(fields = {}, price = 'standard') {
    const data = withImages([{ ...image(), price }, image('gpt-image-unpriced')])
    data.tool.min = 3
    data.images.prices = { standard: { ...rate, ...fields } }
    return data
  }
  const valid = priced()
  checkProvider(valid, 'openai')
  assert.deepEqual(readProvider(valid), valid)
  assert.equal(compatible(valid.tool, 2), false)
  assert.deepEqual(changes(valid, priced({ textInput: 1.255 })).changed, ['images/gpt-image-test'])
  for (const source of [
    { ...valid, tool: { min: 2 } }, priced({}, 'unknown'), priced({}, 'constructor'),
    priced({ asOf: '2026-02-30' }), priced({ unit: 'USD' }), priced({ source: 'https://example.invalid' }),
    priced({ imageInput: -1 }), priced({ textInput: 1.2345 }), priced({ imageOutput: null }),
    priced({ textInput: '5' }), priced({ imageOutput: Number.MAX_SAFE_INTEGER }),
    { ...valid, images: { ...valid.images, prices: {} } },
    { ...valid, images: { ...valid.images, prices: { standard: rate, unused: rate } } },
  ]) {
    assert.throws(() => checkProvider(source, 'openai'))
    assert.throws(() => readProvider(source))
  }
})

test('image model additions, capability changes and removals stay separate from chat changes', () => {
  const before = withImages([image(), image('gpt-image-previous')])
  const after = withImages([{ ...image(), markup: false }, image('gpt-image-next')])
  assert.deepEqual(changes(before, after), {
    added: ['images/gpt-image-next'], removed: ['images/gpt-image-previous'], changed: ['images/gpt-image-test'],
  })
  assert.deepEqual(changes(after, provider()).removed, ['images/gpt-image-test', 'images/gpt-image-next'])
})

test('a media upgrade restores from cache and rejects older signed releases and newer level-one-only data', async t => {
  const home = temporaryHome(t)
  const media = withImages()
  const current = release('2024.03.01.1', media)
  const npm = registry(current)
  const open = request => new Catalog(home, publicKey, initial.index, initial.documents, undefined, request)
  const catalog = open(npm.request)
  await catalog.sync()
  assert.equal(catalog.info().issue, undefined)
  assert.deepEqual(catalog.provider('openai'), media)
  assert.deepEqual(catalog.info().providers.find(item => item.id === 'openai').changes.added, ['images/gpt-image-test'])
  await assert.rejects(catalog.importSnapshot('openai', { index: initial.index, document: initial.documents.openai }))
  const downgraded = release('2024.03.01.2', { ...provider('openai', '1.2.0'), tool: { min: 1, max: 1 } })
  const oldOnly = registry(downgraded)
  const restarted = open(oldOnly.request)
  await restarted.sync()
  assert.deepEqual(oldOnly.calls, [latest])
  assert.equal(restarted.info().version, downgraded.index.version)
  assert.deepEqual(restarted.provider('openai'), media)
  const offline = open(oldOnly.request)
  await offline.restore()
  assert.equal(offline.info().issue, undefined)
  assert.deepEqual(offline.provider('openai'), media)
})

test('source collection normalizes Windows line endings and rejects duplicate bindings', t => {
  const root = temporaryHome(t)
  mkdirSync(join(root, 'providers'))
  assert.throws(() => sources(root))
  writeFileSync(join(root, 'providers', 'openai.json'), initial.documents.openai.replaceAll('\n', '\r\n'))
  assert.deepEqual(sources(root), initial.files)
  const duplicate = provider('other')
  duplicate.entries[0].binding = provider().entries[0].binding
  writeFileSync(join(root, 'providers', 'other.json'), encode(duplicate))
  assert.throws(() => sources(root))
})

test('the signature binds the index and each digest covers the exact provider bytes', () => {
  const { index, documents, files } = initial
  const foreign = generateKeyPairSync('ed25519')
  const tampered = { ...index, version: '2024.03.01.1' }
  assert.throws(() => checkIndex(index, files, foreign.publicKey))
  assert.throws(() => checkIndex(tampered, files, keys.publicKey))
  assert.throws(() => validateIndex(tampered, publicKey))
  const altered = documents.openai + ' '
  assert.throws(() => checkIndex(index, new Map([['openai', Buffer.from(altered)]]), keys.publicKey))
  assert.throws(() => validateProvider('openai', index.providers.openai, altered))
})

test('even signed rollbacks, disappearing providers and overwritten versions are rejected', () => {
  const prior = release('2024.02.29.10', provider('openai', '1.0.10'), provider('other'))
  const next = (version, item) => release(version, item, provider('other')).index
  const unchanged = provider('openai', '1.0.10')
  checkUpgrade(prior.index, prior.index)
  checkUpgrade(prior.index, next('2024.03.01.1', unchanged))
  for (const index of [
    next('2024.02.29.9', unchanged),
    next('2024.02.29.10', provider('openai', '1.0.11')),
    next('2024.03.01.1', provider('openai', '1.0.9')),
    next('2024.03.01.1', provider('openai', '1.0.10', [])),
    release('2024.03.01.1', unchanged).index,
  ]) assert.throws(() => checkUpgrade(prior.index, index))
})

test('provider retirement ignores obsolete cache files and still validates unrelated providers', async t => {
  const root = temporaryHome(t)
  const old = release('2026.12.27.1', provider(), provider('nodeai'), provider('other'))
  const next = release('2026.12.27.2', provider(), provider('other'))
  checkUpgrade(old.index, next.index)
  assert.throws(() => checkUpgrade(old.index, release(next.index.version, provider()).index))
  assert.throws(() => validateIndex(release('2026.12.27.3', provider(), provider('nodeai')).index, publicKey))
  const legacy = new Catalog(root, publicKey, old.index, {}, undefined, registry(next).request)
  for (const id of ['nodeai', 'other']) await legacy.importSnapshot(id, { index: old.index, document: old.documents[id] })
  await legacy.sync(undefined, true)
  assert.equal(legacy.provider('nodeai'), undefined)
  const current = new Catalog(root, publicKey, next.index, next.documents)
  await current.restore()
  assert.equal(current.info().issue, undefined)
  assert.equal(current.provider('nodeai'), undefined)
  assert(current.provider('other'))
  await assert.rejects(current.importSnapshot('nodeai', { index: old.index, document: old.documents.nodeai }))
})

test('published npm metadata and JSON snapshots both install independently and restore offline', async t => {
  const root = temporaryHome(t)
  const extra = provider('example-api')
  const next = release('2024.03.01.1', provider(), extra)
  mkdirSync(join(root, 'providers'))
  for (const [id, file] of next.files) writeFileSync(join(root, 'providers', id + '.json'), file)
  writeFileSync(join(root, 'release.pub'), publicKey)
  writeFileSync(join(root, 'index.json'), encode(next.index))
  mkdirSync(join(root, 'src'))
  for (const file of ['LICENSE', 'src/cli.mjs', 'src/runtime.ts']) {
    copyFileSync(new URL('../' + file, import.meta.url), join(root, file))
  }
  execFileSync(process.execPath, [releaseCli, 'build'], { cwd: root })
  const dir = join(root, 'dist', 'v' + next.index.version)
  const read = file => JSON.parse(readFileSync(join(dir, file), 'utf8'))
  const npm = registry(next)
  npm.packages.clear()
  const url = endpoint(extra.provider, extra.version)
  const primary = read('models/package.json')
  assert.equal(primary.name, 'openvulcan-models')
  assert.deepEqual(read('compat/package.json'), { ...primary, name: '@openvulcan/models' })
  npm.packages.set(latest, primary)
  npm.packages.set(url, read('models-example-api/package.json'))
  const catalog = new Catalog(root, publicKey, initial.index, initial.documents, undefined, npm.request)
  await Promise.all([catalog.sync(), catalog.sync(extra.provider)])
  assert.equal(catalog.info().issue, undefined)
  assert.deepEqual(npm.calls, [latest, latest, url])
  assert.deepEqual(catalog.provider(extra.provider), extra)
  assert.deepEqual(catalog.provider('openai'), provider())

  const snapshot = read(extra.provider + '-' + extra.version + '.json')
  const offlineHome = temporaryHome(t)
  const offline = new Catalog(offlineHome, publicKey, initial.index, {}, undefined, npm.request)
  await assert.rejects(offline.importSnapshot('openai', snapshot))
  await assert.rejects(offline.importSnapshot(extra.provider, { ...snapshot, document: snapshot.document + ' ' }))
  assert.equal(offline.info().version, initial.index.version)
  assert.equal(offline.provider(extra.provider), undefined)
  await offline.importSnapshot(extra.provider, snapshot)
  const restarted = new Catalog(offlineHome, publicKey, initial.index, {}, undefined, npm.request)
  await restarted.restore()
  assert.equal(restarted.info().issue, undefined)
  assert.equal(restarted.info().version, next.index.version)
  assert.deepEqual(restarted.provider(extra.provider), extra)
  assert.equal(restarted.provider('openai'), undefined)
  assert.deepEqual(npm.calls, [latest, latest, url])
  const listing = JSON.parse(execFileSync(process.execPath, [join(dir, 'models', 'cli.mjs'), 'list'], {
    cwd: root, env: { ...process.env, DSH_HOME: offlineHome },
  }))
  assert.deepEqual(listing.providers.find(item => item.id === extra.provider).installed, extra)
})

test('download pins a verified snapshot without installing it and rejects mismatched packages', async t => {
  const extra = provider('other')
  const next = release('2024.03.01.1', provider(), extra)
  const npm = registry(next)
  const catalog = new Catalog(temporaryHome(t), publicKey, next.index, {}, undefined, npm.request)
  await assert.rejects(catalog.download('unknown'))
  assert.deepEqual(npm.calls, [])
  const url = endpoint(extra.provider, extra.version)
  const pack = npm.packages.get(url)
  const snapshot = await catalog.download(extra.provider)
  assert.deepEqual(snapshot, { index: next.index, document: next.documents.other })
  assert.deepEqual(npm.calls, [url])
  for (const mismatch of [{ name: 'wrong' }, { version: '1.0.1' }, { openvulcanProvider: next.documents.openai }]) {
    npm.packages.set(url, { ...pack, ...mismatch })
    await assert.rejects(catalog.download(extra.provider))
  }
  assert.equal(catalog.provider(extra.provider), undefined)
})

test('a damaged cached snapshot cannot advance the index or displace a verified previous version', async t => {
  const root = temporaryHome(t)
  const working = provider('openai', '1.0.9')
  const prior = release('2024.03.01.1', working)
  const next = release('2024.03.01.2', provider('openai', '1.0.10', []))
  const npm = registry(next)
  const open = () => new Catalog(root, publicKey, initial.index, initial.documents, undefined, npm.request)
  const catalog = open()
  await catalog.importSnapshot('openai', { index: prior.index, document: prior.documents.openai })
  await catalog.importSnapshot('openai', { index: next.index, document: next.documents.openai })
  const path = join(root, 'cache', 'openvulcan', 'models', 'v' + toolVersion, 'openai-1.0.10.json')
  const snapshot = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, encode({ ...snapshot, document: snapshot.document + ' ' }))
  const restarted = open()
  await restarted.restore()
  assert.equal(restarted.info().issue, 'invalid')
  assert.equal(restarted.info().version, prior.index.version)
  assert.deepEqual(restarted.provider('openai'), working)
  assert.deepEqual(npm.calls, [])
})

test('check only updates the index, sync updates installed models, and retirement survives restart', async t => {
  const root = temporaryHome(t)
  const prior = release('2024.03.01.1', provider('openai', '1.0.0', [model('first'), model('retired')]))
  const updated = provider('openai', '1.1.0', [{ ...model('first'), contextWindow: 150 }, model('new')])
  const next = release('2024.03.01.2', updated, provider('other'))
  const npm = registry(next)
  let notifications = 0
  const catalog = new Catalog(root, publicKey, prior.index, prior.documents, () => notifications++, npm.request)
  await catalog.sync(undefined, true)
  assert.equal(catalog.info().version, next.index.version)
  assert.equal(catalog.provider('openai').version, '1.0.0')
  assert.deepEqual(npm.calls, [latest])
  assert.equal(notifications, 0)
  await catalog.sync()
  assert.equal(catalog.info().issue, undefined)
  assert.deepEqual(catalog.provider('openai'), updated)
  assert.equal(catalog.provider('other'), undefined)
  assert.deepEqual(npm.calls, [latest, latest, endpoint('openai', updated.version)])
  assert.deepEqual(catalog.info().providers.find(item => item.id === 'openai').changes, {
    added: ['chatgpt-plan/new'], removed: ['chatgpt-plan/retired'], changed: ['chatgpt-plan/first'],
  })
  await catalog.sync()
  assert.equal(notifications, 1)
  assert.equal(npm.calls.length, 4)
  const restarted = new Catalog(root, publicKey, prior.index, prior.documents, undefined, npm.request)
  await restarted.restore()
  assert.equal(restarted.info().issue, undefined)
  assert.deepEqual(restarted.provider('openai'), updated)
  await assert.rejects(restarted.importSnapshot('openai', { index: prior.index, document: prior.documents.openai }))
  assert.deepEqual(restarted.provider('openai'), updated)
})

test('missing public catalog, denied access and connectivity failures are distinct and recover on refresh', async t => {
  const npm = registry(initial)
  let status
  const request = async (...args) => {
    if (status === 0) throw new TypeError('fetch failed')
    if (status) return new Response('registry error', { status })
    return npm.request(...args)
  }
  const catalog = new Catalog(temporaryHome(t), publicKey, initial.index, initial.documents, undefined, request)
  for (const [code, issue] of [[404, 'catalogMissing'], [403, 'registryDenied'], [401, 'registryDenied'],
    [503, 'offline'], [0, 'offline'], [undefined, undefined]]) {
    status = code
    await catalog.sync()
    assert.equal(catalog.info().issue, issue)
    assert.deepEqual(catalog.provider('openai'), provider())
  }
})

test('bad npm signatures, digests, package versions and missing provider packages preserve the last trusted models', async t => {
  const next = release('2024.03.01.1', provider('openai', '1.1.0', []))
  const url = endpoint('openai', '1.1.0')
  const npm = registry(next)
  const root = temporaryHome(t)
  const catalog = new Catalog(root, publicKey, initial.index, initial.documents, undefined, npm.request)
  const original = npm.packages.get(latest)
  const tampered = { ...next.index, version: '2024.03.02.1' }
  for (const pkg of [
    { ...original, version: npmVersion(tampered.version), openvulcanCatalog: JSON.stringify(tampered) },
    { ...original, version: '2024.301.2' },
  ]) {
    npm.packages.set(latest, pkg)
    await catalog.sync()
    assert.equal(catalog.info().issue, 'invalid')
    assert.equal(catalog.info().version, initial.index.version)
  }
  assert.deepEqual(npm.calls, [latest, latest])
  npm.packages.set(latest, original)
  const pack = npm.packages.get(url)
  npm.packages.set(url, { ...pack, openvulcanProvider: pack.openvulcanProvider + ' ' })
  await catalog.sync()
  assert.equal(catalog.info().issue, 'invalid')
  assert.deepEqual(catalog.provider('openai'), provider())
  npm.packages.delete(url)
  await catalog.sync()
  assert.equal(catalog.info().issue, 'providerMissing')
  assert.deepEqual(catalog.provider('openai'), provider())
  npm.packages.set(url, pack)
  await catalog.sync()
  assert.equal(catalog.info().issue, undefined)
  assert.deepEqual(catalog.provider('openai'), provider('openai', '1.1.0', []))
})

test('a newer incompatible provider stays discoverable without displacing a working cached release', async t => {
  const root = temporaryHome(t)
  const working = provider('openai', '1.1.0', [model('working')])
  const prior = release('2024.03.01.1', working)
  const future = { ...provider('openai', '2.0.0', []), tool: { min: toolVersion + 1 } }
  const next = release('2024.03.01.2', future)
  const npm = registry(next)
  const catalog = new Catalog(root, publicKey, initial.index, initial.documents, undefined, npm.request)
  await catalog.importSnapshot('openai', { index: prior.index, document: prior.documents.openai })
  await catalog.sync()
  assert.equal(catalog.info().issue, undefined)
  assert.equal(catalog.info().version, next.index.version)
  const item = catalog.info().providers.find(item => item.id === 'openai')
  assert.equal(item.compatible, false)
  assert.equal(item.descriptor.version, future.version)
  assert.deepEqual(item.installed, working)
  await catalog.sync('openai')
  assert.equal(catalog.info().issue, 'invalid')
  assert.deepEqual(npm.calls, [latest, latest])
  await assert.rejects(catalog.importSnapshot('openai', { index: next.index, document: next.documents.openai }))
  const restarted = new Catalog(root, publicKey, initial.index, initial.documents, undefined, npm.request)
  await restarted.restore()
  assert.equal(restarted.info().issue, undefined)
  assert.equal(restarted.info().version, next.index.version)
  assert.deepEqual(restarted.provider('openai'), working)
})

test('signed service models require explicit per-model protocols and cannot inject transport options', () => {
  const service = provider('commandcode')
  service.tool.min = 6
  service.entries[0].protocol = 'pi-ai.v1'
  service.entries[0].binding.kind = 'plugin'
  const models = service.entries[0].models = [
    { ...model('First/1'), api: 'anthropic-messages', maxOutputTokens: 20 },
    { ...model('second'), api: 'openai-completions' },
  ]
  checkProvider(service, service.provider)
  assert.deepEqual(readProvider(service), service)
  for (const patch of [{ api: undefined }, { api: 'unknown' }, { baseURL: 'https://example.org' },
    { headers: { secret: 'test' } }, { maxOutputTokens: 201 }, { responsesFeatures: [] }]) {
    const invalid = structuredClone(service)
    invalid.entries[0].models[0] = { ...models[0], ...patch }
    assert.throws(() => checkProvider(invalid, service.provider))
    assert.throws(() => readProvider(invalid))
  }
  service.tool.min--
  assert.throws(() => readProvider(service))
})

test('media permissions and billing stay scoped to the signed owner', () => {
  const source = { ...provider('minimax', '1.0.0', []), tool: { min: 6 } }
  const model = { id: 'example', name: 'Example', action: 'vision', billing: 'plan' }
  const route = { providerId: 'minimax-cn', models: [model] }
  source.media = [route]
  checkProvider(source, source.provider)
  assert.deepEqual(readProvider(source), source)
  for (const media of [[route, route], [{ ...route, providerId: 'openai' }],
    ...[{ billing: 'api' }, { action: 'transcribe' }, { url: 'https://example.org' }]
      .map(p => [{ ...route, models: [{ ...model, ...p }] }])]) {
    const invalid = { ...source, media }
    assert.throws(() => checkProvider(invalid, source.provider))
    assert.throws(() => readProvider(invalid))
  }
  assert.deepEqual(changes({ ...source, media: [] }, source).added, ['minimax-cn/media/vision/example'])
})

test('usage-only Tavily accepts just the usage endpoint and no extra request options', () => {
  const rule = { providerId: 'tavily', protocol: 'tavily.v1', path: '/usage', card: 'windows',
    bar: 'primary', refreshSeconds: 300 }
  const source = { ...provider('tavily'), tool: { min: 6 }, entries: [], usage: [rule] }
  checkProvider(source, source.provider)
  assert.deepEqual(readProvider(source), source)
  for (const patch of [{ path: '/billing' }, { path: '/usage?token=x' }, { providerId: 'open-design' },
    { method: 'POST' }]) {
    const invalid = { ...source, usage: [{ ...rule, ...patch }] }
    assert.throws(() => checkProvider(invalid, source.provider))
    assert.throws(() => readProvider(invalid))
  }
})

test('Tavily signed web routes require level seven and exact provider, action and billing', () => {
  const usage = [{ providerId: 'tavily', protocol: 'tavily.v1', path: '/usage', card: 'windows',
    bar: 'primary', refreshSeconds: 300 }]
  const search = { id: 'search', action: 'search', name: 'Search', billing: 'api' }
  const fetch = { id: 'extract', action: 'fetch', name: 'Extract', billing: 'api' }
  const route = { providerId: 'tavily', models: [search, fetch] }
  const source = { ...provider('tavily'), entries: [], tool: { min: 7 }, usage, media: [route] }
  checkProvider(source, source.provider)
  assert.deepEqual(readProvider(source), source)
  assert.equal(compatible(source.tool, 6), false)
  for (const change of [{ tool: { min: 6 } }, { media: [{ ...route, providerId: 'minimax' }] },
    ...[ { action: 'fetch' }, { billing: 'plan' }, { id: 'other' }, { path: '/admin' } ]
      .map(patch => ({ media: [{ ...route, models: [{ ...search, ...patch }] }] }))]) {
    const invalid = { ...source, ...change }
    assert.throws(() => checkProvider(invalid, source.provider))
    assert.throws(() => readProvider(invalid))
  }
})

test('Model Studio keeps dedicated models separate from chat and fixes operations and protocols', () => {
  const id = 'modelstudio'
  const chat = { ...model('chat'), api: 'openai-completions' }
  const entry = { id, protocol: 'pi-ai.v1', binding: { kind: 'plugin', providerId: id }, models: [chat] }
  const shape = { id: 'Tripo/Tripo-P1.0', name: 'Shape', action: 'model_3d', billing: 'api' }
  const vector = { kind: 'embedding', id: 'text-embedding-v4', name: 'Vector' }
  const route = { providerId: id, models: [shape] }
  const doc = { ...provider(id), tool: { min: 11 }, entries: [entry], media: [route], utilities: [vector] }
  checkProvider(doc, id)
  assert.deepEqual(readProvider(doc), doc)
  const empty = { ...doc, utilities: [] }
  const key = 'utilities/embedding/' + vector.id
  assert.deepEqual(changes(empty, doc), { added: [key], removed: [], changed: [] })
  assert.deepEqual(changes(doc, empty).removed, [key])
  assert.deepEqual(changes(doc, { ...doc, utilities: [{ ...vector, name: 'New' }] }).changed, [key])
  for (const change of [
    { tool: { min: 10 } }, { media: [{ ...route, providerId: 'qwen' }] },
    { utilities: [vector, vector] }, { entries: [{ ...entry, binding: { kind: 'native', providerId: id } }] },
    { entries: [{ ...entry, models: [{ ...chat, id: vector.id }] }] },
    ...[{ billing: 'plan' }, { action: 'music_gen' }, { action: [shape.action] }, { id: 'Tripo/other' }, { path: '/override' }]
      .map(patch => ({ media: [{ ...route, models: [{ ...shape, ...patch }] }] })),
    ...[{ kind: 'rerank' }, { kind: [vector.kind] }, { id: 'unknown' }, { url: 'https://example.com' }]
      .map(patch => ({ utilities: [{ ...vector, ...patch }] })),
  ]) {
    assert.throws(() => checkProvider({ ...doc, ...change }, id))
    assert.throws(() => readProvider({ ...doc, ...change }))
  }
  const foreign = { ...provider('other'), utilities: [vector] }
  assert.throws(() => readProvider(foreign))
})

test('Token Rhythm uses its own chat gateway and fixed API media adapters only', () => {
  const id = 'tokenrhythm'
  const chat = { ...model('chat'), api: 'openai-completions' }
  const entry = { id, protocol: 'pi-ai.v1', binding: { kind: 'plugin', providerId: id }, models: [chat] }
  const video = { id: 'happywan', name: 'Video', action: 'video_gen', billing: 'api' }
  const route = { providerId: id, models: [video] }
  const doc = { ...provider(id), tool: { min: 10 }, entries: [entry], media: [route] }
  checkProvider(doc, id)
  assert.deepEqual(readProvider(doc), doc)
  for (const change of [
    { tool: { min: 9 } }, { media: [{ ...route, providerId: 'qwen' }] },
    { entries: [{ ...entry, binding: { kind: 'native', providerId: id } }] },
    { entries: [{ ...entry, models: [{ ...chat, api: 'anthropic-messages' }] }] },
    ...[{ billing: 'plan' }, { action: 'image_gen' }, { id: 'other' }, { path: 'override' }]
      .map(patch => ({ media: [{ ...route, models: [{ ...video, ...patch }] }] })),
  ]) {
    assert.throws(() => checkProvider({ ...doc, ...change }, id))
    assert.throws(() => readProvider({ ...doc, ...change }))
  }
})

test('Token Plan media requires its native service, confirmed plan tier, action and tool level', () => {
  const doc = provider('qwen')
  doc.tool.min = 9
  const service = 'qwen-token-plan-cn'
  const entry = { id: service, protocol: 'pi-ai.v1', binding: { kind: 'native', providerId: service }, models: [] }
  doc.entries = [entry]
  const image = { action: 'image_gen', billing: 'plan', id: 'qwen-image-2.0', name: 'Image' }
  const route = { providerId: service, models: [image] }
  doc.media = [route]
  checkProvider(doc, doc.provider)
  assert.deepEqual(readProvider(doc), doc)
  const personal = 'qwen-token-plan-individual'
  for (const change of [
    { tool: { min: 8 } }, { media: [{ ...route, providerId: 'qwen-token-plan' }] },
    { entries: [{ ...entry, binding: { kind: 'plugin', providerId: service } }] },
    { entries: [{ ...entry, binding: { kind: 'native', providerId: personal } }], media: [{ ...route, providerId: personal }] },
    ...[{ billing: 'api' }, { action: 'video_gen' }, { id: 'unverified' }, { path: 'override' }]
      .map(patch => ({ media: [{ ...route, models: [{ ...image, ...patch }] }] })),
  ]) {
    const invalid = { ...doc, ...change }
    assert.throws(() => checkProvider(invalid, doc.provider))
    assert.throws(() => readProvider(invalid))
  }
})

test('Step audio enforces the signed service, region, minimum tool and billing', () => {
  const service = provider('stepfun')
  service.tool.min = 8
  const entry = service.entries[0]
  entry.protocol = 'pi-ai.v1'
  entry.binding = { kind: 'plugin', providerId: 'stepfun-plan-cn' }
  entry.models = [{ ...model('Example'), api: 'openai-completions' }]
  const audio = { action: 'audio_read', billing: 'plan', id: 'stepaudio-2.5-chat', name: 'Chat' }
  const route = { providerId: entry.binding.providerId, models: [audio] }
  service.media = [route]
  checkProvider(service, service.provider)
  assert.deepEqual(readProvider(service), service)
  const plan = { ...service, tool: { min: 12 }, media: [{ ...route, models: [{ ...audio, id: 'stepaudio-3-chat' }] }] }
  checkProvider(plan, plan.provider)
  assert.deepEqual(readProvider(plan), plan)
  assert(!compatible(plan.tool, 11))
  for (const change of [{ tool: { min: 7 } }, { media: [{ ...route, providerId: 'stepfun-cn' }] },
    ...[{ billing: 'api' }, { action: 'speech' }, { id: 'stepaudio-3-chat' }, { path: '/untrusted' }]
      .map(patch => ({ media: [{ ...route, models: [{ ...audio, ...patch }] }] }))]) {
    const invalid = { ...service, ...change }
    assert.throws(() => checkProvider(invalid, service.provider))
    assert.throws(() => readProvider(invalid))
  }
})

test('OpenDesign gates signed mixed-protocol chat and typed media on entitlement-aware readers', () => {
  const id = 'open-design'
  const chat = { ...model('claude-example'), api: 'anthropic-messages' }
  const entry = { id, protocol: 'pi-ai.v1', binding: { kind: 'plugin', providerId: id }, models: [chat] }
  const design = { resolutions: ['480p'], ratios: ['16:9'], duration: [2, 5], promotion: 'happywan' }
  const video = { id: 'happywan', name: 'Video', action: 'video_gen', billing: 'api', design }
  const route = { providerId: id, models: [video] }
  const doc = { ...provider(id), tool: { min: 13 }, entries: [entry], media: [route] }
  checkProvider(doc, id)
  assert.deepEqual(readProvider(doc), doc)
  for (const patch of [
    { tool: { min: 12 } },
    { entries: [{ ...entry, models: [{ ...chat, api: 'openai-completions' }] }] },
    { entries: [{ ...entry, models: [{ ...chat, id: 'gpt-example' }] }] },
    { media: [{ ...route, providerId: 'open-design-account' }] },
    ...[{ path: 'other' }, { design: undefined }, { action: 'image_gen' },
      ...[{ resolutions: ['1K'] }, { ratios: ['anything'] }, { duration: [5, 2] }, { promotion: 'image' },
        { url: 'https://example.invalid' }].map(p => ({ design: { ...design, ...p } }))]
      .map(p => ({ media: [{ ...route, models: [{ ...video, ...p }] }] })),
  ]) {
    assert.throws(() => checkProvider({ ...doc, ...patch }, id))
    assert.throws(() => readProvider({ ...doc, ...patch }))
  }
})

test('API 14 validates provider-neutral input evidence, route retests and thinking policies', () => {
  const api = 'openai-completions'
  const check = { api, tested: '2026-11-01', format: 'wav', method: 'spoken-challenge', status: 'upstream_error', http: 400 }
  const pass = { api, tested: '2026-11-02', format: 'wav', method: check.method, status: 'passed' }
  const audio = { kind: 'audio', formats: ['wav', 'mp3'], checks: [check] }
  const entry = { id: 'api', protocol: 'pi-ai.v1', binding: { kind: 'plugin', providerId: 'example' } }
  const doc = { ...provider('example'), tool: { min: 14 }, entries: [{ ...entry, models: [
    { ...model('example-a'), api, capabilities: { inputs: [audio] } },
    { ...model('example-b'), api: 'anthropic-messages', capabilities: { thinking: 'adaptive' } },
  ] }] }
  checkProvider(doc, doc.provider)
  assert.deepEqual(readProvider(doc), doc)
  assert(!compatible(doc.tool, 13))
  const sample = doc.entries[0].models.find(m => m.api === api)
  assert.equal(inputEvidence(sample, 'audio').failed.http, 400)
  audio.checks.push({ ...pass, api: 'openai-responses' }, { ...pass, format: 'mp3' })
  assert.equal(inputEvidence(sample, 'audio').verified, false)
  const previous = structuredClone(doc)
  audio.checks.unshift(pass)
  assert(inputEvidence(sample, 'audio').verified)
  assert.deepEqual(changes(previous, doc).changed, ['api/example-a'])
  for (const invalid of [
    { tool: { min: 13 } },
    ...[{ thinking: 'adaptive' }, { inputs: [] }, { inputs: [audio, audio] }, { path: '/api' },
      ...[{ formats: ['mp4'] }, { kind: 'image', formats: ['png'], checks: undefined }, { checks: [pass, pass] },
        ...[{ api: 'unknown' }, { format: 'pdf' }, { tested: '2026-02-30' }, { http: 400 }, { method: 'a/b' },
          { status: 'upstream_error' }, { status: 'unknown' }, { url: 'https://example.invalid' }]
          .map(patch => ({ checks: [{ ...pass, ...patch }] }))].map(patch => ({ inputs: [{ ...audio, ...patch }] }))]
      .map(capabilities => ({ entries: [{ ...entry, models: [{ ...sample, capabilities }] }] })),
  ]) {
    const data = { ...doc, ...invalid }
    assert.throws(() => checkProvider(data, doc.provider))
    assert.throws(() => readProvider(data))
  }
})

test('API 14 generation and plan metadata validate on a second provider without changing its route', () => {
  const id = 'minimax'
  const limit = { plans: ['Team'], resolution: '720p', seconds: 10 }
  const offer = { id: 'trial', limits: [limit] }
  const credits = { shared: true, base: 'Standard', baseOnly: ['Free'], overflow: 'premium', premiumDirect: [] }
  const generation = { resolutions: ['720p'], ratios: ['16:9'], duration: [3, 6], offer: offer.id, firstFrame: 'advertised' }
  const video = { id: 'example', name: 'Example', action: 'video_gen', billing: 'api', generation }
  const route = { providerId: id, models: [video] }
  const doc = { ...provider(id, '1.0.0', []), tool: { min: 14 }, media: [route], plans: { credits, offers: [offer] } }
  checkProvider(doc, id)
  assert.deepEqual(readProvider(doc), doc)
  const before = structuredClone(doc)
  limit.seconds = 12
  assert(changes(before, doc).changed.includes('plans'))
  for (const patch of [
    { tool: { min: 13 } }, { plans: undefined }, { plans: { offers: [offer, offer] } },
    { plans: { offers: [offer], credits: { ...credits, url: 'https://example.invalid' } } },
    ...[{ plans: ['Free', 'Free'] }, { seconds: -1 }, { resolution: '2K' }, { headers: {} }]
      .map(p => ({ plans: { offers: [{ ...offer, limits: [{ ...limit, ...p }] }] } })),
    ...[{ offer: 'missing' }, { duration: [10, 1] }, { firstFrame: true }, { endpoint: 'other' }]
      .map(p => ({ media: [{ ...route, models: [{ ...video, generation: { ...generation, ...p } }] }] })),
  ]) {
    assert.throws(() => checkProvider({ ...doc, ...patch }, id))
    assert.throws(() => readProvider({ ...doc, ...patch }))
  }
})
