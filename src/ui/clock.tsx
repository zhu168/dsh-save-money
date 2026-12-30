/**
 * dsh-save-money — Client UI: shared ticking clock (src/ui/clock.tsx)
 *
 * A single `useNow()` hook drives every live countdown (session-header timer,
 * floating banner, settings status line). It uses the cordis timer service
 * passed through client deps: the dynamic plugin sandbox has no browser timer
 * globals, so the interval is owned by `std:timer` and disposed in the React
 * effect cleanup.
 *
 * The interval is shorter than one second (250 ms) so the displayed whole
 * seconds stay accurate and the boundary refresh fires within a quarter second
 * of the real transition; the rendered text still changes exactly once per
 * second because the formatter works on whole seconds.
 *
 * Inlined into the client plugin body at build time (scripts/build.js).
 */

declare const React: any

/** Factory: build the ticking-clock hook bound to the plugin timer service. */
export function createNowHook(deps: any) {
  const timer = deps.timer
  const DEFAULT_MS = 250
  return function useNow(intervalMs?: number) {
    const [now, setNow] = React.useState(() => Date.now())
    React.useEffect(() => {
      const tick = () => setNow(Date.now())
      tick()
      const stop = timer && typeof timer.interval === 'function'
        ? timer.interval(tick, typeof intervalMs === 'number' ? intervalMs : DEFAULT_MS)
        : null
      return () => { if (typeof stop === 'function') stop() }
    }, [])
    return now
  }
}
