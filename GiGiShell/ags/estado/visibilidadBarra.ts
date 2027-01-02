import { createState } from "ags"

export interface EstadoBooleanoReactivo {
  (): boolean
  get(): boolean
  subscribe(callback: () => void): () => void
}

/** Estado local de una barra concreta; nunca debe compartirse entre monitores. */
export interface EstadoVisibilidadBarra {
  visible: EstadoBooleanoReactivo
  refrescar: EstadoBooleanoReactivo
  menuAbierto: EstadoBooleanoReactivo
  /**
   * Barra oculta por completo (pantalla completa real o atajo) y fuera del modo ahorro: la
   * ventana está desmapeada y los widgets no atienden ni el tic del minuto. Al soltarse se
   * ponen al día una vez. Lo decide `Barra.tsx`; ver «Barra congelada» en su `CLAUDE.md`.
   */
  congelada: EstadoBooleanoReactivo
}

export interface ControlVisibilidadBarra extends EstadoVisibilidadBarra {
  fijarVisible: (visible: boolean) => void
  fijarRefrescar: (refrescar: boolean) => void
  fijarCongelada: (congelada: boolean) => void
  retenerPorMenu: () => () => void
}

const controlesPorMonitor = new WeakMap<object, ControlVisibilidadBarra>()

/** Devuelve el estado exclusivo de una salida; nunca se comparte entre monitores. */
export function obtenerControlVisibilidadBarra(monitor: object): ControlVisibilidadBarra {
  const existente = controlesPorMonitor.get(monitor)
  if (existente) return existente

  const [visible, fijarVisible] = createState(true)
  const [refrescar, fijarRefrescar] = createState(true)
  const [menuAbierto, fijarMenuAbierto] = createState(false)
  const [congelada, fijarCongelada] = createState(false)
  let menusAbiertos = 0
  const retenerPorMenu = () => {
    menusAbiertos++
    if (menusAbiertos === 1) {
      try { fijarMenuAbierto(true) } catch (error) {
        menusAbiertos--
        try { fijarMenuAbierto(false) } catch (_) {}
        throw error
      }
    }
    let retenido = true
    return () => {
      if (!retenido) return
      retenido = false
      menusAbiertos = Math.max(0, menusAbiertos - 1)
      if (menusAbiertos === 0) fijarMenuAbierto(false)
    }
  }
  const control = {
    visible,
    refrescar,
    menuAbierto,
    congelada,
    fijarVisible,
    fijarRefrescar,
    fijarCongelada,
    retenerPorMenu,
  }
  controlesPorMonitor.set(monitor, control)
  return control
}
