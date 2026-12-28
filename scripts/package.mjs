import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import { npmVersion, packageName, compatibilityName, providerPackage, validateIndex, validateProvider, compatible } from '../src/runtime.ts'
import { encode } from './release.mjs'

export function build(root, index, files) {
  const dir = join(root, 'dist', 'v' + index.version)
  mkdirSync(dir, { recursive: true })
  const key = readFileSync(join(root, 'release.pub'), 'utf8')
  validateIndex(index, key)
  function pack(folder, fields, data) {
    const target = join(dir, folder)
    mkdirSync(target, { recursive: true })
    const manifest = { ...fields, type: 'module', license: 'MIT', publishConfig: { access: 'public' },
      files: Object.keys(data) }
    for (const [name, bytes] of Object.entries(data)) writeFileSync(join(target, name), bytes)
    writeFileSync(join(target, 'LICENSE'), readFileSync(join(root, 'LICENSE')))
    writeFileSync(join(target, 'package.json'), encode(manifest))
  }
  for (const [id, bytes] of files) {
    const meta = index.providers[id]
    const document = bytes.toString('utf8')
    if (compatible(meta.tool)) validateProvider(id, meta, document)
    writeFileSync(join(dir, id + '-' + meta.version + '.json'), encode({ index, document }))
    pack('models-' + id, {
      name: providerPackage(id), version: meta.version, description: meta.name + ' data plugin for OpenVulcan',
      openvulcanProvider: document,
    }, { [id + '.json']: bytes })
  }
  const catalog = {
    name: packageName, version: npmVersion(index.version), description: 'Signed OpenVulcan model catalog and updater',
    engines: { node: '>=24' }, bin: { 'openvulcan-models': 'cli.mjs' }, openvulcanCatalog: JSON.stringify(index),
  }
  const data = {
    'index.json': encode(index), 'release.pub': key, 'cli.mjs': readFileSync(join(root, 'src/cli.mjs')),
    'defaults.json': encode([...files].filter(([id, bytes]) =>
      id === 'openai' || JSON.parse(bytes.toString('utf8')).usage?.length).map(([id]) => id)),
    'runtime.mjs': stripTypeScriptTypes(readFileSync(join(root, 'src/runtime.ts'), 'utf8')),
  }
  pack('models', catalog, data)
  pack('compat', { ...catalog, name: compatibilityName }, data)
}
