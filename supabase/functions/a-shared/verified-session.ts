// Only parse after Auth has verified this exact bearer.
export function sessionId(token: string): string {
  try {
    const part = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/')
    if (!part) return ''
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')))
    return typeof claims?.session_id === 'string' ? claims.session_id : ''
  } catch { return '' }
}
