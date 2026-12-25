import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { createHandler, readConfig } from '../supabase/functions/b-ai-insights/core.ts'

if(existsSync('.env.ai.local'))process.loadEnvFile('.env.ai.local')
const config=readConfig(process.env)
if(!config.enabled)throw Error('Set CARELINK_AI_LOCAL_DEMO=true in your ignored .env.ai.local')
const handler=createHandler(config)
createServer(async(req,res)=>{
  if(req.url!=='/ai-insights'){res.writeHead(404);res.end();return}
  const chunks:Buffer[]=[]
  let total=0
  try{
    for await(const chunk of req){
      const bytes=Buffer.from(chunk)
      total+=bytes.length
      if(total>8192){res.writeHead(413);res.end();return}
      chunks.push(bytes)
    }
    const headers=new Headers()
    for(const [k,v] of Object.entries(req.headers))if(typeof v==='string')headers.set(k,v)
    const method=req.method??'GET'
    const request=new Request('http://127.0.0.1:8787/ai-insights',{method,headers,...(method==='POST'?{body:Buffer.concat(chunks)}:{})})
    const result=await handler(request)
    res.writeHead(result.status,Object.fromEntries(result.headers))
    res.end(Buffer.from(await result.arrayBuffer()))
  }catch{res.writeHead(400);res.end()}
}).listen(8787,'127.0.0.1',()=>console.log('CareLink AI demo gateway listening at http://127.0.0.1:8787/ai-insights | '+config.provider+' | fictional references only'))
