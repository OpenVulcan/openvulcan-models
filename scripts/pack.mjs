import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validateIndex, validateProvider, compatible, npmVersion, packageName } from '../src/runtime.ts'

const index = validateIndex(JSON.parse(readFileSync('index.json')), readFileSync('release.pub', 'utf8'))
const folder = resolve('dist', 'v' + index.version)
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
  { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })

for (const id of [...Object.keys(index.providers), undefined]) {
  const name = id ? packageName + '-' + id : packageName
  const location = './' + name.split('/')[1]
  const manifest = JSON.parse(readFileSync(resolve(folder, location, 'package.json')))
  const version = id ? index.providers[id].version : npmVersion(index.version)
  if (manifest.name !== name || manifest.version !== version) throw new Error('Package identity mismatch.')
  if (id) {
    const meta = index.providers[id]
    if (compatible(meta.tool)) validateProvider(id, meta, manifest.openvulcanProvider)
  } else if (manifest.openvulcanCatalog !== JSON.stringify(index)) throw new Error('Catalog mismatch.')
  const [pkg] = JSON.parse(npm('pack', location, '--json', '--ignore-scripts'))
  if (pkg.name !== name || pkg.version !== version) throw new Error('Packed identity mismatch.')
  console.log(pkg.filename, pkg.integrity)
}
