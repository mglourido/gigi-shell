import GLib from "gi://GLib"
import { createState } from "ags"
import { entidades, minutosDe, type Entidad } from "./wallpaperSchedule.ts"
import { listWallpapers, wallpapersConfig } from "../../../servicios/fondos/wallpaperConfig.ts"

// ── Reloj de las franjas (solo para PINTAR) ───────────────────────────────────
// Ref-contado y vivo solo mientras alguna vista lo pida: la sección "Temas" está
// cerrada casi todo el tiempo, y un tick perpetuo para refrescar una etiqueta que
// nadie mira es justo lo que se corrigió en Ajustes > Pantalla. Quien aplica los
// cambios de franja es el planificador (`servicios/fondos/planificador.ts`), no
// esto: aquí solo se refrescan chips y atenuados.
const [ahoraFranjas, _setAhoraFranjas] = createState(minutosDe(new Date()))
export { ahoraFranjas }

let relojUsuarios = 0
let relojId = 0

export function adquirirRelojFranjas(): () => void {
  relojUsuarios++
  if (relojId === 0) {
    _setAhoraFranjas(minutosDe(new Date()))
    relojId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, 30, () => {
      _setAhoraFranjas(minutosDe(new Date()))
      return GLib.SOURCE_CONTINUE
    })
  }
  let liberado = false
  return () => {
    if (liberado) return
    liberado = true
    relojUsuarios--
    if (relojUsuarios <= 0 && relojId !== 0) {
      GLib.source_remove(relojId)
      relojId = 0
      relojUsuarios = 0
    }
  }
}

/** Lo que se pinta en la rejilla ahora mismo: grupos + fondos sueltos. */
export function entidadesAhora(): Entidad[] {
  return entidades(wallpapersConfig.get(), listWallpapers(), ahoraFranjas.get())
}
