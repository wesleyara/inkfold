import { describe, expect, it } from 'vitest'
import { History } from './history'

function counter() {
  const state = { value: 0 }
  const add = (n: number) => {
    state.value += n
    return { label: `add ${n}`, undo: () => (state.value -= n), redo: () => (state.value += n) }
  }
  return { state, add }
}

describe('History', () => {
  it('undoes and redoes in order', () => {
    const history = new History()
    const { state, add } = counter()
    history.push(add(1))
    history.push(add(10))
    expect(history.undo()?.label).toBe('add 10')
    expect(state.value).toBe(1)
    expect(history.undo()?.label).toBe('add 1')
    expect(state.value).toBe(0)
    expect(history.undo()).toBeNull()
    expect(history.redo()?.label).toBe('add 1')
    expect(history.redo()?.label).toBe('add 10')
    expect(state.value).toBe(11)
    expect(history.redo()).toBeNull()
  })

  it('drops the redo branch when a new edit is recorded', () => {
    const history = new History()
    const { add } = counter()
    history.push(add(1))
    history.undo()
    expect(history.canRedo).toBe(true)
    history.push(add(2))
    expect(history.canRedo).toBe(false)
  })

  it('forgets the oldest edits past the limit', () => {
    const history = new History(2)
    const { state, add } = counter()
    history.push(add(1))
    history.push(add(2))
    history.push(add(3))
    history.undo()
    history.undo()
    expect(history.canUndo).toBe(false)
    expect(state.value).toBe(1)
  })

  it('clears everything', () => {
    const history = new History()
    const { add } = counter()
    history.push(add(1))
    history.clear()
    expect(history.canUndo).toBe(false)
    expect(history.canRedo).toBe(false)
  })
})
