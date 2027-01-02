import { createState } from "ags"
import { avisarMutacionLocal, eventos, persistirEventos, reemplazarEventos } from "../estado.ts"
import { hayCuentaConfigurada } from "./autenticacion.ts"
import { listarCalendarios } from "./cliente.ts"
import { fusionar } from "./fusion.ts"
import { calendarioDesdeGoogle, type CalendarioGoogle } from "./mapeo.ts"
import { subirPendientes } from "./subida.ts"
import { descargarCalendario, type DescargaCalendario } from "./descarga.ts"
import { guardarSyncTokens, leerSyncTokens } from "./tokensSync.ts"

export type EstadoSincronizacion =
  | { fase: "sin-configurar" }
  | { fase: "sincronizando" }
  | { fase: "actualizado"; cuando: number }
  | { fase: "sin-conexion" }
  | { fase: "error"; mensaje: string }

export const [estadoSync, establecerEstadoSync] = createState<EstadoSincronizacion>(
  hayCuentaConfigurada() ? { fase: "actualizado", cuando: 0 } : { fase: "sin-configurar" },
)
let enCurso: Promise<void> | null = null

const MIN_INTERVALO_AUTO_MS = 60_000
const MIN_INTERVALO_FALLO_MS = 10_000

/** Instante a partir del cual se permite otra sincronización automática. */
let proximaAuto = 0

function posponerAuto(ms: number) {
  proximaAuto = Date.now() + ms
}

type Opciones = { forzarCompleta?: boolean; manual?: boolean; periodico?: boolean }

export function sincronizar(opciones: Opciones = {}): Promise<void> {
  if (enCurso) return enCurso
  enCurso = Promise.resolve().then(() => sincronizarAhora(opciones)).finally(() => {
    enCurso = null
  })
  return enCurso
}

// Una edición durante una pasada necesita otra oportunidad de subir.
export async function sincronizarTrasEdicion(): Promise<void> {
  if (enCurso) await enCurso
  await sincronizar({ manual: true })
}

async function sincronizarAhora(opciones: Opciones): Promise<void> {
  const saltarSuelo = opciones.manual || opciones.forzarCompleta || opciones.periodico
  if (!saltarSuelo && Date.now() < proximaAuto) return
  if (!hayCuentaConfigurada()) {
    establecerEstadoSync({ fase: "sin-configurar" })
    return
  }

  posponerAuto(MIN_INTERVALO_AUTO_MS)
  establecerEstadoSync({ fase: "sincronizando" })
  try {
    const listado = await listarCalendarios()
    if (!listado.ok) {
      posponerAuto(MIN_INTERVALO_FALLO_MS)
      if (listado.estado === 0) establecerEstadoSync({ fase: "sin-conexion" })
      else establecerEstadoSync({
        fase: "error",
        mensaje: listado.respuestaInvalida ? "respuesta no válida de Google Calendar" : `HTTP ${listado.estado}`,
      })
      return
    }

    const calendarios: CalendarioGoogle[] = []
    for (const crudo of listado.datos?.items ?? []) {
      const cal = calendarioDesdeGoogle(crudo)
      if (cal) calendarios.push(cal)
    }

    // Con los calendarios ya listados (la subida usa su aviso por defecto) y antes de bajar los
    // eventos: así la bajada trae ya el resultado de lo subido.
    const cambios = await subirPendientes(eventos.get(), calendarios)
    if (cambios.length) {
      const idsPrevios = new Set(eventos.get().map((e) => e.id))
      const lista = cambios.reduce((parcial, cambio) => cambio(parcial), eventos.get())
      reemplazarEventos(lista)
      // Una copia de conflicto recién creada necesita otra pasada. Solo avisa la nueva: si su subida
      // falla, espera al siguiente refresco en vez de reintentar en bucle.
      if (lista.some((e) => e.sincronizacion?.pendiente === "crear" && !idsPrevios.has(e.id))) avisarMutacionLocal()
    }

    const tokens = leerSyncTokens()
    let huboError = false

    // La fusión lee los eventos tras la descarga para conservar las ediciones en vuelo.
    const descargas: Array<{ calendario: CalendarioGoogle; datos: DescargaCalendario }> = []
    for (const calendario of calendarios) {
      const token = opciones.forzarCompleta ? undefined : tokens[calendario.id]
      const datos = await descargarCalendario(calendario, token, eventos.get())
      if (datos === null) huboError = true
      else {
        if (datos.parcial) huboError = true
        descargas.push({ calendario, datos })
        if (datos.token) tokens[calendario.id] = datos.token
        else delete tokens[calendario.id]
      }
    }

    if (descargas.length > 0) {
      let lista = eventos.get()
      for (const { calendario, datos } of descargas) {
        const fusion = fusionar(lista, {
          remotos: datos.remotos,
          eliminados: datos.eliminados,
          calendarioId: calendario.id,
          completa: datos.completa,
        })
        lista = fusion.eventos
      }
      reemplazarEventos(lista)
      // Los cursores solo avanzan cuando los eventos fusionados están en disco.
      if (!(await persistirEventos()) || !(await guardarSyncTokens(tokens))) huboError = true
    }

    if (huboError) posponerAuto(MIN_INTERVALO_FALLO_MS)
    establecerEstadoSync(
      huboError ? { fase: "error", mensaje: "sincronización parcial" } : { fase: "actualizado", cuando: Date.now() },
    )
  } catch (e) {
    posponerAuto(MIN_INTERVALO_FALLO_MS)
    console.warn("[google-calendar] sincronización fallida:", e)
    establecerEstadoSync({ fase: "error", mensaje: String(e) })
  }
}
