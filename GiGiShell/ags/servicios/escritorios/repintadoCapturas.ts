import { evaluarHyprland } from "./ordenesHyprland"

export const FPS_CAPTURA_NORMAL = 30
type FpsCaptura = typeof FPS_CAPTURA_NORMAL | 60

const peticiones = new Map<number, Set<{ fps: FpsCaptura }>>()
let fpsActual: FpsCaptura = FPS_CAPTURA_NORMAL
let inicializado = false
let cola = Promise.resolve()
let pendientes: string[] = []

function encolar(orden: string) {
  pendientes.push(`pcall(function() GiGiShell.${orden} end)`)
  if (pendientes.length > 1) return
  // Los cambios acumulados durante un hyprctl se envían juntos, en el mismo orden.
  cola = cola.then(async () => {
    const lote = pendientes
    pendientes = []
    await evaluarHyprland(lote.join("; "))
  }).catch(() => {})
}

/** Limpia el estado que haya dejado un AGS anterior. Se llama antes de montar los monitores. */
export function iniciarRepintadoCapturas(): void {
  if (inicializado) return
  inicializado = true
  encolar("vista_en_vivo_limpiar()")
}

function actualizarFps() {
  let fps: FpsCaptura = FPS_CAPTURA_NORMAL
  for (const propietarios of peticiones.values()) {
    for (const peticion of propietarios) {
      if (peticion.fps === 60) fps = 60
    }
  }
  if (fps === fpsActual) return
  fpsActual = fps
  // Lua restaura su ritmo por defecto al desactivar el último escritorio.
  if (peticiones.size) encolar(`vista_en_vivo_fps(${fps})`)
}

/** Mantiene el repintado mientras al menos una captura use el escritorio. */
export function adquirirRepintadoCaptura(id: number, fps: FpsCaptura = FPS_CAPTURA_NORMAL): () => void {
  let propietarios = peticiones.get(id)
  if (!propietarios) {
    propietarios = new Set()
    peticiones.set(id, propietarios)
  }
  const peticion = { fps }
  propietarios.add(peticion)
  actualizarFps()
  if (propietarios.size === 1) encolar(`vista_en_vivo(${id}, true)`)

  return () => {
    if (!propietarios.delete(peticion)) return
    if (!propietarios.size) {
      peticiones.delete(id)
      encolar(`vista_en_vivo(${id}, false)`)
    }
    actualizarFps()
  }
}
