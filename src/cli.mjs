#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { Catalog } from './runtime.mjs'

const [command = 'list', id, ...extra] = process.argv.slice(2)
if (!['list', 'check', 'update', 'download', 'import'].includes(command) || extra.length
    || (id && ['list', 'check'].includes(command)) || (!id && ['download', 'import'].includes(command))) {
  throw new Error('Usage: npx @openvulcan/models@latest list | check | update [provider] | download <provider> | import <file>')
}
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const index = JSON.parse(read('index.json'))
const home = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'))
const catalog = new Catalog(home, read('release.pub'), index, {})
await catalog.restore()
if (command === 'import') {
  const snapshot = JSON.parse(readFileSync(id, 'utf8'))
  await catalog.importSnapshot(JSON.parse(snapshot.document).provider, snapshot)
} else if (command === 'download') {
  const snapshot = await catalog.download(id)
  const filename = id + '-' + snapshot.index.providers[id].version + '.json'
  writeFileSync(filename, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' })
  console.log(filename)
} else if (command === 'check') {
  await catalog.sync(undefined, true)
} else if (command === 'update') {
  if (id) await catalog.sync(id)
  else {
    const defaults = new Set(JSON.parse(read('defaults.json')))
    for (const { id, installed, compatible } of catalog.info().providers) {
      if (!installed && compatible && defaults.has(id)) await catalog.sync(id)
      if (catalog.info().issue) break
    }
    if (!catalog.info().issue) await catalog.sync()
  }
}
if (command !== 'download') {
  const info = catalog.info()
  console.log(JSON.stringify(info, null, 2))
  if (info.issue) process.exitCode = 1
}
