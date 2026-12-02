// Les dates sont des chaînes 'AAAA-MM-JJ', format des colonnes DATE et de <input type="date">.
// Elles se comparent directement avec < et >. Les calculs se font en UTC : aucun décalage horaire.

const DAY_MS = 86_400_000

function toDate(iso: string): Date {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date
}

const fromDate = (date: Date) => date.toISOString().slice(0, 10)

// Refuse aussi les dates inexistantes comme le 31 février
export function isValidDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && fromDate(toDate(iso)) === iso
}

// Date du jour selon l'horloge locale de l'utilisateur
export function todayDate(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export function addDays(iso: string, count: number): string {
  return fromDate(new Date(toDate(iso).getTime() + count * DAY_MS))
}

export function daysInMonth(iso: string): number {
  const date = toDate(iso)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getUTCDate()
}

// Le 31 janvier + 1 mois donne le dernier jour de février
export function addMonths(iso: string, count: number): string {
  const date = toDate(iso)
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + count)
  date.setUTCDate(Math.min(day, daysInMonth(fromDate(date))))
  return fromDate(date)
}

// 0 = lundi, 6 = dimanche
export const weekdayIndex = (iso: string) => (toDate(iso).getUTCDay() + 6) % 7

export const isWeekend = (iso: string) => weekdayIndex(iso) >= 5

// Dimanche de Pâques (algorithme de Meeus)
function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return fromDate(toDate(`${year}-${month}-${day}`))
}

// Jours fériés de France métropolitaine
function publicHolidays(year: number): Map<string, string> {
  const easter = easterSunday(year)
  const y = String(year).padStart(4, '0')

  return new Map([
    [`${y}-01-01`, 'jour de l’an'],
    [addDays(easter, 1), 'lundi de Pâques'],
    [`${y}-05-01`, 'fête du Travail'],
    [`${y}-05-08`, 'victoire de 1945'],
    [addDays(easter, 39), 'Ascension'],
    [addDays(easter, 50), 'lundi de Pentecôte'],
    [`${y}-07-14`, 'fête nationale'],
    [`${y}-08-15`, 'Assomption'],
    [`${y}-11-01`, 'Toussaint'],
    [`${y}-11-11`, 'armistice de 1918'],
    [`${y}-12-25`, 'Noël'],
  ])
}

export const holidayName = (iso: string) => publicHolidays(Number(iso.slice(0, 4))).get(iso)

// Jours du lundi au vendredi, hors jours fériés, bornes comprises
export function countWorkingDays(start: string, end: string): number {
  if (!isValidDate(start) || !isValidDate(end) || start > end) return 0

  const total = Math.round((toDate(end).getTime() - toDate(start).getTime()) / DAY_MS) + 1
  // Chaque semaine complète compte 5 jours, puis on examine les jours restants
  let count = Math.floor(total / 7) * 5
  for (let offset = 0; offset < total % 7; offset++) {
    if (!isWeekend(addDays(start, offset))) count++
  }
  for (let year = Number(start.slice(0, 4)); year <= Number(end.slice(0, 4)); year++) {
    for (const holiday of publicHolidays(year).keys()) {
      if (holiday >= start && holiday <= end && !isWeekend(holiday)) count--
    }
  }
  return count
}

const longFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const monthFormat = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export const formatDate = (iso: string) => longFormat.format(toDate(iso))
export const formatMonth = (iso: string) => monthFormat.format(toDate(iso))
