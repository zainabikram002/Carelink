import { useLayoutEffect, useRef, useState } from 'react'
import type { createScopedPatientReads } from './backend/shared-workplace-port'

type Read = ReturnType<typeof createScopedPatientReads>['chart']
type Snapshot = Awaited<ReturnType<Read>>
type State = { kind: 'loading' | 'denied' } | { kind: 'ready'; data: Snapshot }

// The parent is keyed by actor, workplace, patient, visit and access grant.
// Keep clinical data local to that mount, never in a reusable query cache.
export function useVerifiedChart(read: Read, grantExpiry: string, ended: boolean) {
  const [chart, setChart] = useState<State>({ kind: 'loading' })
  const [revision, setRevision] = useState(0)
  const controls = useRef<{ refresh: () => void; lock: () => void }>()
  const latest = useRef(read)
  useLayoutEffect(() => { latest.current = read })

  useLayoutEffect(() => {
    if (ended) return
    let generation = 0
    let locked = false
    let deadline = Date.parse(grantExpiry)
    let previous: Snapshot | undefined
    let poll: number
    let timeout: number
    let expiry: number

    function clear() {
      generation++
      window.clearTimeout(poll)
      window.clearTimeout(timeout)
      window.clearTimeout(expiry)
      previous = undefined
    }
    function lock() {
      locked = true
      clear()
      setChart({ kind: 'denied' })
    }
    function armExpiry() {
      window.clearTimeout(expiry)
      expiry = window.setTimeout(lock, deadline - Date.now())
    }
    async function verify() {
      if (locked || document.hidden) return
      if (!Number.isFinite(deadline) || deadline <= Date.now() || !navigator.onLine) return lock()
      const request = ++generation
      window.clearTimeout(poll)
      window.clearTimeout(timeout)
      timeout = window.setTimeout(lock, 5000)
      try {
        const data = await latest.current()
        if (request !== generation) return
        window.clearTimeout(timeout)
        deadline = Math.min(deadline, Date.parse(data.route.expiresAt))
        if (!Number.isFinite(deadline) || deadline <= Date.now()) return lock()
        armExpiry()
        // Drop previews, medication lists and in-flight child state on removal.
        const visible = new Set(data.records.map(record => record.id))
        if (previous?.records.some(record => !visible.has(record.id))) {
          setRevision(value => value + 1)
        }
        previous = data
        setChart({ kind: 'ready', data })
        poll = window.setTimeout(verify, 5000)
      } catch {
        if (request === generation) lock()
      }
    }
    function conceal() {
      clear()
      if (!locked) setChart({ kind: 'loading' })
    }
    function resume() {
      conceal()
      if (!locked && !document.hidden) {
        armExpiry()
        void verify()
      }
    }

    controls.current = { refresh: () => void verify(), lock }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pagehide', conceal)
    window.addEventListener('pageshow', resume)
    window.addEventListener('offline', lock)
    resume()
    return () => {
      locked = true
      clear()
      controls.current = undefined
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pagehide', conceal)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('offline', lock)
    }
  }, [grantExpiry, ended])

  return { chart, revision, refresh: () => controls.current?.refresh(), lock: () => controls.current?.lock() }
}
