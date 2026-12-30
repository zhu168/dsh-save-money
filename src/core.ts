/**
 * dsh-save-money — Pure scheduling/time logic (single source of truth).
 *
 * All timezone conversion, window matching and validation helpers live here as
 * plain exported functions so they can be unit-tested (tests/core.test.js) and
 * are inlined into the Host plugin body at build time (scripts/build.js).
 * Nothing in this module touches Cordis, services, or the sandbox.
 */

export interface TimeWindow {
  pauseAt: string
  resumeAt: string
  days?: number[]
  timezone?: string
}

export interface WallClock {
  y: number
  mo: number
  d: number
  weekday: number
  minutes: number
}

export interface NextPause {
  dayOffset: number
  minutes: number
}

/** Convert a Date to wall-clock components in the given IANA timezone. */
export function wallClock(tz: string, date: Date): WallClock {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const parts: Record<string, string> = {}
  for (const p of f.formatToParts(date)) parts[p.type] = p.value
  const y = Number(parts.year), mo = Number(parts.month), d = Number(parts.day)
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  return { y, mo, d, weekday, minutes }
}

/** Parse "HH:mm" into minutes-of-day, or null when invalid. */
export function parseHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim())
  if (!m) return null
  const h = Number(m[1]), mi = Number(m[2])
  if (h > 23 || mi > 59) return null
  return h * 60 + mi
}

/** Sunday (0) → 7 so ISO weekday numbering is 1..7. */
export function dowNum(wd: number): number { return wd === 0 ? 7 : wd }

/** True when the window is active at the given wall-clock time. */
export function windowMatchesAt(w: TimeWindow, wc: WallClock): boolean {
  if (w.days && w.days.length && !w.days.includes(dowNum(wc.weekday))) return false
  const p = parseHHMM(w.pauseAt), r = parseHHMM(w.resumeAt)
  if (p === null || r === null || p === r) return false
  const m = wc.minutes
  if (p < r) return m >= p && m < r
  return m >= p || m < r
}

/** Next pause offset (in days and minutes-of-day) for a window, or null. */
export function nextPause(w: TimeWindow, tz: string, wc: WallClock): NextPause | null {
  const p = parseHHMM(w.pauseAt), r = parseHHMM(w.resumeAt)
  if (p === null || r === null || p === r) return null
  for (let off = 0; off <= 8; off++) {
    const d = new Date(Date.UTC(wc.y, wc.mo - 1, wc.d + off))
    const wd = dowNum(d.getUTCDay())
    if (w.days && w.days.length && !w.days.includes(wd)) continue
    if (off === 0) {
      if (p > wc.minutes) return { dayOffset: 0, minutes: p }
      continue
    }
    return { dayOffset: off, minutes: p }
  }
  return null
}

/**
 * Convert a wall-clock HH:mm on a given date to an epoch-ms UTC instant.
 * Robust for any real offset (incl. ±12/±13h like Pacific/Auckland): first
 * align the wall-clock DATE (full-day steps), then align the minutes within
 * that day — forward-only stepping would cross days for large offsets.
 */
export function wallToUTC(tz: string, y: number, mo: number, d: number, hhmm: number): number {
  let ms = Date.UTC(y, mo - 1, d, Math.floor(hhmm / 60), hhmm % 60)
  const targetDay = Date.UTC(y, mo - 1, d)
  for (let i = 0; i < 8; i++) {
    const w = wallClock(tz, new Date(ms))
    if (w.y === y && w.mo === mo && w.d === d && w.minutes === hhmm) return ms
    const curDay = Date.UTC(w.y, w.mo - 1, w.d)
    const dayDiff = Math.round((curDay - targetDay) / 86400000)
    if (dayDiff !== 0) {
      ms -= dayDiff * 86400000
      continue
    }
    ms += (hhmm - w.minutes) * 60000
  }
  return ms
}

/** Format minutes-of-day as "HH:mm" (zero-padded). */
export function formatHHMM(m: number): string {
  const h = Math.floor(m / 60)
  const mi = m % 60
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0')
}

/**
 * Convert a wall-clock HH:mm from one IANA timezone to another, using the
 * given reference date (default: now) so real timezone rules apply
 * (daylight-saving aware). The result keeps the same absolute instant:
 * Beijing 08:58 on a summer day becomes London 01:58, on a winter day 00:58.
 */
export function convertHHMM(tzFrom: string, tzTo: string, hhmm: number, ref?: Date): number {
  const date = ref || new Date()
  const wc = wallClock(tzFrom, date)
  const ms = wallToUTC(tzFrom, wc.y, wc.mo, wc.d, hhmm)
  return wallClock(tzTo, new Date(ms)).minutes
}

/**
 * UTC offset of a timezone at the given instant, in minutes (DST-aware).
 * Correct at minute precision: interpret the timezone's wall-clock minute as
 * if it were UTC, and subtract the real UTC instant that wall-clock minute
 * maps to. E.g. Asia/Shanghai -> 480, Europe/London -> 60 in summer / 0 in
 * winter, America/New_York -> -240 in summer / -300 in winter.
 */
export function utcOffsetMinutes(tz: string, date: Date): number {
  const wc = wallClock(tz, date)
  const tzMs = wallToUTC(tz, wc.y, wc.mo, wc.d, wc.minutes)
  const utcMs = Date.UTC(wc.y, wc.mo - 1, wc.d, Math.floor(wc.minutes / 60), wc.minutes % 60)
  return Math.round((utcMs - tzMs) / 60000)
}

/** True when the string is a valid IANA timezone name. */
export function isValidTz(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch (e) { return false }
}

/** Window as half-open minute ranges (handles midnight-crossing). */
function rangesOf(w: TimeWindow): [number, number][] {
  const p = parseHHMM(w.pauseAt)!, r = parseHHMM(w.resumeAt)!
  if (p < r) return [[p, r]]
  return [[p, 1440], [0, r]]
}

function rangesIntersect(a: [number, number][], b: [number, number][]): boolean {
  for (const sa of a) for (const sb of b) {
    if (sa[0] < sb[1] && sb[0] < sa[1]) return true
  }
  return false
}

function daysOverlap(a: TimeWindow, b: TimeWindow): boolean {
  const da = (a.days && a.days.length) ? a.days : [1, 2, 3, 4, 5, 6, 7]
  const db = (b.days && b.days.length) ? b.days : [1, 2, 3, 4, 5, 6, 7]
  return da.some((d) => db.includes(d))
}

export interface ValidationResult {
  ok: boolean
  error?: string
}

/**
 * Validate a windows array: shape, HH:mm syntax, pause != resume, IANA
 * timezone, days 1-7, and same-timezone overlap (incl. midnight-crossing and
 * weekday-intersection cases).
 */
export function validateWindows(windows: TimeWindow[], defaultTz: string): ValidationResult {
  if (!Array.isArray(windows)) return { ok: false, error: 'windows must be an array' }
  for (const w of windows) {
    if (!w || typeof w !== 'object') return { ok: false, error: 'window must be an object' }
    if (parseHHMM(w.pauseAt) === null || parseHHMM(w.resumeAt) === null) {
      return { ok: false, error: 'bad HH:mm in window ' + JSON.stringify(w) }
    }
    if (parseHHMM(w.pauseAt) === parseHHMM(w.resumeAt)) {
      return { ok: false, error: 'pauseAt == resumeAt in window ' + JSON.stringify(w) }
    }
    if (w.timezone !== undefined && !isValidTz(w.timezone)) {
      return { ok: false, error: 'invalid IANA timezone: ' + w.timezone }
    }
    if (w.days !== undefined && (!Array.isArray(w.days) || !w.days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7))) {
      return { ok: false, error: 'days must be array of 1-7' }
    }
  }
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      const a = windows[i], b = windows[j]
      const aTz = a.timezone || defaultTz, bTz = b.timezone || defaultTz
      if (aTz !== bTz) continue
      if (!daysOverlap(a, b)) continue
      if (rangesIntersect(rangesOf(a), rangesOf(b))) {
        return { ok: false, error: 'overlapping windows: ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b) }
      }
    }
  }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Countdown timer helpers (client-side display; pure and unit-tested)
//
// DeepShift-style live countdown for the save-money header badge and banner:
// the client computes the next pause/resume boundary from the status snapshot
// it already polls (config windows + state + window + endWindowUntil), so the
// host contract stays unchanged. All wall-clock math reuses the helpers above
// (timezone/DST aware, midnight-crossing safe).
// ---------------------------------------------------------------------------

export interface CountdownBoundary {
  /** Epoch-ms instant of the next state change. */
  at: number
  /** What happens at `at`: a pause window starts, or a paused window ends. */
  action: 'pause' | 'resume'
}

/**
 * Format a remaining duration as a compact, DeepShift-style countdown:
 * `2h 07m 42s`, `07m 42s`, `42s`, `1d 03h 07m 42s`. Rounds UP to whole
 * seconds so a countdown shows `1s` until the boundary and never `0s` a
 * second early; a non-positive/invalid duration clamps to `0s`.
 */
export function formatCountdown(ms: number): string {
  const raw = Number.isFinite(ms) ? ms : 0
  const total = Math.max(0, Math.ceil(raw / 1000))
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad2 = (n: number) => (n < 10 ? '0' + n : String(n))
  if (d > 0) return d + 'd ' + h + 'h ' + pad2(m) + 'm ' + pad2(s) + 's'
  if (h > 0) return h + 'h ' + pad2(m) + 'm ' + pad2(s) + 's'
  if (m > 0) return m + 'm ' + pad2(s) + 's'
  return s + 's'
}

/** True when two window snapshots denote the same configured window. */
function sameWindow(a: any, b: any, defaultTz: string): boolean {
  if (!a || !b) return false
  if (a.pauseAt !== b.pauseAt || a.resumeAt !== b.resumeAt) return false
  const ta = (typeof a.timezone === 'string' && a.timezone) || defaultTz
  const tb = (typeof b.timezone === 'string' && b.timezone) || defaultTz
  return ta === tb
}

/**
 * First occurrence of wall-clock `hhmm` in `tz`, strictly after `afterMs`,
 * scanning at most `maxDays` calendar days ahead of the timezone's today.
 */
function nextWallInstantAfter(tz: string, wc: WallClock, hhmm: number, afterMs: number, maxDays: number): number | null {
  for (let off = 0; off <= maxDays; off++) {
    const base = new Date(Date.UTC(wc.y, wc.mo - 1, wc.d + off))
    const ms = wallToUTC(tz, base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hhmm)
    if (ms > afterMs) return ms
  }
  return null
}

/**
 * Compute the next boundary the header countdown should target:
 * - PAUSED: the active window's resume instant (`action: 'resume'`).
 * - enabled + WARN/NORMAL: the earliest upcoming pause start (`action: 'pause'`)
 *   over the configured windows, honouring the global weekday switch, each
 *   window's own `days` filter, and one-shot "end this save mode" suppression
 *   of the exact current occurrence.
 * - disabled / no windows / unknown config: null (badge shows no countdown).
 *
 * Pure: reads only the status snapshot and `nowMs`. Never throws.
 */
export function nextBoundary(st: any, nowMs: number): CountdownBoundary | null {
  if (!st || typeof st !== 'object' || !Number.isFinite(nowMs)) return null
  const now = new Date(nowMs)
  const cfg = st.config
  const defaultTz = cfg && typeof cfg.timezone === 'string' && cfg.timezone.length > 0 ? cfg.timezone : null

  // Paused: count down to the resume time of the active window. The resume
  // instant is resolved per calendar day (handles midnight-crossing windows
  // such as 23:00-08:00, where "today 08:00" may already be in the past).
  if (st.state === 'PAUSED' && st.window) {
    const w = st.window
    const tz = (typeof w.timezone === 'string' && w.timezone.length > 0) ? w.timezone : defaultTz
    const r = parseHHMM(w.resumeAt)
    if (!tz || r === null) return null
    try {
      const wc = wallClock(tz, now)
      const at = nextWallInstantAfter(tz, wc, r, nowMs, 2)
      return at === null ? null : { at, action: 'resume' }
    } catch (e) {
      return null
    }
  }

  if (st.enabled === false || !cfg || !Array.isArray(cfg.windows) || cfg.windows.length === 0 || !defaultTz) return null

  // Global weekday switch: an array (possibly empty = never pause); absent =
  // every day applies (same rule as computeRawState).
  const globalDays: number[] | null = Array.isArray(cfg.activeDays) ? cfg.activeDays : null
  // One-shot "end this save mode": suppress only the window occurrence whose
  // resume time is still in the future (the ended current window).
  const endMs = st.endWindowUntil ? Date.parse(String(st.endWindowUntil)) : NaN
  const ended = st.window && Number.isFinite(endMs) && endMs > nowMs ? st.window : null

  let best: number | null = null
  for (const w of cfg.windows) {
    if (!w || typeof w.pauseAt !== 'string' || typeof w.resumeAt !== 'string') continue
    const tz = (typeof w.timezone === 'string' && w.timezone.length > 0) ? w.timezone : defaultTz
    const p = parseHHMM(w.pauseAt)
    const r = parseHHMM(w.resumeAt)
    if (p === null || r === null || p === r) continue
    let wc: WallClock
    try { wc = wallClock(tz, now) } catch (e) { continue }
    // Look up to 8 days ahead so weekday filters (global + per-window) always
    // find the next valid calendar day.
    for (let off = 0; off <= 8; off++) {
      const base = new Date(Date.UTC(wc.y, wc.mo - 1, wc.d + off))
      const y = base.getUTCFullYear(), mo = base.getUTCMonth() + 1, d = base.getUTCDate()
      const wd = dowNum(new Date(Date.UTC(y, mo - 1, d)).getUTCDay())
      if (w.days && w.days.length && !w.days.includes(wd)) continue
      let pMs: number
      try { pMs = wallToUTC(tz, y, mo, d, p) } catch (e) { continue }
      if (!(pMs > nowMs)) continue
      // The global weekday switch is evaluated in the config timezone at the
      // candidate instant — the same rule the host state machine applies then.
      if (globalDays !== null) {
        let gwd: number
        try { gwd = dowNum(wallClock(defaultTz, new Date(pMs)).weekday) } catch (e) { continue }
        if (!globalDays.includes(gwd)) continue
      }
      if (ended && sameWindow(w, ended, defaultTz) && pMs <= endMs) continue
      if (best === null || pMs < best) best = pMs
      break
    }
  }
  return best === null ? null : { at: best, action: 'pause' }
}
