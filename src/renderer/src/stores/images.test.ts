import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi } from '@shared/ipc'
import { createEmptyBoard, type Board, type ImageObject } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'

const inspect = vi.hoisted(() => vi.fn())
vi.mock('@/lib/image-assets', () => ({
  inspectPicture: inspect,
  registerAsset: vi.fn(),
  assetBytes: vi.fn(),
}))

const HASH = 'a'.repeat(64)
const picture = new Uint8Array([1, 2, 3])
const board = (): Board => ({
  ...createEmptyBoard(),
  pages: [{ id: 'p1', type: 'blank', template: 'plain', size: [600, 800], rotation: 0 }],
})
const images = (): ImageObject[] =>
  useNotebookStore().board!.objects.filter((o): o is ImageObject => o.type === 'image')

let addAsset: ReturnType<typeof vi.fn>

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  inspect.mockReset()
  inspect.mockResolvedValue({ mime: 'image/png', width: 3000, height: 1500 })
  addAsset = vi.fn(async () => HASH)
  window.api = {
    createNotebook: vi.fn(async () => ({
      id: 'n1',
      path: null,
      board: board(),
      sources: {},
      assets: {},
    })),
    closeNotebook: vi.fn(async () => {}),
    addNotebookAsset: addAsset,
    clearClipboard: vi.fn(async () => {}),
  } as unknown as InkfoldApi
  await useNotebookStore().create()
})

describe('inserting pictures', () => {
  it('places a picture shrunk to fit and selects it, as one undo step', async () => {
    const selection = useSelectionStore()
    expect(await selection.insertImages([picture])).toBe(0)
    expect(images()).toHaveLength(1)
    expect(images()[0]).toMatchObject({ asset: HASH, mime: 'image/png', width: 360, height: 180 })
    expect(useInkStore().tool).toBe('lasso')
    expect(selection.objects.map((o) => o.id)).toEqual([images()[0]!.id])
    expect(useNotebookStore().assets[HASH]).toEqual(picture)

    useNotebookStore().undo()
    expect(images()).toHaveLength(0)
    useNotebookStore().redo()
    expect(images()).toHaveLength(1)
  })

  it('skips what is not a picture and reports how many', async () => {
    inspect.mockResolvedValueOnce(null)
    const selection = useSelectionStore()
    expect(await selection.insertImages([picture, picture])).toBe(1)
    expect(images()).toHaveLength(1)
  })

  it('asks for nothing when there is nothing usable', async () => {
    inspect.mockResolvedValue(null)
    const selection = useSelectionStore()
    expect(await selection.insertImages([picture])).toBe(1)
    expect(addAsset).not.toHaveBeenCalled()
    expect(useNotebookStore().canUndo).toBe(false)
  })

  it('steps several pictures aside so none hides another', async () => {
    await useSelectionStore().insertImages([picture, picture])
    const [a, b] = images()
    expect(b!.x).toBeGreaterThan(a!.x)
    expect(b!.y).toBeGreaterThan(a!.y)
    expect(a!.asset).toBe(b!.asset)
  })

  it('turns the selected pictures a quarter turn around their centers', async () => {
    const selection = useSelectionStore()
    await selection.insertImages([picture])
    const before = images()[0]!
    selection.rotateImages(90)
    const after = images()[0]!
    expect(after).toMatchObject({ rotation: 90, width: before.height, height: before.width })
    expect(after.x + after.width / 2).toBeCloseTo(before.x + before.width / 2)
    useNotebookStore().undo()
    expect(images()[0]).toEqual(before)
  })
})
