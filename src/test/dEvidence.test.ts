import { expect, test } from 'vitest'
import { requireOpenCase, readEvidence, requireReviewer, signedEvidenceUrl } from '../data/supabase/d-evidence'
import type { Session } from '../contract/types'

const origin = 'https://example.invalid'
const path = '/storage/v1/object/sign/a-doctor-evidence/00000000-0000-4000-8000-000000000001/licence.pdf?token=test'
const session: Session = {
  active:{userId:'reviewer',role:'main_admin',accountStatus:'active',ctxId:null,ctxType:null},
  roles:['main_admin'],expiresAt:new Date(Date.now()+60000).toISOString(),
}

test('only the current active Main Admin can retain a preview',()=>{
  requireReviewer(session,'reviewer')
  expect(()=>requireReviewer(null,'reviewer')).toThrow()
  expect(()=>requireReviewer(session,'another')).toThrow()
  expect(()=>requireReviewer({...session,expiresAt:new Date(0).toISOString()},'reviewer')).toThrow()
  expect(()=>requireReviewer({...session,active:{...session.active,accountStatus:'suspended'}},'reviewer')).toThrow()
  expect(()=>requireReviewer({...session,active:{...session.active,role:'hospital_admin',ctxType:'hospital',ctxId:'city'}},'reviewer')).toThrow()
})

test('only short-lived signed links to the configured evidence bucket are accepted',()=>{
  const value = {url:origin+path,expiresInSeconds:60}
  expect(signedEvidenceUrl(value,origin).origin).toBe(origin)
  for(const url of ['https://other.invalid'+path,origin+path.split('?')[0],origin+path.replace('a-doctor-evidence','reports'),
    origin+path.replace('pdf','svg'),'https://user@example.invalid'+path]){
    expect(()=>signedEvidenceUrl({...value,url},origin)).toThrow()
  }
  expect(()=>signedEvidenceUrl({...value,expiresInSeconds:61},origin)).toThrow()
})

test('rejects oversized, mislabeled, executable and aborted file streams',async()=>{
  const control=new AbortController()
  const read=(body:string,type:string,size='5')=>readEvidence(new Response(body,{headers:{
    'content-type':type,'content-length':size,
  }}),control.signal)
  await expect(read('<svg>','image/svg+xml')).rejects.toThrow()
  await expect(read('<svg>','image/png')).rejects.toThrow()
  await expect(read('%PDF-','application/pdf','10485761')).rejects.toThrow()
  await expect(read('x'.repeat(10485761),'application/pdf')).rejects.toThrow()
  control.abort()
  await expect(read('%PDF-','application/pdf')).rejects.toThrow()
})

test('a completed, removed or different case cannot display an in-flight preview',()=>{
  const row = { id:'case-1',kind:'doctor',name:'Example',status:'pending',createdAt:'2026-12-22T00:00:00Z' } as const
  requireOpenCase([row],row.id)
  requireOpenCase([{...row,status:'info_requested'}],row.id)
  expect(()=>requireOpenCase([],row.id)).toThrow()
  expect(()=>requireOpenCase([row],'case-2')).toThrow()
  expect(()=>requireOpenCase([{...row,status:'approved'}],row.id)).toThrow()
  expect(()=>requireOpenCase([{...row,kind:'affiliation'}],row.id)).toThrow()
})
