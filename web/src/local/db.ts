import { emptyTables, INITIAL_META, TABLE_NAMES, type Meta, type Tables } from './schema'

/**
 * IndexedDB as a small key-value store: one record per table plus one for the bookkeeping. A few years of
 * training is a megabyte or two, so reading a whole table is fast and keeps every query plain TypeScript.
 * Each change runs in a single read-write transaction: it is all or nothing, and two open tabs take turns
 * instead of overwriting each other.
 */
const STORE = 'tables'
const META_KEY = 'meta'

const asPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

export class LocalDb {
  private connection: Promise<IDBDatabase> | null = null
  private listeners = new Set<() => void>()
  private readonly name: string

  /** One database per account, so switching accounts can never mix two people's training */
  constructor(account: string) {
    this.name = `liftlog:${account}`
  }

  private open(): Promise<IDBDatabase> {
    this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => {
        const db = request.result
        // iOS closes connections of apps left in the background; the next call opens a new one
        db.onclose = () => (this.connection = null)
        db.onversionchange = () => {
          db.close()
          this.connection = null
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      this.connection = null
      throw error
    })
    return this.connection
  }

  private async transaction(mode: IDBTransactionMode): Promise<IDBTransaction> {
    try {
      return (await this.open()).transaction(STORE, mode)
    } catch (error) {
      // A connection the system closed without telling us: reopen once
      if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
      this.connection = null
      return (await this.open()).transaction(STORE, mode)
    }
  }

  private static async load(store: IDBObjectStore): Promise<{ tables: Tables; meta: Meta }> {
    const [meta, ...rows] = await Promise.all([META_KEY, ...TABLE_NAMES].map((key) => asPromise(store.get(key))))
    const tables = emptyTables()
    TABLE_NAMES.forEach((name, i) => {
      if (rows[i]) (tables[name] as unknown) = rows[i]
    })
    return { tables, meta: { ...INITIAL_META, ...(meta as Meta | undefined) } }
  }

  async read(): Promise<{ tables: Tables; meta: Meta }> {
    return LocalDb.load((await this.transaction('readonly')).objectStore(STORE))
  }

  /**
   * Runs `change` on the current tables and saves the ones it replaced. It must be synchronous (IndexedDB
   * commits as soon as it is left waiting) and must replace arrays rather than edit them, which is also how the
   * changed tables are found. If it throws, nothing is saved.
   */
  async write<T>(change: (tables: Tables, meta: Meta) => T, options: { countsAsChange?: boolean } = {}): Promise<T> {
    const tx = await this.transaction('readwrite')
    const store = tx.objectStore(STORE)
    const finished = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('The change was not saved'))
    })
    // Handled below; this only keeps an abort from also being reported as an unhandled rejection
    finished.catch(() => {})

    const { tables, meta } = await LocalDb.load(store)
    const before = { ...tables }
    let result: T
    try {
      result = change(tables, meta)
    } catch (error) {
      tx.abort()
      throw error
    }
    const changed = TABLE_NAMES.filter((name) => tables[name] !== before[name])
    changed.forEach((name) => store.put(tables[name], name))
    if (changed.length > 0 && options.countsAsChange !== false) meta.changeSeq += 1
    store.put(meta, META_KEY)
    await finished
    if (changed.length > 0) this.listeners.forEach((listener) => listener())
    return result
  }

  onChange(listener: () => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
}
