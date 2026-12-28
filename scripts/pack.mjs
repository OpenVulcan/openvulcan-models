import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validateIndex, validateProvider, compatible, npmVersion, packageName, compatibilityName, providerPackage } from '../src/runtime.ts'

const index = validateIndex(JSON.parse(readFileSync('index.json')), readFileSync('release.pub', 'utf8'))
const folder = resolve('dist', 'v' + index.version)
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
  { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })

const packages = Object.keys(index.providers).map(id => ({ id, name: providerPackage(id), location: './models-' + id }))
packages.push({ name: packageName, location: './models' }, { name: compatibilityName, location: './compat' })
for (const { id, name, location } of packages) {
  const manifest = JSON.parse(readFileSync(resolve(folder, location, 'package.json')))
  const version = id ? index.providers[id].version : npmVersion(index.version)
  if (manifest.name !== name || manifest.version !== version) throw new Error('Package identity mismatch.')
  if (id) {
    const meta = index.providers[id]
    if (compatible(meta.tool)) validateProvider(id, meta, manifest.openvulcanProvider)
  } else if (manifest.openvulcanCatalog !== JSON.stringify(index)) throw new Error('Catalog mismatch.')
  // npm flattens @openvulcan/models and openvulcan-models to the same filename.
  // 两个包的归档同名，分目录存放以免互相覆盖。
  const destination = name === compatibilityName ? './compat' : '.'
  const [pkg] = JSON.parse(npm('pack', location, '--json', '--ignore-scripts', '--pack-destination', destination))
  if (pkg.name !== name || pkg.version !== version) throw new Error('Packed identity mismatch.')
  console.log(name, destination + '/' + pkg.filename, pkg.integrity)
}
