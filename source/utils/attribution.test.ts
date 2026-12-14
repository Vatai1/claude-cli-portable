import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Attribution is opt-in: without an explicit user preference no
// Co-Authored-By trailer and no PR byline are produced.

// CLAUDE_CONFIG_DIR must be set before importing modules that resolve the
// config directory (envUtils memoizes per value, keeping tests isolated
// from the developer's real ~/.claude/settings.json).
const configDir = mkdtempSync(join(tmpdir(), 'attribution-test-'))
process.env.CLAUDE_CONFIG_DIR = configDir

// model.ts resolves the default model through the auth layer, which throws in
// NODE_ENV=test when no credentials are present (auth.ts:265-283). A
// placeholder key satisfies that check; no network request is made.
process.env.ANTHROPIC_API_KEY ||= 'test-key-placeholder'

const { getAttributionTexts } = await import('./attribution.js')
const { resetSettingsCache } = await import('./settings/settingsCache.js')

afterAll(() => {
  rmSync(configDir, { recursive: true, force: true })
})

beforeEach(() => {
  rmSync(join(configDir, 'settings.json'), { force: true })
  resetSettingsCache()
})

function writeUserSettings(settings: Record<string, unknown>): void {
  writeFileSync(join(configDir, 'settings.json'), JSON.stringify(settings))
  resetSettingsCache()
}

describe('getAttributionTexts: attribution disabled by default', () => {
  it('returns empty commit and PR attribution when no settings exist', () => {
    const texts = getAttributionTexts()
    expect(texts.commit).toBe('')
    expect(texts.pr).toBe('')
  })

  it('returns empty attribution when includeCoAuthoredBy is unset', () => {
    writeUserSettings({ autoCompactEnabled: true })
    const texts = getAttributionTexts()
    expect(texts.commit).toBe('')
    expect(texts.pr).toBe('')
  })

  it('keeps returning empty attribution when includeCoAuthoredBy is false', () => {
    writeUserSettings({ includeCoAuthoredBy: false })
    const texts = getAttributionTexts()
    expect(texts.commit).toBe('')
    expect(texts.pr).toBe('')
  })

  it('opts in to the default trailer with includeCoAuthoredBy: true', () => {
    writeUserSettings({ includeCoAuthoredBy: true })
    const texts = getAttributionTexts()
    expect(texts.commit).toMatch(
      /^Co-Authored-By: Claude .+ <noreply@anthropic\.com>$/,
    )
    expect(texts.pr).toContain('Claude Code')
  })

  it('uses custom attribution.commit verbatim and leaves pr disabled when unset', () => {
    writeUserSettings({
      attribution: { commit: 'Co-Authored-By: Me <me@example.com>' },
    })
    const texts = getAttributionTexts()
    expect(texts.commit).toBe('Co-Authored-By: Me <me@example.com>')
    expect(texts.pr).toBe('')
  })

  it('uses custom attribution.pr verbatim and leaves commit disabled when unset', () => {
    writeUserSettings({ attribution: { pr: 'custom PR byline' } })
    const texts = getAttributionTexts()
    expect(texts.pr).toBe('custom PR byline')
    expect(texts.commit).toBe('')
  })
})
