import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { t } from '../lib/i18n'
import { Sheet } from './Sheet'
import { Stepper } from './Stepper'

const backdrop = () => screen.getByRole('dialog').parentElement!

function renderSheet(keepOpen = false) {
  const onClose = vi.fn()
  render(
    <Sheet title="Add set" onClose={onClose} keepOpen={keepOpen}>
      <input aria-label="reps" />
      <Stepper label="sets" value={1} onMinus={() => {}} onPlus={() => {}} minusLabel="fewer" plusLabel="more" />
    </Sheet>,
  )
  return { onClose, user: userEvent.setup() }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Sheet', () => {
  it('only puts the keyboard away when tapped outside while typing', async () => {
    const { onClose, user } = renderSheet()
    await user.click(screen.getByLabelText('reps'))
    await user.click(backdrop())
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('reps')).not.toHaveFocus()
    // Nothing is being typed now, so the next tap closes it
    await user.click(backdrop())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('never throws typed values away on a tap outside; the ✕ still closes', async () => {
    const { onClose, user } = renderSheet(true)
    await user.click(backdrop())
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: t.close }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps the keyboard open while the set count is changed', async () => {
    const { user } = renderSheet()
    await user.click(screen.getByLabelText('reps'))
    await user.click(screen.getByRole('button', { name: 'more' }))
    expect(screen.getByLabelText('reps')).toHaveFocus()
  })

  it('shrinks to the part of the screen above the keyboard', () => {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 })
    vi.stubGlobal('visualViewport', viewport)
    renderSheet()
    expect(backdrop().style.height).toBe('')
    viewport.height = window.innerHeight - 300
    act(() => void fireEvent(viewport as unknown as Window, new Event('resize')))
    expect(backdrop().style.height).toBe(`${window.innerHeight - 300}px`)
    viewport.height = window.innerHeight
    act(() => void fireEvent(viewport as unknown as Window, new Event('resize')))
    expect(backdrop().style.height).toBe('')
  })
})
