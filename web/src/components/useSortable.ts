import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { vibrate } from '../lib/feedback'

interface Drag {
  id: number
  from: number
  to: number
  /** How far the dragged item is drawn from its own place, in px */
  shift: number
  /** Height the others make room for */
  height: number
}

const EDGE_PX = 90
const SCROLL_SPEED = 14

/** The nearest ancestor that scrolls (a sheet), or the page itself. */
function scrollerOf(element: Element): Element {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node
  }
  return document.scrollingElement ?? document.documentElement
}

/**
 * Reordering by dragging a handle, for touch and mouse alike (HTML's own drag and drop does not work on phones).
 * While dragging, `dragging` is set so the list can show compact rows; positions are measured after that change.
 * The up and down arrow keys on a handle move the item too.
 */
export function useSortable(ids: number[], onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const items = useRef(new Map<number, HTMLElement>())
  const active = useRef<{ pointerY: number; stop: (drop: boolean) => void } | null>(null)

  const begin = (id: number, event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || active.current) return
    event.preventDefault()
    const from = ids.indexOf(id)
    const handle = event.currentTarget
    handle.setPointerCapture?.(event.pointerId)
    vibrate(12)
    // Rendered now, so what is measured below is the compact list
    flushSync(() => setDrag({ id, from, to: from, shift: 0, height: 0 }))

    const element = items.current.get(id)!
    const list = element.parentElement!
    const listTop = () => list.getBoundingClientRect().top
    const boxes = ids.map((itemId) => {
      const box = items.current.get(itemId)!.getBoundingClientRect()
      return { top: box.top - listTop(), height: box.height }
    })
    const own = boxes[from]
    const next = boxes[from + 1] ?? null
    const previous = boxes[from - 1] ?? null
    const gap = next ? next.top - own.top - own.height : previous ? own.top - previous.top - previous.height : 0
    const scroller = scrollerOf(list)
    let current: Drag = { id, from, to: from, shift: 0, height: own.height + gap }
    let frame = 0

    const update = () => {
      // The dragged row's middle stays under the finger, whatever the list did when it became compact
      const top = active.current!.pointerY - listTop() - own.height / 2
      const last = boxes.at(-1)!
      const shift = Math.min(last.top + last.height - own.height, Math.max(boxes[0].top, top)) - own.top
      // Its leading edge decides, not its middle: that one can never get past the middle of the first or last row
      const upper = own.top + shift
      const lower = upper + own.height
      let to = from
      boxes.forEach((box, i) => {
        const center = box.top + box.height / 2
        if (i < from && upper < center) to = Math.min(to, i)
        if (i > from && lower > center) to = Math.max(to, i)
      })
      if (to !== current.to) vibrate(5)
      current = { ...current, to, shift }
      setDrag(current)
    }
    const tick = () => {
      const y = active.current!.pointerY
      const speed = y < EDGE_PX ? -SCROLL_SPEED : y > window.innerHeight - EDGE_PX ? SCROLL_SPEED : 0
      if (speed !== 0) {
        scroller.scrollTop += speed
        update()
      }
      frame = requestAnimationFrame(tick)
    }
    const onPointerMove = (move: globalThis.PointerEvent) => {
      active.current!.pointerY = move.clientY
      update()
    }
    const onDrop = () => active.current?.stop(true)
    const onCancel = () => active.current?.stop(false)
    active.current = {
      pointerY: event.clientY,
      stop: (drop) => {
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onDrop)
        window.removeEventListener('pointercancel', onCancel)
        active.current = null
        // In one render, so the list never flashes the old order
        flushSync(() => {
          setDrag(null)
          if (drop && current.to !== from) onMove(from, current.to)
        })
        // The compact list was shorter; bring the moved item back into view
        items.current.get(id)?.scrollIntoView?.({ block: 'nearest' })
      },
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onDrop)
    window.addEventListener('pointercancel', onCancel)
    update()
    frame = requestAnimationFrame(tick)
  }

  const itemStyle = (id: number): CSSProperties | undefined => {
    if (!drag || drag.height === 0) return undefined
    if (id === drag.id) return { transform: `translateY(${drag.shift}px)`, zIndex: 2, position: 'relative' }
    const index = ids.indexOf(id)
    const makesRoom = index > drag.from && index <= drag.to ? -1 : index < drag.from && index >= drag.to ? 1 : 0
    return { transform: `translateY(${makesRoom * drag.height}px)`, transition: 'transform 0.18s' }
  }

  return {
    dragging: drag?.id ?? null,
    itemProps: (id: number) => ({
      ref: (element: HTMLElement | null) => {
        if (element) items.current.set(id, element)
        else items.current.delete(id)
      },
      style: itemStyle(id),
    }),
    handleProps: (id: number) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(id, event),
      onKeyDown: (event: KeyboardEvent) => {
        const offset = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
        const from = ids.indexOf(id)
        if (offset === 0 || from + offset < 0 || from + offset >= ids.length) return
        event.preventDefault()
        onMove(from, from + offset)
      },
    }),
  }
}
