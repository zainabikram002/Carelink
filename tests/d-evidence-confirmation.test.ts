import { expect, test } from 'vitest'
import { doctorEvidenceViewer } from '../supabase/functions/a-doctor-evidence/viewer'
import { signedEvidenceUrl } from '../src/data/supabase/d-evidence'

const origin = 'https://admin.invalid'
const storage = 'https://storage.invalid'
const verificationId = '00000000-0000-4000-8000-000000000001'
const object = '00000000-0000-4000-8000-000000000002/degree.pdf'

// Use the actual A handler and D parser with local-only authorization and storage fixtures.
test.each([true,false])('D accepts a signed degree only after A confirms the same case and path (%s)', async confirmed=>{
  const handler = doctorEvidenceViewer({admin:origin,enabled:true},{
    authenticate:async token=>token==='fixture',
    resolvePath:async (_,id,kind)=>id===verificationId && kind==='degree'?object:null,
    sign:async path=>storage+'/storage/v1/object/sign/a-doctor-evidence/'+path+'?token=fixture',
    confirmPath:async (token,id,kind,path)=>confirmed && token==='fixture' && id===verificationId &&
      kind==='degree' && path===object,
  })
  const response = await handler(new Request(storage+'/functions/v1/a-doctor-evidence',{
    method:'POST',headers:{origin,authorization:'Bearer fixture','content-type':'application/json'},
    body:JSON.stringify({verificationId,kind:'degree'}),
  }))
  const body:unknown = await response.json()
  expect(response.headers.get('cache-control')).toBe('no-store')
  if(confirmed) {
    expect(response.status).toBe(200)
    expect(signedEvidenceUrl(body,storage).pathname).toBe('/storage/v1/object/sign/a-doctor-evidence/'+object)
  } else {
    expect(response.status).toBe(403)
    expect(body).not.toHaveProperty('url')
    expect(()=>signedEvidenceUrl(body,storage)).toThrow()
  }
})
