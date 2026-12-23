/**
 * The Android app shows these pages in a WebView, which has no share sheet, no downloads and no screen lock control.
 * The app hands those in as `LiftLogAndroid` (android/standalone, NativeBridge.kt); everywhere else it is missing.
 */
export interface AndroidShell {
  share(text: string): void
  keepScreenOn(on: boolean): void
  saveFile(name: string, mimeType: string, base64: string): void
}

export const androidShell = (): AndroidShell | null => (window as { LiftLogAndroid?: AndroidShell }).LiftLogAndroid ?? null

/** Gives the page the share function a browser would have, so the screens need not know where they run. */
export function installAndroidShell() {
  const shell = androidShell()
  if (!shell || 'share' in navigator) return
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async ({ text, url }: ShareData) => shell.share([text, url].filter(Boolean).join('\n')),
  })
}

/** The bridge only takes text, so the file crosses as base64. */
export async function saveWithShell(shell: AndroidShell, blob: Blob, filename: string) {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  // The type without parameters: Android's Downloads does not know "text/csv;charset=utf-8"
  shell.saveFile(filename, blob.type.split(';')[0] || 'application/octet-stream', dataUrl.slice(dataUrl.indexOf(',') + 1))
}
