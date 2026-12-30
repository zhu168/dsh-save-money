/**
 * countdown.test.js — Unit tests for the DeepShift-style countdown helpers
 * (src/core.ts → dist/core.js): formatCountdown + nextBoundary.
 *
 * The status snapshots below mirror what the host's /save-money/status sends
 * (state + window + endWindowUntil + config), so the client-side boundary
 * computation is exercised against real payload shapes.
 *
 * Timezone used throughout: Asia/Shanghai (UTC+8, no DST).
 *   Wed 2026-12-30 10:00 CST = 2026-12-30T02:00:00Z
 *   Wed 2026-12-30 13:56 CST = 2026-12-30T05:56:00Z
 *   Wed 2026-12-30 14:30 CST = 2026-12-30T06:30:00Z
 *   Sat 2027-01-02 10:00 CST = 2027-01-02T02:00:00Z
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCountdown, nextBoundary } from '../dist/core.js'

const baseCfg = {
  enabled: true,
  timezone: 'Asia/Shanghai',
  warnMinutes: 5,
  windows: [
    { pauseAt: '08:58', resumeAt: '12:02' },
    { pauseAt: '13:58', resumeAt: '18:02' },
  ],
  activeDays: [1, 2, 3, 4, 5],
}
const cfg = (over = {}) => ({ ...baseCfg, ...over })
const makeSt = (over = {}) => ({
  enabled: true,
  state: 'NORMAL',
  reason: null,
  window: null,
  endWindowUntil: null,
  config: cfg(),
  ...over,
})
const ms = (iso) => Date.parse(iso)
const pauseWin = (pauseAt, resumeAt, timezone = 'Asia/Shanghai') => ({ pauseAt, resumeAt, timezone })

// ---- formatCountdown -------------------------------------------------------

test('formatCountdown: DeepShift-style durations', () => {
  assert.equal(formatCountdown(0), '0s')
  assert.equal(formatCountdown(-5000), '0s')
  assert.equal(formatCountdown(NaN), '0s')
  assert.equal(formatCountdown(999), '1s') // ceil: never 0s a second early
  assert.equal(formatCountdown(1000), '1s')
  assert.equal(formatCountdown(59000), '59s')
  assert.equal(formatCountdown(60000), '1m 00s')
  assert.equal(formatCountdown(61000), '1m 01s')
  assert.equal(formatCountdown(3661000), '1h 01m 01s')
  assert.equal(formatCountdown(2 * 3600000 + 7 * 60000 + 42000), '2h 07m 42s')
  assert.equal(formatCountdown(90061000), '1d 1h 01m 01s')
})

// ---- nextBoundary: working (NORMAL) ---------------------------------------

test('countdown: working on a weekday targets the next pause (afternoon window)', () => {
  const now = ms('2026-12-30T04:30:00Z') // Wed 12:30 CST, morning window over
  const b = nextBoundary(makeSt(), now)
  assert.deepEqual(b, { at: ms('2026-12-30T05:58:00Z'), action: 'pause' }) // 13:58 CST
})

test('countdown: working before the morning window targets 08:58 CST', () => {
  const now = ms('2026-12-30T00:00:00Z') // Wed 08:00 CST
  const b = nextBoundary(makeSt(), now)
  assert.deepEqual(b, { at: ms('2026-12-30T00:58:00Z'), action: 'pause' })
})

test('countdown: WARN state counts down to the pause', () => {
  const now = ms('2026-12-30T05:56:00Z') // Wed 13:56 CST (2 min before pause)
  const b = nextBoundary(makeSt({ state: 'WARN', window: pauseWin('13:58', '18:02'), minutesToPause: 2 }), now)
  assert.deepEqual(b, { at: ms('2026-12-30T05:58:00Z'), action: 'pause' })
})

// ---- nextBoundary: PAUSED --------------------------------------------------

test('countdown: paused counts down to the window resume', () => {
  const now = ms('2026-12-30T06:30:00Z') // Wed 14:30 CST, inside 13:58-18:02
  const b = nextBoundary(makeSt({ state: 'PAUSED', window: pauseWin('13:58', '18:02') }), now)
  assert.deepEqual(b, { at: ms('2026-12-30T10:02:00Z'), action: 'resume' }) // 18:02 CST
})

test('countdown: midnight-crossing window resumes on the NEXT calendar day', () => {
  const nightCfg = cfg({ windows: [{ pauseAt: '23:00', resumeAt: '08:00' }], activeDays: [1, 2, 3, 4, 5, 6, 7] })
  // 23:30 CST is inside the window; resume is tomorrow 08:00 CST (not today's
  // already-past 08:00).
  const now = ms('2026-12-30T15:30:00Z') // Wed 23:30 CST
  const b = nextBoundary(makeSt({ state: 'PAUSED', window: pauseWin('23:00', '08:00'), config: nightCfg }), now)
  assert.deepEqual(b, { at: ms('2026-12-31T00:00:00Z'), action: 'resume' })
})

test('countdown: midnight-crossing window paused after midnight resumes today', () => {
  const nightCfg = cfg({ windows: [{ pauseAt: '23:00', resumeAt: '08:00' }], activeDays: [1, 2, 3, 4, 5, 6, 7] })
  const now = ms('2026-12-29T17:00:00Z') // Wed 01:00 CST (window started Tue 23:00)
  const b = nextBoundary(makeSt({ state: 'PAUSED', window: pauseWin('23:00', '08:00'), config: nightCfg }), now)
  assert.deepEqual(b, { at: ms('2026-12-30T00:00:00Z'), action: 'resume' }) // Wed 08:00 CST
})

test('countdown: before a midnight-crossing window targets its pause tonight', () => {
  const nightCfg = cfg({ windows: [{ pauseAt: '23:00', resumeAt: '08:00' }], activeDays: [1, 2, 3, 4, 5, 6, 7] })
  const now = ms('2026-12-30T14:00:00Z') // Wed 22:00 CST
  const b = nextBoundary(makeSt({ config: nightCfg }), now)
  assert.deepEqual(b, { at: ms('2026-12-30T15:00:00Z'), action: 'pause' }) // Wed 23:00 CST
})

// ---- nextBoundary: weekday filters ----------------------------------------

test('countdown: weekend skips to Monday (global weekday switch)', () => {
  const now = ms('2027-01-02T02:00:00Z') // Sat 10:00 CST
  const b = nextBoundary(makeSt({ reason: 'weekday-off' }), now)
  assert.deepEqual(b, { at: ms('2027-01-04T00:58:00Z'), action: 'pause' }) // Mon 08:58 CST
})

test('countdown: per-window days filter is honoured', () => {
  const mondayOnly = cfg({ windows: [{ pauseAt: '09:00', resumeAt: '10:00', days: [1] }], activeDays: [1, 2, 3, 4, 5, 6, 7] })
  const now = ms('2026-12-30T02:00:00Z') // Wed 10:00 CST
  const b = nextBoundary(makeSt({ config: mondayOnly }), now)
  assert.deepEqual(b, { at: ms('2027-01-04T01:00:00Z'), action: 'pause' }) // Mon 09:00 CST
})

test('countdown: global weekday switch is evaluated at the candidate instant', () => {
  const satOnly = cfg({ windows: [{ pauseAt: '09:00', resumeAt: '10:00' }], activeDays: [6] })
  const now = ms('2026-12-30T02:00:00Z') // Wed 10:00 CST
  const b = nextBoundary(makeSt({ config: satOnly }), now)
  assert.deepEqual(b, { at: ms('2027-01-02T01:00:00Z'), action: 'pause' }) // Sat 2027-01-02 09:00 CST = 01:00Z
})

test('countdown: no active days → no boundary (feature effectively off)', () => {
  assert.equal(nextBoundary(makeSt({ config: cfg({ activeDays: [] }) }), ms('2026-12-30T02:00:00Z')), null)
})

// ---- nextBoundary: disabled / empty ---------------------------------------

test('countdown: disabled or no windows → no boundary', () => {
  const now = ms('2026-12-30T02:00:00Z')
  assert.equal(nextBoundary(makeSt({ enabled: false, reason: 'disabled' }), now), null)
  assert.equal(nextBoundary(makeSt({ config: cfg({ windows: [] }) }), now), null)
  assert.equal(nextBoundary(null, now), null)
  assert.equal(nextBoundary(makeSt({ config: null }), now), null)
})

// ---- nextBoundary: "End this save mode" -----------------------------------

test('countdown: an ended upcoming window is skipped to the next window', () => {
  // Wed 08:56 CST: window 08:58-12:02 was ended via "End this save mode"
  // (suppressed until its 12:02 CST resume); the next boundary is 13:58 CST.
  const now = ms('2026-12-30T00:56:00Z')
  const st = makeSt({
    reason: 'ended',
    window: pauseWin('08:58', '12:02'),
    endWindowUntil: '2026-12-30T04:02:00.000Z', // 12:02 CST
  })
  const b = nextBoundary(st, now)
  assert.deepEqual(b, { at: ms('2026-12-30T05:58:00Z'), action: 'pause' }) // 13:58 CST
})

test('countdown: an ended current window still targets the next window today', () => {
  // Wed 09:30 CST, paused window 08:58-12:02 ended → back to working; the
  // next pause is the 13:58 window today (the ended window's next occurrence
  // would be tomorrow and is later).
  const now = ms('2026-12-30T01:30:00Z')
  const st = makeSt({
    reason: 'ended',
    window: pauseWin('08:58', '12:02'),
    endWindowUntil: '2026-12-30T04:02:00.000Z',
  })
  const b = nextBoundary(st, now)
  assert.deepEqual(b, { at: ms('2026-12-30T05:58:00Z'), action: 'pause' })
})

test('countdown: an ended morning window with no other window today skips to tomorrow', () => {
  const onlyMorning = cfg({ windows: [{ pauseAt: '08:58', resumeAt: '12:02' }] })
  const now = ms('2026-12-30T01:30:00Z') // Wed 09:30 CST
  const st = makeSt({
    reason: 'ended',
    window: pauseWin('08:58', '12:02'),
    endWindowUntil: '2026-12-30T04:02:00.000Z',
    config: onlyMorning,
  })
  const b = nextBoundary(st, now)
  assert.deepEqual(b, { at: ms('2026-12-31T00:58:00Z'), action: 'pause' }) // Thu 08:58 CST
})

test('countdown: a per-window timezone is used for the boundary math', () => {
  const winTz = cfg({
    windows: [{ pauseAt: '09:00', resumeAt: '10:00', timezone: 'Asia/Tokyo' }],
    activeDays: [1, 2, 3, 4, 5, 6, 7],
  })
  const now = ms('2026-12-30T02:00:00Z') // Wed 10:00 CST = 11:00 JST
  const b = nextBoundary(makeSt({ config: winTz }), now)
  assert.deepEqual(b, { at: ms('2026-12-31T00:00:00Z'), action: 'pause' }) // Thu 09:00 JST
})
