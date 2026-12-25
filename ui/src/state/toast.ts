import { createSignal } from 'solid-js'

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

const [toasts, setToasts] = createSignal<Toast[]>([])
let serial = 0

export { toasts }

export const dismiss = (id: number) => setToasts((all) => all.filter((toast) => toast.id !== id))

export function toast(text: string, action?: Toast['action']) {
  const id = ++serial
  setToasts((all) => [...all.filter((other) => other.text !== text), { id, text, action }].slice(-3))
  setTimeout(() => dismiss(id), action ? 7000 : 3800)
}
