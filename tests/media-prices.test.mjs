import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { checkMedia, verifyMedia } from '../src/pricing.ts'

const price = { id:'example/photo', publisher:'Example', name:'Photo', urls:['https://example.com/prices'],
  rules:[{ currency:'USD', when:{resolution:'1k'}, rates:{images:0.03} }] }
const data = { schemaVersion:1, version:'2027.01.01.1', updated:123, media:[price] }

test('media signatures bind sources, dimensions, prices and aliases',()=>{
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const signature = sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')
  assert.deepEqual(verifyMedia({ ...data,signature },publicKey),data)
  for (const change of [{urls:['https://example.org']},{aliases:['another']},
    {rules:[{ currency:'USD',when:{resolution:'2k'},rates:{images:0.03} }]}])
    assert.throws(()=>verifyMedia({...data,signature,media:[{ ...price,...change }]},publicKey))
})

test('media rules reject invalid meters, scopes, periods and ambiguous lookup keys',()=>{
  const verify = change=>checkMedia({...data,media:[{...price,rules:[{...price.rules[0],...change}]}]})
  for (const change of [{rates:{}},{rates:{unknown:1}},{rates:{images:-1}},{rates:{images:Infinity}},
    {rates:{images:'2'}},{currency:'EUR'},{when:{duration:'3'}},{when:{resolution:true}},
    {when:{maxPixels:123,minPixels:124}},{services:[]},{from:3,until:3},{freeImages:2},{extra:true}])
    assert.throws(()=>verify(change))
  for (const change of [{id:'second/photo'},{id:'second/other',aliases:['PHOTO']}])
    assert.throws(()=>checkMedia({...data,media:[price,{...price,...change}]}))
})

test('same-priority rules cannot intersect, including wildcards and partial ranges',()=>{
  const verify = (a,b)=>checkMedia({...data,media:[{...price,rules:[a,b].map(x=>({currency:'USD',rates:{images:1},...x}))}]})
  const first = {when:{action:'video_read',minPixels:5,maxPixels:50,minInput:5,maxInput:50},from:2,until:20,services:['a','b']}
  for (const second of [first,{services:['b']},{services:['c','b'],from:19,when:{maxInput:6,minPixels:49}}])
    assert.throws(()=>verify(first,second))
  for (const second of [{},{services:['c']},{services:['a'],from:20},{services:['b'],until:2},
    ...[{maxInput:5},{minInput:50},{maxPixels:5},{minPixels:50},{action:'audio_read'}].map(when=>({services:['b'],when}))])
    verify(first,second)
  for (const when of [{duration:2},{resolution:'720p'},{reference:true},{layers:false},{videoInput:true},{mode:'t2v'}])
    assert.throws(()=>verify({when},{}))
})

test('unverified reader actions are explicit and cannot also select a price',()=>{
  const verify = change=>checkMedia({...data,media:[{...price,...change}]})
  verify({rules:[],pending:['audio_read']})
  verify({rules:[{...price.rules[0],when:{action:'audio_read'}}],pending:['video_read']})
  for (const pending of [[],['unknown'],['audio_read','audio_read']]) assert.throws(()=>verify({rules:[],pending}))
  assert.throws(()=>verify({pending:['audio_read']}))
  assert.throws(()=>verify({rules:[{...price.rules[0],when:{action:'audio_read'}}],pending:['audio_read']}))
})
