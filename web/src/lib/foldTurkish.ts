/**
 * Lowercases with Turkish rules and drops the dots and cedillas, so "corba" finds "Çorbası" and
 * "IZGARA" finds "ızgara". Without the Turkish locale, "I".toLowerCase() would give "i" and miss "ı".
 */
export function foldTurkish(text: string): string {
  return text
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    // Brands: "McDonald's" is typed "mcdonalds", "Coca-Cola" as "coca cola"
    .replace(/['’`]/g, '')
    .replace(/[-/&.,()+]/g, ' ')
}
