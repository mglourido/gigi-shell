import GLib from "gi://GLib"
import { avisarSinGuardar, leerObjetoOApartar } from "../../utilidades/apartarRoto"
import { rutaConfig } from "./rutas"

const RUTA = rutaConfig("preferences.json")

// Nombres en disco consumidos por Hyprland, scripts de sesión e inicializador.
const CLAVES_PLATAFORMA: Readonly<Record<string, string>> = {
  absorberSuperSinAtajo: "absorberSuperSinAtajo",
  accionTapa: "accionTapa",
  anclarVentanasRofi: "anclarVentanasRofi",
  apagadoPreventivo: "apagadoPreventivo",
  apagadoPreventivoAccion: "apagadoPreventivoAccion",
  apagadoPreventivoPct: "apagadoPreventivoPct",
  batteryMonitor: "batteryMonitor",
  botonApagado: "botonApagado",
  botonCuentaAtras: "botonCuentaAtras",
  clipboardHistory: "clipboardHistory",
  escanerAppsInicio: "escanerAppsInicio",
  esperaArranqueFondo: "esperaArranqueFondo",
  gamingFreeze: "gamingFreeze",
  limiteArenasMemoria: "limiteArenasMemoria",
  limpiezaPortapapelesAlIniciar: "limpiezaPortapapelesAlIniciar",
  medirEsperaArranque: "medirEsperaArranque",
  modoDaltonismo: "modoDaltonismo",
  opacidadVentanasInactivas: "opacidadVentanasInactivas",
  orion: "orion",
  ramMonitor: "ramMonitor",
  screencastIndicator: "screencastIndicator",
  seguirVentanaAlMover: "seguirVentanaAlMover",
  segundaVentanaAlLado: "segundaVentanaAlLado",
  startupBluetoothOff: "startupBluetoothOff",
  startupMicMuted: "startupMicMuted",
  startupVolumeMuted: "startupVolumeMuted",
  tapaIgnorarConPantallaExterna: "tapaIgnorarConPantallaExterna",
  tempMonitor: "tempMonitor",
  traerVentanaUnica: "traerVentanaUnica",
  transicionFondo: "transicionFondo",
  updatesIntervalHours: "updatesIntervalHours",
  updatesMonitor: "updatesMonitor",
  updatesPeriodic: "updatesPeriodic",
  updatesWatchList: "updatesWatchList",
}

function leerDisco() {
  return leerObjetoOApartar(RUTA)
}

export function leerPreferencias(): Record<string, unknown> | null {
  const bruto = leerDisco()
  if (!bruto) return null
  return {
    ...bruto,
    ...Object.fromEntries(Object.entries(CLAVES_PLATAFORMA).flatMap(([campo, clave]) =>
      Object.hasOwn(bruto, clave) ? [[campo, bruto[clave]]] : [],
    )),
  }
}

/** ¿Guardar `nuevo` sobre `escrito` tiraría algo puesto a mano con un tipo que el shell no entiende? */
function tipoEquivocado(escrito: any, nuevo: any): boolean {
  const forma = (v: unknown) => v === null ? "null" : Array.isArray(v) ? "lista" : typeof v
  if (forma(escrito) !== forma(nuevo)) return true
  return forma(nuevo) === "object"
    && Object.keys(nuevo).some((k) => k in escrito && tipoEquivocado(escrito[k], nuevo[k]))
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return !!valor && typeof valor === "object" && !Array.isArray(valor)
}

function combinar(escrito: Record<string, unknown>, nuevo: Record<string, unknown>): Record<string, unknown> {
  return {
    ...escrito,
    ...Object.fromEntries(Object.entries(nuevo).map(([clave, valor]) => {
      const anterior = escrito[clave]
      return [clave, esObjeto(anterior) && esObjeto(valor) ? combinar(anterior, valor) : valor]
    })),
  }
}

/** Conserva las claves de scripts, del compositor y de versiones más nuevas. */
export function guardarPreferencias(config: Record<string, unknown>) {
  const disco = leerDisco()
  if (!disco) return
  const campos = Object.entries(config).map(([campo, valor]) => ({
    campo, clave: Object.hasOwn(CLAVES_PLATAFORMA, campo) ? CLAVES_PLATAFORMA[campo] : campo, valor,
  }))
  const rotas = campos.filter(({ campo, clave, valor }) => {
    if (!(clave in disco)) return false
    // La espera de arranque es un número o `null` (automática): las dos formas valen.
    if (campo === "esperaArranqueFondo") return disco[clave] !== null && typeof disco[clave] !== "number"
    return tipoEquivocado(disco[clave], valor)
  }).map(({ clave }) => clave)
  if (rotas.length) return avisarSinGuardar(RUTA, rotas)
  GLib.mkdir_with_parents(GLib.path_get_dirname(RUTA), 0o755)
  const salida = Object.fromEntries(campos.map(({ clave, valor }) => [clave, valor]))
  GLib.file_set_contents(RUTA, JSON.stringify(combinar(disco, salida), null, 2))
}
