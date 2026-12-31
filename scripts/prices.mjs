import { createPrivateKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import { checkMedia, verifyMedia, checkPrices, pricePackage, verifyPrices } from '../src/pricing.ts'
import { npmVersion } from '../src/runtime.ts'
import { encode, newer } from './release.mjs'

const command = process.argv[2]
const key = readFileSync('release.pub','utf8')
const file = 'pricing/signature.json'
const mediaFile = 'pricing/media/signature.json'
const media = JSON.parse(readFileSync('pricing/media/catalog.json','utf8'))
const prices = JSON.parse(readFileSync('pricing/catalog.json','utf8'))
if (command === 'sign') {
  const version = process.argv[3]
  if (existsSync(file) && !newer(version, JSON.parse(readFileSync(file)).version)) throw new Error('Increase the pricing version.')
  const meta = { schemaVersion: 1, version, updated: Date.now() }
  const data = checkPrices({ ...meta, prices })
  const path = resolve(process.env.OPENVULCAN_MODELS_KEY_FILE ?? join(homedir(), '.config/openvulcan-models/release.pem'))
  const signCatalog = data => sign(null, Buffer.from(JSON.stringify(data)), createPrivateKey(readFileSync(path))).toString('base64')
  const secondary = checkMedia({ ...meta, media })
  const mediaSignature = signCatalog(secondary)
  verifyMedia({ ...secondary, signature: mediaSignature },key)
  const signature = signCatalog(data)
  verifyPrices({ ...data, signature }, key)
  writeFileSync(file + '.tmp', encode({ ...meta, signature }))
  writeFileSync(mediaFile + '.tmp', encode({ ...meta, signature: mediaSignature }))
  renameSync(mediaFile + '.tmp',mediaFile)
  renameSync(file + '.tmp',file)
}
const signed = { ...JSON.parse(readFileSync(file)), prices }
const data = verifyPrices(signed,key)
const signedMedia = { ...JSON.parse(readFileSync(mediaFile)), media }
const companion = verifyMedia(signedMedia,key)
if (data.version !== companion.version || data.updated !== companion.updated) throw new Error('Mismatched price catalogs.')
console.log('Verified media prices',data.version,media.length)
const version = npmVersion(data.version)
console.log('Verified prices',data.version,prices.length,'models')
if (command === 'build' || command === 'pack') {
  const dir = resolve('dist/prices', 'v' + data.version)
  const target = join(dir,'package')
  mkdirSync(target,{recursive:true})
  const manifest = { name: pricePackage, version, description: 'Signed OpenVulcan reference prices from model publishers',
    license: 'MIT', files: ['prices.json','media-prices.json','release.pub'], publishConfig: { access: 'public' },
    openvulcanPrices: JSON.stringify(signed), openvulcanMediaPrices: JSON.stringify(signedMedia) }
  writeFileSync(join(target,'package.json'),encode(manifest))
  writeFileSync(join(target,'prices.json'),encode(signed))
  writeFileSync(join(target,'media-prices.json'),encode(signedMedia))
  writeFileSync(join(target,'release.pub'),key)
  writeFileSync(join(target,'LICENSE'),readFileSync('LICENSE'))
  if (command === 'pack') {
    const [pkg] = JSON.parse(execFileSync(process.execPath,[process.env.npm_execpath,'pack','./package','--json','--ignore-scripts'],{cwd:dir,encoding:'utf8'}))
    if (pkg.name !== pricePackage || pkg.version !== version || !['prices.json','media-prices.json'].every(path => pkg.files.some(f=>f.path===path))) throw new Error('Incorrect pricing package.')
    console.log(join(dir,pkg.filename),pkg.integrity)
  }
} else if (!['check','sign'].includes(command)) throw new Error('Expected check, sign, build or pack.')
