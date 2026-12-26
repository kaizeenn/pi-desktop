import text from './en.txt?raw'

// Bahasa Indonesia adalah bahasa sumber; en.txt berisi `Indonesia|English` per baris.
const en = new Map(text.trim().split('\n').map((line) => line.split('|') as [string, string]))
let english = false
export const setLanguage = (lang: 'id' | 'en') => void (english = lang === 'en')
export function t(s: string): string {
  // Data dari pi bisa belum lengkap; teks kosong tidak boleh menjatuhkan tampilan.
  if (!english || !s) return s ?? ''
  // Pesan kesalahan dari Rust berbentuk `Penjelasan: rincian`; rinciannya dibiarkan.
  const colon = s.indexOf(': ')
  return en.get(s) ?? (colon > 0 ? (en.get(s.slice(0, colon)) ?? s.slice(0, colon)) + s.slice(colon) : s)
}
/** Tandai teks yang baru diterjemahkan saat ditampilkan. */
export const tr = (s: string) => s
