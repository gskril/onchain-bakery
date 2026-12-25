import JSConfetti from 'js-confetti'
import { useEffect } from 'react'

export function useBreadConfetti(active: boolean, delay = 0) {
  useEffect(() => {
    if (!active) return

    const jsConfetti = new JSConfetti()

    const timeoutId = setTimeout(() => {
      jsConfetti.addConfetti({ emojis: ['🍞'], confettiNumber: 35 })
    }, delay)

    return () => clearTimeout(timeoutId)
  }, [active, delay])
}
