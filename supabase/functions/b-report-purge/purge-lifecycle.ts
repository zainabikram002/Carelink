export type PurgeCandidate = { id: string; object_path: string; storage_bucket: string; action: string }
export type PurgePorts = {
  remove: (bucket: string, path: string) => Promise<void>
  mark: (rpc: string, id: string) => Promise<void>
}

const allowedBuckets = new Set(['b-private-reports', 'quarantine', 'medical-files'])
const markerByAction: Record<string, string> = {
  purge: 'b_mark_report_purged',
  rollback_move: 'b_mark_lab_move_recovered',
  cleanup_source: 'b_mark_lab_source_cleaned',
}

export async function processPurgeCandidates(candidates: unknown[], ports: PurgePorts) {
  const removed: string[] = []
  const failures: string[] = []
  for (const value of candidates) {
    if (!value || typeof value !== 'object') { failures.push('invalid-candidate'); continue }
    const candidate = value as Partial<PurgeCandidate>
    const id = typeof candidate.id === 'string' ? candidate.id : 'invalid-candidate'
    const marker = typeof candidate.action === 'string' ? markerByAction[candidate.action] : undefined
    if (!candidate.id || !candidate.object_path || !candidate.storage_bucket || !marker || !allowedBuckets.has(candidate.storage_bucket)) {
      failures.push(id)
      continue
    }
    try {
      await ports.remove(candidate.storage_bucket, candidate.object_path)
      await ports.mark(marker, candidate.id)
      removed.push(candidate.id)
    } catch {
      // Storage removal is idempotent; a later scheduled run retries removal and metadata marking.
      failures.push(candidate.id)
    }
  }
  return { removed, failures }
}
