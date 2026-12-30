/**
 * dsh-save-money — i18n types (locale keys + language identifiers).
 *
 * Split out of src/client.ts so each locale dictionary lives in its own file
 * (i18n/zh.ts, i18n/en.ts, …) — the standard per-locale layout. The dict
 * contents are user-facing translations; everything else in the codebase uses
 * English comments per project convention.
 */

export type Lang = 'zh' | 'zh-TW' | 'en' | 'de' | 'fr' | 'es' | 'it' | 'pt' | 'ja' | 'ko'

export interface Dict {
  badgeDisabled: string
  badgePaused: string
  badgeWarn: string
  badgeWorking: string
  bannerPaused: string
  bannerAutoResume: string
  bannerWarn: string
  bannerMinutes: string
  bannerMoment: string
  endThisWindow: string
  endWindowActive: string
  statusPrefix: string
  windowSuffix: string
  pausedNote: string
  deepseekPreset: string
  presetExists: string
  presetUpgraded: string
  presetAdded: string
  applyFailed: string
  savedMsg: string
  enable: string
  timezone: string
  language: string
  langAuto: string
  langZh: string
  langZhTw: string
  langEn: string
  langDe: string
  langFr: string
  langEs: string
  langIt: string
  langPt: string
  langJa: string
  langKo: string
  windowsTitle: string
  pause: string
  resume: string
  removeTitle: string
  addWindow: string
  save: string
  settingsTitle: string
  headerTitle: string
  badgeLabel: string
  countdownPause: string
  countdownResume: string
  countdownIn: string
  sectionLabel: string
  settingsHeading: string
  showBalance: string
  showCountdown: string
  modelApplyTitle: string
  modelApplyHint: string
  applyOfficial: string
  applyOther: string
  weekdayTitle: string
  weekdayMon: string
  weekdayTue: string
  weekdayWed: string
  weekdayThu: string
  weekdayFri: string
  weekdaySat: string
  weekdaySun: string
  spendH1: string
  spendM10: string
  spendH24: string
  barsTitle: string
  barsHint: string
  barsExternal: string
  barsTopUp: string
  barsDisclaimer: string
}
