// currentSlashWord / matchCommands / completeSlashWord: подсказка команд.

import { describe, expect, it } from 'bun:test'
import {
  completeSlashWord,
  currentSlashWord,
  matchCommands,
  wordBounds,
} from './commandHint.js'

const NAMES = ['automations', 'model', 'triggers', 'connect', 'exit']

describe('wordBounds', () => {
  it('слово под кареткой', () => {
    expect(wordBounds('сделай /trig', 11)).toEqual({ start: 7, end: 12 })
    expect(wordBounds('/trig', 5)).toEqual({ start: 0, end: 5 })
    expect(wordBounds('ab cd', 5)).toEqual({ start: 3, end: 5 })
  })

  it('каретка на пробеле — пустое слово', () => {
    expect(wordBounds('/cmd ', 5)).toEqual({ start: 5, end: 5 })
  })
})

describe('currentSlashWord', () => {
  it('набираемое слово с /', () => {
    expect(currentSlashWord('сделай /trig', 11)).toBe('/trig')
    expect(currentSlashWord('/aut', 4)).toBe('/aut')
    // каретка в середине слова
    expect(currentSlashWord('/triggers арг', 4)).toBe('/triggers')
  })

  it('не подсказывает: закрытое пробелом, обычное слово, пусто', () => {
    expect(currentSlashWord('/cmd арг', 5)).toBeUndefined()
    expect(currentSlashWord('обычный текст', 8)).toBeUndefined()
    expect(currentSlashWord('/', 1)).toBeUndefined()
    expect(currentSlashWord('', 0)).toBeUndefined()
  })
})

describe('matchCommands', () => {
  it('префикс без учёта регистра, отсортировано, лимит', () => {
    expect(matchCommands('/trig', NAMES)).toEqual(['triggers'])
    expect(matchCommands('/TRIG', NAMES)).toEqual(['triggers'])
    expect(matchCommands('/e', NAMES)).toEqual(['exit'])
    expect(
      matchCommands('/c', ['connect', 'clear', 'copy', 'compact', 'config', 'cost']),
    ).toEqual(['clear', 'compact', 'config', 'connect', 'copy'])
  })

  it('без совпадений — пусто', () => {
    expect(matchCommands('/неттакой', NAMES)).toEqual([])
  })
})

describe('completeSlashWord', () => {
  it('заменяет слово на команду с пробелом, каретка за ним', () => {
    expect(completeSlashWord('сделай /trig', 11, 'triggers')).toEqual({
      value: 'сделай /triggers ',
      cursor: 17,
    })
    expect(completeSlashWord('/trig', 5, 'triggers')).toEqual({
      value: '/triggers ',
      cursor: 10,
    })
  })

  it('дополняет в середине слова и хвост после него не теряется', () => {
    // каретка в середине слова «/trig»: слово = /trig (границы по пробелам)
    expect(completeSlashWord('/trig и остальное', 3, 'triggers')).toEqual({
      value: '/triggers  и остальное',
      cursor: 10,
    })
  })
})
