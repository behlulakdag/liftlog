import { useEffect, useState } from 'react'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
}

/** ⋮ button with a small list of actions; a tap anywhere else or Escape closes it. */
export function Menu({ label, items, small = false }: { label: string; items: MenuItem[]; small?: boolean }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className={open ? 'menu-anchor open' : 'menu-anchor'}>
      <button type="button" className={small ? 'icon-btn small' : 'icon-btn'} onClick={() => setOpen(!open)} aria-label={label} aria-expanded={open}>
        ⋮
      </button>
      {open && (
        <>
          <div className="menu-outside" onClick={() => setOpen(false)} />
          <div className="menu">
            {items.map((item) => (
              <button
                type="button"
                key={item.label}
                className={item.danger ? 'danger' : undefined}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
