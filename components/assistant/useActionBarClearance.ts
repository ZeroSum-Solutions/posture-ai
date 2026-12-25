import { useEffect, useState } from 'react'

const GAP_PX = 8

/**
 * Distance from the bottom of the viewport to just above a mounted ActionBar,
 * or null without one. Measured because a reason line or large text makes the
 * bar taller than the `--actionbar-h` the shell reserves.
 */
export function useActionBarClearance(enabled: boolean, pathname: string): number | null {
  const [clearance, setClearance] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) return
    let frame = 0
    let observed: Element | null = null
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule())
    const measure = () => {
      frame = 0
      const bar = document.querySelector('.app-actionbar')
      if (bar !== observed) {
        resize?.disconnect()
        if (bar) resize?.observe(bar)
        observed = bar
      }
      setClearance(bar ? Math.round(window.innerHeight - bar.getBoundingClientRect().top) + GAP_PX : null)
    }
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-standalone'] })
    window.addEventListener('resize', schedule)
    // The bar rises into place; measure again once it has landed.
    document.addEventListener('animationend', schedule)
    schedule()
    return () => {
      window.cancelAnimationFrame(frame)
      resize?.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', schedule)
      document.removeEventListener('animationend', schedule)
    }
  }, [enabled, pathname])

  return enabled ? clearance : null
}
