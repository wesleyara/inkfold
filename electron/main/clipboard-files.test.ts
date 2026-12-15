import { describe, expect, it } from 'vitest'
import { pathsFromUris, picturePaths } from './clipboard-files'

describe('pathsFromUris', () => {
  it('reads a uri-list, decoding names and skipping comments', () => {
    expect(
      pathsFromUris(
        '# copied\r\nfile:///home/ana/My%20Pics/a%C3%A7a%C3%AD.png\r\nhttps://x.org/y.png\r\n',
      ),
    ).toEqual(['/home/ana/My Pics/açaí.png'])
  })

  it("reads GNOME's copied-files format, which starts with the action", () => {
    expect(pathsFromUris('copy\nfile:///tmp/a.png\nfile:///tmp/b.jpg')).toEqual([
      '/tmp/a.png',
      '/tmp/b.jpg',
    ])
  })

  it('handles localhost, Windows drives and broken escapes', () => {
    expect(pathsFromUris('file://localhost/tmp/a.png')).toEqual(['/tmp/a.png'])
    expect(pathsFromUris('file:///C:/Users/ana/a.png')).toEqual(['C:/Users/ana/a.png'])
    expect(pathsFromUris('file:///tmp/%E0%A4%A.png')).toEqual([])
  })
})

describe('picturePaths', () => {
  it('keeps picture formats, whatever the case', () => {
    expect(
      picturePaths(['/a/b.PNG', '/a/c.pdf', '/a/d.webp', '/a/e', '/a/f.SVG', '/a/g.jpeg']),
    ).toEqual(['/a/b.PNG', '/a/d.webp', '/a/f.SVG', '/a/g.jpeg'])
  })

  it('lists a file once when several formats name it', () => {
    const uriList = pathsFromUris('file:///tmp/a.png\nfile:///tmp/b.png')
    const gnome = pathsFromUris('copy\nfile:///tmp/a.png\nfile:///tmp/b.png')
    expect(picturePaths([...uriList, ...gnome])).toEqual(['/tmp/a.png', '/tmp/b.png'])
  })
})
