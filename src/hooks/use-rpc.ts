import { useEffect, useRef } from "react"
import { useLocation } from "react-router-dom"
import { api } from "@/lib/api-client"

/**
 * Mantém o Rich Presence sincronizado com a página atual.
 *
 * Além de reagir à navegação, reenvia a página quando a janela volta ao foco.
 * Isso evita que o Discord continue mostrando um estado antigo (ou genérico)
 * depois de ligar/reiniciar o RPC ou de a janela ficar em segundo plano.
 */
export function useRpcPresence() {
  const pathname = useLocation().pathname
  const lastSent = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const send = () => {
      if (lastSent.current === pathname) return
      lastSent.current = pathname
      api.updateRpcPresence({ page: pathname }).catch(() => {
        // Permite nova tentativa no próximo foco/navegação.
        lastSent.current = null
      })
    }

    send()

    const sendDebounced = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        lastSent.current = null
        send()
      }, 250)
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") sendDebounced()
    }

    window.addEventListener("focus", sendDebounced)
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      if (timer.current) clearTimeout(timer.current)
      window.removeEventListener("focus", sendDebounced)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [pathname])
}
