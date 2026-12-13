import { describe, expect, it } from 'vitest'
import { cleanNotebookName, validateNotebookName } from './notebook-name'

describe('validateNotebookName', () => {
  it('accepts ordinary names', () => {
    for (const name of ['Physics', 'Cálculo II (cópia)', '笔记 1', 'v1.2 notes', 'console']) {
      expect(validateNotebookName(name)).toBeNull()
    }
  })

  it('reports an empty name, also when only the extension was typed', () => {
    for (const name of ['', '   ', '.inkfold']) expect(validateNotebookName(name)).toBe('empty')
  })

  it('refuses names that are not portable file names', () => {
    const names = [
      'a/b',
      'a\\b',
      'a:b',
      'what?',
      'tab\there',
      '..',
      '.hidden',
      'dot.',
      'CON',
      'com1.x',
    ]
    for (const name of [...names, 'é'.repeat(101)]) {
      expect(validateNotebookName(name), name).toBe('invalid')
    }
  })

  it('drops spaces and a typed extension', () => {
    expect(cleanNotebookName('  Physics.INKFOLD ')).toBe('Physics')
  })
})
