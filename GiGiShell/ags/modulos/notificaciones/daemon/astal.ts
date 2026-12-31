import AstalNotifd from "gi://AstalNotifd"
import { desdeAstal } from "../procesamiento/desdeAstal.ts"
import type { NotifEntrante } from "../procesamiento/entrante.ts"

export function observarEntrantes(recibir: (aviso: NotifEntrante) => void): void {
  const daemon = AstalNotifd.get_default()
  daemon.connect("notified", (_daemon, id, reemplaza) => {
    try {
      const activa = daemon.get_notification(id)
      if (activa) recibir(desdeAstal(activa, reemplaza))
    } catch (e) {
      console.error(`[notif] no se pudo procesar la notificación ${id}:`, e)
    }
  })
}

export function noMolestarActivo(): boolean {
  try {
    return AstalNotifd.get_default().dontDisturb === true
  } catch (_) { return false }
}

export function observarNoMolestar(alCambiar: (activo: boolean) => void): () => void {
  const daemon = AstalNotifd.get_default()
  const id = daemon.connect("notify::dont-disturb", () => alCambiar(daemon.dontDisturb))
  return () => daemon.disconnect(id)
}

export function alternarNoMolestar(): void {
  const daemon = AstalNotifd.get_default()
  daemon.dontDisturb = !daemon.dontDisturb
}

export function invocarAccionAstal(id: number, accion: string): void {
  try {
    AstalNotifd.get_default().get_notification(id)?.invoke(accion)
  } catch (_) {}
}
