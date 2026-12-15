// updateCronTask: патч файловых cron-задач (cron/prompt/recurring) без
// пересоздания. Чистые файловые операции с явным dir — bootstrap state не
// затрагивается. Покрывает якорь расписания: смена cron сбрасывает его,
// правка промпта — нет.

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// CLAUDE_CONFIG_DIR до импортов — изоляция от реального ~/.claude
// (envUtils мемоизирует по значению переменной).
const configDir = mkdtempSync(join(tmpdir(), 'cron-tasks-test-'))
process.env.CLAUDE_CONFIG_DIR = configDir
// В NODE_ENV=test auth-слой выбрасывает ошибку без кредов — плейсхолдер.
process.env.ANTHROPIC_API_KEY ||= 'test-key-placeholder'

const { readCronTasks, updateCronTask } = await import('./cronTasks.js')

const SEED = [
  {
    id: 'abcd1234',
    cron: '0 9 * * *',
    prompt: '/morging-paper сделай газету',
    createdAt: 1_000,
    lastFiredAt: 2_000,
    recurring: true,
  },
]

let projectDir: string

function seedTasks(tasks: unknown[]): void {
  mkdirSync(join(projectDir, '.claude'), { recursive: true })
  writeFileSync(
    join(projectDir, '.claude', 'scheduled_tasks.json'),
    JSON.stringify({ tasks }),
  )
}

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'cron-project-'))
  seedTasks(SEED)
})

afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true })
})

afterAll(() => {
  rmSync(configDir, { recursive: true, force: true })
})

describe('updateCronTask: name', () => {
  it('задаёт название, не трогая расписание', async () => {
    const updated = await updateCronTask(
      'abcd1234',
      { name: 'Утренняя газета' },
      projectDir,
    )
    expect(updated).toBe(true)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].name).toBe('Утренняя газета')
    expect(tasks[0].cron).toBe('0 9 * * *')
    expect(tasks[0].createdAt).toBe(1_000)
    expect(tasks[0].lastFiredAt).toBe(2_000)
  })

  it('очищает название пустой строкой', async () => {
    seedTasks([{ ...SEED[0], name: 'старое название' }])
    await updateCronTask('abcd1234', { name: '   ' }, projectDir)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].name).toBeUndefined()
  })

  it('нормализует название при чтении: обрезает пробелы, пустое и не-строка отбрасываются', async () => {
    seedTasks([
      { ...SEED[0], name: '  сводка  ' },
      { ...SEED[0], id: 'bbbb2222', name: '' },
      { ...SEED[0], id: 'cccc3333', name: 42 },
    ])
    const tasks = await readCronTasks(projectDir)
    const byId = new Map(tasks.map(t => [t.id, t]))
    expect(byId.get('abcd1234')?.name).toBe('сводка')
    expect(byId.get('bbbb2222')?.name).toBeUndefined()
    expect(byId.get('cccc3333')?.name).toBeUndefined()
  })

  it('название не мешает правке промпта и переживает её', async () => {
    seedTasks([{ ...SEED[0], name: 'газета' }])
    await updateCronTask('abcd1234', { prompt: 'новый промпт' }, projectDir)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].name).toBe('газета')
    expect(tasks[0].prompt).toBe('новый промпт')
  })
})

describe('updateCronTask', () => {
  it('изменяет промпт и сохраняет якорь расписания', async () => {
    const updated = await updateCronTask(
      'abcd1234',
      { prompt: 'новый промпт' },
      projectDir,
    )
    expect(updated).toBe(true)
    const tasks = await readCronTasks(projectDir)
    expect(tasks).toHaveLength(1)
    expect(tasks[0].prompt).toBe('новый промпт')
    expect(tasks[0].cron).toBe('0 9 * * *')
    expect(tasks[0].createdAt).toBe(1_000)
    expect(tasks[0].lastFiredAt).toBe(2_000)
    expect(tasks[0].recurring).toBe(true)
  })

  it('сбрасывает якорь при смене cron', async () => {
    const before = Date.now()
    const updated = await updateCronTask(
      'abcd1234',
      { cron: '30 12 * * *' },
      projectDir,
    )
    expect(updated).toBe(true)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].cron).toBe('30 12 * * *')
    expect(tasks[0].createdAt).toBeGreaterThanOrEqual(before)
    expect(tasks[0].lastFiredAt).toBeUndefined()
  })

  it('нормализует пробелы в cron', async () => {
    await updateCronTask('abcd1234', { cron: '  30   12 *   *  * ' }, projectDir)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].cron).toBe('30 12 * * *')
  })

  it('отклоняет некорректный cron и не меняет файл', async () => {
    await expect(
      updateCronTask('abcd1234', { cron: 'not-a-cron' }, projectDir),
    ).rejects.toThrow(/cron/i)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].cron).toBe('0 9 * * *')
  })

  it('возвращает false для неизвестного id и не трогает файл', async () => {
    const updated = await updateCronTask('nope0000', { prompt: 'x' }, projectDir)
    expect(updated).toBe(false)
    const tasks = await readCronTasks(projectDir)
    expect(tasks).toHaveLength(1)
    expect(tasks[0].prompt).toBe(SEED[0].prompt)
  })

  it('переключает recurring в обе стороны', async () => {
    await updateCronTask('abcd1234', { recurring: false }, projectDir)
    expect((await readCronTasks(projectDir))[0].recurring).toBeUndefined()
    await updateCronTask('abcd1234', { recurring: true }, projectDir)
    expect((await readCronTasks(projectDir))[0].recurring).toBe(true)
  })

  it('сохраняет флаг permanent и сессионные задачи не затрагивает', async () => {
    seedTasks([{ ...SEED[0], permanent: true }])
    const updated = await updateCronTask(
      'abcd1234',
      { prompt: 'изменён' },
      projectDir,
    )
    expect(updated).toBe(true)
    const tasks = await readCronTasks(projectDir)
    expect(tasks[0].permanent).toBe(true)
    expect(tasks[0].prompt).toBe('изменён')
  })
})
