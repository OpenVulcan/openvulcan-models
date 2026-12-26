import { generateKeyPairSync, createPrivateKey, createPublicKey } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { checkIndex, encode, newer, signedIndex, sources } from './release.mjs'

import { build } from './package.mjs'
import { checkUpgrade } from '../src/runtime.ts'

const command = process.argv[2]
const root = process.cwd()
const path = resolve(process.env.OPENVULCAN_MODELS_KEY_FILE ?? join(homedir(), '.config/openvulcan-models/release.pem'))
const pub = 'release.pub'
const current = 'index.json'
if (command === 'keygen') {
  if (existsSync(pub) || existsSync(current) || existsSync(path)) throw new Error('Refusing to overwrite an existing release identity.')
  if (path.startsWith(root + '/') || path.startsWith(root + '\\')) throw new Error('Keep the private key outside this repository.')
  const keys = generateKeyPairSync('ed25519')
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
  writeFileSync(pub, keys.publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx' })
  console.log('Created release.pub. Back up the private key outside Git.')
} else {
  const files = sources(root)
  const key = createPublicKey(readFileSync(pub))
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected Ed25519.')
  if (command === 'sign') {
    const version = process.argv[3]
    if (existsSync(current) && !newer(version, JSON.parse(readFileSync(current)).version)) throw new Error('Increase the catalog version.')
    const index = signedIndex(version, files, createPrivateKey(readFileSync(path)))
    checkIndex(index, files, key)
    if (existsSync(current)) checkUpgrade(JSON.parse(readFileSync(current)), index)
    writeFileSync(current + '.tmp', encode(index))
    renameSync(current + '.tmp', current)
  } else if (!['check', 'build'].includes(command)) throw new Error('Expected keygen, sign, check or build.')

  const index = JSON.parse(readFileSync(current))
  checkIndex(index, files, key)
  if (command === 'build') build(root, index, files)
  console.log('Verified ' + index.version + ' (' + files.size + ' providers)')
}
