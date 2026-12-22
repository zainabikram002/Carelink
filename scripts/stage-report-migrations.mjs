// Emit one SQL transaction for the reviewed, unapplied report cutover.
// No database connection. Keep source files and migration history untouched.
import process from 'node:process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const lines = readFileSync('docs/PHASE37A_MIGRATION_REHEARSAL.csv', 'utf8').trim().split(/\r?\n/)
const tail = lines.slice(1).map(line => line.slice(1, -1).split('","'))
  .filter(row => row[2] >= '20261219122700')
const versions = ['20261219122700', '20261219123000', '20261219124000', '20261219125000',
  '20261219130000', '20261222120000', '20261222130000', '20261222140000']
if (tail.length !== versions.length) throw new Error('Unexpected cutover sequence')
const statements = tail.map(([, , name, , file, digest], i) => {
  const bytes = readFileSync(file)
  if (!name.startsWith(versions[i] + '_') || createHash('sha256').update(bytes).digest('hex') !== digest) {
    throw new Error('Review migration order and digest for ' + name)
  }
  const sql = bytes.toString('utf8').replace(/^\uFEFF/, '').trim()
  const match = sql.match(/^((?:--[^\n]*\n|\s)*)begin;([\s\S]*)commit;$/i)
  if (!match || /^\s*(?:begin|commit|rollback);/im.test(match[2])) {
    throw new Error('Review transaction boundaries for ' + name)
  }
  return '-- ' + name + '\n' + match[1] + match[2]
})
process.stdout.write(['begin;', ...statements, 'commit;', ''].join('\n'))
