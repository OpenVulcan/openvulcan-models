import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { checkPrices, verifyPrices } from '../src/pricing.ts'

const offer = { currency: 'USD', mode: 'standard', url: 'https://example.com/prices',
  tiers: [{ above: 0, rates: [1,2,null,null] }] }
const row = { id: 'alpha', publisher: 'Example', name: 'Alpha', offers: [offer] }
const data = { schemaVersion: 1, version: '2026.12.30.1', updated: 123, prices: [row] }
const withOffers = (...offers) => checkPrices({ ...data, prices: [{ ...row, offers }] })

test('the publisher signature binds all price fields and release metadata', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const signed = { ...data, signature: sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64') }
  assert.deepEqual(verifyPrices(signed,publicKey),data)
  assert.throws(()=>verifyPrices({...signed,updated:124},publicKey))
  assert.throws(()=>verifyPrices({...signed,prices:[{...row,name:'other'}]},publicKey))
  assert.throws(()=>verifyPrices(signed,generateKeyPairSync('ed25519').publicKey))
})

test('global IDs, old selections and service-specific aliases are unambiguous', () => {
  const another = { ...row, id:'beta' }
  const check = (a,b) => checkPrices({ ...data, prices:[{...row,...a},{...another,...b}] })
  check({serviceAliases:{left:['short']}},{serviceAliases:{right:['short']}})
  assert.throws(()=>check({aliases:'abc'},{}))
  assert.throws(()=>check({aliases:['BETA']},{}))
  assert.throws(()=>check({legacy:['zen:test']},{legacy:['zen:test']}))
  assert.throws(()=>check({aliases:['shared']},{serviceAliases:{a:['shared']}}))
  assert.throws(()=>check({serviceAliases:{a:['shared']}},{serviceAliases:{a:['SHARED']}}))
})

test('only distinct modes, services and half-open release periods may share a model', () => {
  withOffers({...offer,until:100},{...offer,from:100},{...offer,mode:'fast'},{...offer,services:['cn']})
  assert.throws(()=>withOffers({...offer,until:101},{...offer,from:100}))
  assert.throws(()=>withOffers(offer,{...offer,services:['a','b']},{...offer,services:['b','c']}))
  assert.throws(()=>withOffers({...offer,mode:'fast'}))
  for (const invalid of [{currency:'EUR'},{mode:'high'},{url:'http://example.com'},
    {tiers:[{above:1,rates:[0,0,null,null]}]},{tiers:[{above:0,rates:[1,1,0,0],writeByTTL:{'1h':2}}]},
    {tiers:[{above:0,rates:[-1,1,0,0]}]},{tiers:[...offer.tiers,...offer.tiers]}])
    assert.throws(()=>withOffers({...offer,...invalid}))
  const morning = { days:[1,2],start:500,end:600,tiers:offer.tiers }
  withOffers({...offer,offset:480,bands:[morning,{...morning,start:600,end:700}]})
  assert.throws(()=>withOffers({...offer,offset:480,bands:[morning,{...morning,days:[2,3]}]}))
})

test('a free reference price is restricted to the confirmed service',()=>{
  const free = {...offer,tiers:[{above:0,rates:[0,0,null,null]}]}
  assert.throws(()=>withOffers(free))
  withOffers({...free,services:['direct']})
})
