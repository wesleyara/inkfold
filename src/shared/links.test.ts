import { describe, expect, it } from 'vitest'
import { externalUrl, firstPagesBySource } from './links'
import type { NotebookPage } from './notebook'

describe('externalUrl', () => {
  it.each(['http://example.com/', 'https://example.com/a?b=1', 'mailto:a@example.com'])(
    'allows %s',
    (url) => expect(externalUrl(url)).toBe(url),
  )

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'data:text/html,x',
    'ftp://example.com',
    'smb://host/share',
    'other.pdf',
    '//example.com',
    '',
    undefined,
  ])('refuses %s', (url) => expect(externalUrl(url)).toBeNull())
})

describe('firstPagesBySource', () => {
  it('keeps the first notebook page of each source page', () => {
    const pdf = (source: string, sourcePage: number): NotebookPage => ({
      id: `${source}-${sourcePage}-${Math.random()}`,
      type: 'pdf',
      source,
      sourcePage,
      rotation: 0,
    })
    const blank: NotebookPage = {
      id: 'b',
      type: 'blank',
      template: 'plain',
      size: [10, 10],
      rotation: 0,
    }
    const map = firstPagesBySource([blank, pdf('a', 2), pdf('b', 2), pdf('a', 2), pdf('a', 1)])
    expect([...map.get('a')!]).toEqual([
      [2, 1],
      [1, 4],
    ])
    expect(map.get('b')!.get(2)).toBe(2)
  })
})
