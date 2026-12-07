import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateDb, openDb } from '../src/db/index.js'
import { seedTask } from './helpers/db.js'

const dirs: string[] = []
const migrationsDir = fileURLToPath(new URL('../migrations', import.meta.url))

afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  delete process.env.BATON_MIGRATIONS_DIR
})

function copyThrough(maxIdx: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'baton-m18-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'meta'), { recursive: true })
  const journal = JSON.parse(
    readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8'),
  ) as {
    entries: Array<{ idx: number; tag: string }>
  }
  const entries = journal.entries.filter((entry) => entry.idx <= maxIdx)
  for (const entry of entries) {
    copyFileSync(join(migrationsDir, `${entry.tag}.sql`), join(dir, `${entry.tag}.sql`))
  }
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }))
  return dir
}

describe('migration 0018', () => {
  it('adds nullable auto acceptance columns and keeps old reviews human', () => {
    const oldDir = copyThrough(17)
    const raw = openDb(':memory:')
    process.env.BATON_MIGRATIONS_DIR = oldDir
    migrateDb(raw)
    const seeded = seedTask(raw)
    raw
      .prepare(
        `insert into review (id, task_id, verdict, verify_exit_code, verify_output, diff_stat_json, decided_at)
         values ('r1', ?, null, 0, 'ok', '{"filesChanged":0,"insertions":0,"deletions":0}', null)`,
      )
      .run(seeded.taskId)

    process.env.BATON_MIGRATIONS_DIR = migrationsDir
    migrateDb(raw)

    const columns = raw.prepare('pragma table_info(review)').all() as Array<{
      name: string
      notnull: number
    }>
    expect(columns.find((column) => column.name === 'decided_by')?.notnull).toBe(0)
    expect(columns.find((column) => column.name === 'auto_decision_json')?.notnull).toBe(0)
    expect(
      raw.prepare('select decided_by, auto_decision_json from review where id = ?').get('r1'),
    ).toEqual({ decided_by: null, auto_decision_json: null })
    raw.close()
  })
})
