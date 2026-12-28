import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {zipSync,unzipSync} from 'fflate'
import {buildAndroid} from './android/build.mjs'

const game=JSON.parse(await readFile('channels/game.json','utf8'))
const out='channel-dist'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
// Read the versioned web ZIP in memory. No checkout or extracted site is required.
const archive=await readFile(process.argv[2] || game.source)
if(hash(archive)!==game.archiveSha256)
  throw Error('Unexpected web ZIP. Expected Tidepost revision '+game.commit)
const unpacked=unzipSync(archive)
if(Object.keys(unpacked).length!==Object.keys(game.inputs).length)
  throw Error('Unexpected number of web files')
const copy={}
for(const [name,expected] of Object.entries(game.inputs)){
  if(!/^(?:index\.html|assets\/[a-zA-Z0-9_-]+\.(?:css|js))$/.test(name) ||
     !unpacked[name] || hash(unpacked[name])!==expected)
    throw Error('Unexpected web file '+name)
  copy[name]=Buffer.from(unpacked[name])
}
const html=copy['index.html'].toString()
const entry=html.match(/<script type="module" crossorigin src="\.\/(assets\/[\w-]+\.js)"><\/script>/)
if(!entry||!copy[entry[1]]||Object.keys(copy).filter(name=>name.endsWith('.js')).length!==1)
  throw Error('Expected one local Vite entry in this release')
const source=copy[entry[1]].toString()
for(const key of game.storage){
  if(!source.includes('"'+key+'"'))throw Error('Unrecognized storage schema')
}
// Reuse the pinned entry's own stop + silence callback. Keep the native
// pagehide listener intact. Never synthesize a browser lifecycle event.
const hide=/window\.addEventListener\("pagehide",(\(\)=>\{[\w$]+\(\),[\w$]+\.silence\(\)\})\)/g
const toggle='this.enabled&&this.play(!1)'
if([...source.matchAll(hide)].length!==1||source.split(toggle).length!==2)
  throw Error('Unrecognized Tidepost preview lifecycle')
const social=source.replace(hide,(original,callback)=>
  original+',window.addEventListener("xsen-channel-pause",'+callback+')')
  // A pending audio unlock can settle after the view was hidden.
  .replace(toggle,'this.enabled&&!document.body.inert&&this.play(!1)')
const bridge=await readFile(fileURLToPath(import.meta.resolve('@vkontakte/vk-bridge/dist/browser.min.js')))
const license=await readFile(new URL('./LICENSE',import.meta.resolve('@vkontakte/vk-bridge/package.json')))
const start=await readFile('channels/start.js')
const receipt={game:game.slug,input:Object.fromEntries(Object.entries(copy).map(([name,b])=>[name,hash(b)])),artifacts:{}}
await mkdir(out,{recursive:true})
for(const app of ['vk','ok']){
  // Keep deployments on different HTTPS origins. Distinct keys are another
  // guard for local previews served under one loopback origin.
  let code=social
  for(const key of game.storage)code=code.replaceAll('"'+key+'"','"'+app+'.'+key+'"')
  const entryName='assets/'+app+'-'+hash(code).slice(0,14)+'.js'
  const markup=html.replace('<html lang="ru">','<html lang="ru" data-pending data-channel="'+app+'">')
    .replace(entry[0],
     '<style>html[data-pending] body>:not(#channel-status){display:none!important}#channel-status{padding:2rem;font:16px/1.5 system-ui}</style>\n'+
     '<script defer src="./vk-bridge.js"></script>\n<script defer src="./start.js" data-entry="./'+entryName+'"></script>')
    .replace('<body>','<body><p id="channel-status" role="status">Открываем игру…</p>')
  if(!markup.includes('data-pending data-channel=')||!markup.includes('id="channel-status"'))throw Error('Unexpected HTML')
  const files={...copy,'index.html':Buffer.from(markup),[entryName]:Buffer.from(code),
    'vk-bridge.js':bridge,'vk-bridge-license.txt':license,'start.js':start}
  delete files[entry[1]]
  const zip=zipSync(files,{level:6,mtime:new Date(2026,0,1)})
  const name=game.slug+'-'+app+'.zip'
  await writeFile(out+'/'+name,zip)
  receipt.artifacts[name]=hash(zip)
}
const apk=await buildAndroid(copy,out,game.slug,game.dexTimestamp)
receipt.artifacts[apk]=hash(await readFile(out+'/'+apk))
await writeFile(out+'/build.json',JSON.stringify(receipt,null,2)+'\n')
console.log(receipt.artifacts)
