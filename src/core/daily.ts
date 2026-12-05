/** Günlük notun başlığı: yerel tarihe göre YYYY-AA-GG (saat dilimi kaymasın diye toISOString kullanılmaz) */
export function dailyNoteTitle(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
