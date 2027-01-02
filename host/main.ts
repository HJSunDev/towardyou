import {createServer} from 'node:http'
import {existsSync,mkdirSync,readFileSync,statSync,readdirSync} from 'node:fs'
import {resolve,extname,sep} from 'node:path'
import {spawn} from 'node:child_process'
import {Studio} from './studio.ts'
import type {ServerResponse} from 'node:http'

const dev=process.argv.includes('--dev')
const port=Number(process.env.TY_PORT??4317)
const url='http://127.0.0.1:'+port
const db=process.env.TY_DB??'.towardyou/workshop.sqlite'
const dir=resolve('dist')
function needsBuild(){
  if(!existsSync('dist/index.html'))return true
  const stamp=statSync('dist/index.html').mtimeMs
  return ['index.html','package-lock.json','vite.config.ts',...readdirSync('packages',{recursive:true,encoding:'utf8'}).map(x=>'packages/'+x)]
    .some(path=>statSync(path).mtimeMs>stamp)
}
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'}
const events=new Set<ServerResponse>()
let studio:Studio
let vite:import('vite').ViteDevServer|undefined
let lastSent=0
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const path=req.url?.split('?')[0]??'/'
  if(req.headers.host!==new URL(url).host||req.headers.origin&&req.headers.origin!==url){
    res.writeHead(403).end();return
  }
  if(!studio){res.writeHead(503).end('Starting');return}
  if(path==='/api/events'){
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
    events.add(res);res.write('data: '+studio.store.rev+'\n\n')
    res.on('close',()=>events.delete(res));return
  }
  if(path==='/api/studio'){
    res.setHeader('Content-Type','application/json')
    try{
      if(req.method==='GET'){res.end(JSON.stringify(studio.snapshot()));return}
      if(req.method!=='POST'||req.headers.origin!==url||req.headers['content-type']!=='application/json')throw Error('invalid_origin')
      let text=''
      req.setEncoding('utf8')
      for await(const chunk of req){text+=chunk;if(text.length>64000)throw Error('too_large')}
      const state=studio.act(JSON.parse(text))
      res.end(JSON.stringify(state))
      if(state.rev>lastSent){
        lastSent=state.rev
        for(const client of events)client.write('data: '+state.rev+'\n\n')
      }
    }catch(e){res.writeHead(409).end(JSON.stringify({error:(e as Error).message}))}
    return
  }
  if(vite){vite.middlewares(req,res);return}
  const file=resolve(dir,'.'+(path==='/'?'/index.html':path))
  if(!file.startsWith(dir+sep)||!existsSync(file)||!statSync(file).isFile()){res.writeHead(404).end();return}
  res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream')
  res.end(readFileSync(file))
})
function launch(){
  if(process.argv.includes('--open')&&!process.argv.includes('--no-open')&&process.platform==='win32')
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'})
}
server.on('error',async (e:NodeJS.ErrnoException)=>{
  if(e.code==='EADDRINUSE'&&process.argv.includes('--open')){
    const state=await fetch(url+'/api/studio').then(r=>r.json()).catch(()=>null)
    if(state&&typeof state==='object'&&'wiring'in state){launch();return}
  }
  console.error(e.message);process.exitCode=1
})
server.listen(port,'127.0.0.1',async()=>{
  mkdirSync('.towardyou',{recursive:true})
  if(dev) vite=await import('vite').then(m=>m.createServer({server:{middlewareMode:true,hmr:{server},fs:{deny:['**/.cache/**','**/.towardyou/**','**/.git/**','**/.env*']}}}))
  else if(needsBuild())await import('vite').then(m=>m.build({logLevel:'warn'}))
  studio=new Studio(db)
  studio.snapshot(true)
  console.log('TowardYou · '+process.version+' · '+url)
  launch()
})
