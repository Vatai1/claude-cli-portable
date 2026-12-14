import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Изоляция DATA_DIR: features-файл пишется во временный XDG_DATA_HOME.
// Функции в features.ts читают переменную в момент вызова (мемоизации нет).

const dataDir = mkdtempSync(join(tmpdir(), 'triggers-features-test-'))

const {
  getFeaturesFilePath,
  hasFlag,
  persistFeatures,
  readPersistedFeatures,
  toggleFlag,
} = await import('./features.js')

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

beforeEach(() => {
  process.env.XDG_DATA_HOME = dataDir
  rmSync(getFeaturesFilePath(), { force: true })
})

describe('toggleFlag', () => {
  it('adds the flag to an empty value', () => {
    expect(toggleFlag('', 'AGENT_TRIGGERS')).toBe('AGENT_TRIGGERS')
  })

  it('appends the flag preserving other flags', () => {
    expect(toggleFlag('kairos', 'AGENT_TRIGGERS')).toBe('KAIROS,AGENT_TRIGGERS')
  })

  it('removes an existing flag and keeps the rest', () => {
    expect(toggleFlag('AGENT_TRIGGERS,KAIROS', 'agent_triggers')).toBe('KAIROS')
  })

  it('ignores empty tokens and whitespace', () => {
    expect(toggleFlag(' A , , B ', 'A')).toBe('B')
  })
})

describe('hasFlag', () => {
  it('matches case-insensitively', () => {
    expect(hasFlag('agent_triggers', 'AGENT_TRIGGERS')).toBe(true)
  })

  it('returns false for a missing flag', () => {
    expect(hasFlag('KAIROS', 'AGENT_TRIGGERS')).toBe(false)
  })
})

describe('features file round-trip', () => {
  it('returns undefined when the file is missing', () => {
    expect(readPersistedFeatures()).toBeUndefined()
  })

  it('persists and reads back the value', () => {
    expect(persistFeatures('AGENT_TRIGGERS')).toBeUndefined()
    expect(readPersistedFeatures()).toBe('AGENT_TRIGGERS')
    expect(readFileSync(getFeaturesFilePath(), 'utf8')).toBe(
      'CLAUDE_OSS_FEATURES=AGENT_TRIGGERS\n',
    )
  })

  it('treats an empty value as explicit off', () => {
    expect(persistFeatures('')).toBeUndefined()
    expect(readPersistedFeatures()).toBe('')
    expect(readFileSync(getFeaturesFilePath(), 'utf8')).toBe(
      'CLAUDE_OSS_FEATURES=\n',
    )
  })

  it('overwrites the previous value', () => {
    persistFeatures('AGENT_TRIGGERS')
    persistFeatures('')
    expect(readPersistedFeatures()).toBe('')
  })

  it('cleans up the temp file when rename fails', () => {
    const path = getFeaturesFilePath()
    mkdirSync(dirname(path), { recursive: true })
    // Каталог на месте целевого файла: write(tmp) пройдёт, rename — упадёт.
    mkdirSync(path)
    try {
      expect(persistFeatures('AGENT_TRIGGERS')).toBeDefined()
      const leftovers = readdirSync(dirname(path)).filter(f =>
        f.startsWith('.features-'),
      )
      expect(leftovers).toEqual([])
    } finally {
      rmSync(path, { recursive: true, force: true })
    }
  })
})
