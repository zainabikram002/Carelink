import { useEffect, useRef, useState } from 'react'
import { useSession } from '../../auth/SessionProvider'
import { api, listAdminQueue, site, type QueueRow } from '../../data'
import { Button, Modal } from '../../ui/components'

type EvidenceKind = Parameters<NonNullable<typeof listAdminQueue>['preview']>[1]

export function Evidence({row}: {row: QueueRow}) {
  const { session } = useSession()
  const [kind, select] = useState<EvidenceKind>()
  if (site !== 'admin' || session?.active.role !== 'main_admin' || session.active.accountStatus !== 'active' ||
      row.kind !== 'doctor' || !['pending','info_requested'].includes(row.status) || !listAdminQueue) return null
  return <div className="flex flex-wrap gap-2">
    {(['licence','degree','photo'] as const).map(k =>
      <Button key={k} variant="secondary" onClick={()=>select(k)}>Preview {k}</Button>)}
    {kind && <Modal open title={row.name+' · '+kind} onClose={()=>select(undefined)}>
      <Preview key={session.active.userId+row.id+kind} user={session.active.userId}
        id={row.id} kind={kind} expires={session.expiresAt}/>
    </Modal>}
  </div>
}

function Preview({user,id,kind,expires}: {user:string;id:string;kind:EvidenceKind;expires:string}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [message, setMessage] = useState('Checking access…')
  const [enlarged,setEnlarged] = useState(false)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const closed = useRef(false)
  const [file, setFile] = useState<Blob>()
  const deadline = useRef(Date.now()+60000)
  const expire = useRef<() => void>()
  // A refreshed session may shorten access but cannot extend the original preview.
  useEffect(()=>{
    deadline.current = Math.min(deadline.current, Date.parse(expires))
    const remaining = deadline.current-Date.now()
    const timer = window.setTimeout(()=>expire.current?.(),Math.max(0,remaining))
    return ()=>window.clearTimeout(timer)
  },[expires])
  useEffect(()=>{
    const controller = new AbortController()
    const {signal} = controller
    const clear = () => {
      closed.current = true
      controller.abort()
      if (canvas.current) canvas.current.width = 0
      setFile(undefined)
      setMessage('Preview closed. Reopen to check access again.')
    }
    const hidden = () => { if (document.hidden) clear() }
    if (document.hidden || !(deadline.current > Date.now())) {
      clear()
      return
    }
    expire.current = clear
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('pagehide',clear)
    void listAdminQueue?.preview(id,kind,signal,user,api.auth).then(blob=>{
      if (!signal.aborted && Date.now()<deadline.current && !document.hidden) setFile(blob)
    }).catch(()=>{
      if (!signal.aborted) setMessage('Evidence unavailable or access denied. Close and retry.')
    })
    return ()=>{
      controller.abort()
      expire.current = undefined
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('pagehide',clear)
    }
  },[user,id,kind])

  useEffect(()=>{
    const target = canvas.current
    if (!file || !target) return
    let stopped = false
    let dispose: (()=>void) | undefined
    async function render(blob:Blob, el:HTMLCanvasElement) {
      setMessage('Preparing preview…')
      const ctx = el.getContext('2d')
      if (!ctx) throw new Error()
      if (blob.type === 'application/pdf') {
        const { renderPage } = await import('./evidencePdf')
        const data = await blob.arrayBuffer()
        if (stopped) return
        const task = renderPage(data,page,el)
        dispose = task.dispose
        const count = await task.ready
        if (!stopped) setPages(count)
      } else {
        const image = await createImageBitmap(blob)
        try {
          if (stopped) return
          const scale = Math.min(1,1800/Math.max(image.width,image.height))
          el.width = Math.max(1,Math.round(image.width*scale))
          el.height = Math.max(1,Math.round(image.height*scale))
          ctx.drawImage(image,0,0,el.width,el.height)
        } finally { image.close() }
      }
      if (!stopped && !closed.current && Date.now()<deadline.current) setMessage('')
    }
    void render(file,target).catch(()=>{
      if (!stopped) setMessage('Cannot display this file safely.')
    })
    return ()=>{ stopped=true; dispose?.(); target.width=0 }
  },[file,page])
  function changePage(next:number) {
    // Never label pixels from the previous page as the newly selected one.
    setMessage('Preparing preview…')
    setPage(next)
    const viewport = canvas.current?.parentElement
    if (viewport) {
      viewport.scrollTop = 0
      viewport.scrollLeft = 0
    }
  }
  return <div className="space-y-3">
    <p role="status">{message || 'Preview closes within 60 seconds or when you leave this tab.'}</p>
    {!message && <Button variant="secondary" aria-pressed={enlarged} onClick={()=>setEnlarged(!enlarged)}>
      {enlarged?'Fit to width':'Enlarge document'}
    </Button>}
    <div className="max-h-[55dvh] overflow-auto" role="region" aria-label="Document preview"
      hidden={!!message} tabIndex={message ? -1 : 0}>
      <canvas className={enlarged?'w-[200%] max-w-none':'max-w-full'} ref={canvas}
        role="img" aria-label={kind+' page '+page}/>
    </div>
    {file && pages>1 && <div className="flex flex-wrap gap-2 items-center">
      <Button disabled={page===1} onClick={()=>changePage(page-1)}>Previous</Button>
      <span aria-live="polite">Page {page} of {pages}</span>
      <Button disabled={page===pages} onClick={()=>changePage(page+1)}>Next</Button>
    </div>}
  </div>
}
