import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSortable } from './useSortable'

const ROW = 50

function List({ onMove }: { onMove: (from: number, to: number) => void }) {
  const ids = [1, 2, 3]
  const sortable = useSortable(ids, onMove)
  return (
    <ul>
      {ids.map((id, index) => (
        <li key={id} data-index={index} {...sortable.itemProps(id)}>
          <button {...sortable.handleProps(id)}>{`handle ${id}`}</button>
        </li>
      ))}
    </ul>
  )
}

/** Holds a row at its middle, moves the finger by whole pixels and lets go. */
function drag(row: number, byPx: number) {
  const start = (row - 0.5) * ROW
  fireEvent.pointerDown(screen.getByText(`handle ${row}`), { button: 0, clientY: start })
  fireEvent.pointerMove(window, { clientY: start + byPx })
  fireEvent.pointerUp(window, { clientY: start + byPx })
}

describe('dragging a row', () => {
  // jsdom lays nothing out: every row is 50 px high, one below the other
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = Number(this.dataset.index ?? 0) * ROW
      return new DOMRect(0, top, 300, ROW)
    })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it.each([
    ['the last row to the very top', 3, -2 * ROW, [2, 0]],
    ['the first row to the very bottom, also when dragged past it', 1, 5 * ROW, [0, 2]],
    ['one place up', 3, -0.6 * ROW, [2, 1]],
  ])('moves %s', (_, row, byPx, move) => {
    const onMove = vi.fn()
    render(<List onMove={onMove} />)
    drag(row, byPx)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(...move)
  })

  it('puts a row back that was barely moved', () => {
    const onMove = vi.fn()
    render(<List onMove={onMove} />)
    drag(2, 0.3 * ROW)
    expect(onMove).not.toHaveBeenCalled()
  })
})
