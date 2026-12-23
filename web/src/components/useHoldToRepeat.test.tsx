import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useHoldToRepeat } from './useHoldToRepeat'

function Plus({ onStep }: { onStep: () => void }) {
  return <button {...useHoldToRepeat(onStep)}>+</button>
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('steps once for a tap', () => {
  const step = vi.fn()
  render(<Plus onStep={step} />)
  const button = screen.getByRole('button')
  fireEvent.pointerDown(button)
  fireEvent.pointerUp(button)
  fireEvent.click(button)
  act(() => void vi.advanceTimersByTime(2000))
  expect(step).toHaveBeenCalledTimes(1)
})

it('repeats faster while held, and stops on release without an extra step', () => {
  const step = vi.fn()
  render(<Plus onStep={step} />)
  const button = screen.getByRole('button')
  fireEvent.pointerDown(button)
  act(() => void vi.advanceTimersByTime(1000))
  const firstSecond = step.mock.calls.length
  act(() => void vi.advanceTimersByTime(1000))
  expect(step.mock.calls.length - firstSecond).toBeGreaterThan(firstSecond)
  fireEvent.pointerUp(button)
  const held = step.mock.calls.length
  fireEvent.click(button)
  act(() => void vi.advanceTimersByTime(1000))
  expect(step).toHaveBeenCalledTimes(held)
})
