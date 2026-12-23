import { afterEach, describe, expect, it, vi } from 'vitest'
import { installAndroidShell } from './androidShell'
import { saveFile } from './download'
import { isStandalone } from './platform'

const shell = () => {
  const bridge = { share: vi.fn(), keepScreenOn: vi.fn(), saveFile: vi.fn() }
  vi.stubGlobal('LiftLogAndroid', bridge)
  return bridge
}

describe('inside the Android app', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'share')
  })

  it('shares through the app', async () => {
    const bridge = shell()
    installAndroidShell()
    await navigator.share({ text: 'Bench 80 kg' })
    expect(bridge.share).toHaveBeenCalledWith('Bench 80 kg')
  })

  it('saves files through the app, letters included', async () => {
    const bridge = shell()
    expect(await saveFile(new Blob(['çekiş'], { type: 'text/csv;charset=utf-8' }), 'antrenman.csv')).toBe('downloaded')
    const [name, type, base64] = bridge.saveFile.mock.calls[0]
    expect([name, type]).toEqual(['antrenman.csv', 'text/csv'])
    expect(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))).toBe('çekiş')
  })

  it('counts as installed', () => {
    shell()
    expect(isStandalone()).toBe(true)
  })

  it('leaves a browser as it is', () => {
    installAndroidShell()
    expect('share' in navigator).toBe(false)
  })
})
