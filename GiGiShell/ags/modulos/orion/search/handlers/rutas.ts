// Explorador de rutas: teclear una ruta (`/etc`, `~`, `~/Descargas/jue`) lista
// lo que hay en ella, como el Tab de una terminal.
//
//  - Ruta con `/` final, `~` o una carpeta que existe tal cual: la propia
//    carpeta (para poder actuar sobre ella) y, debajo, su contenido.
//  - Ruta a medias: el contenido de la carpeta de arriba que empieza por (o
//    contiene) lo tecleado tras la última `/`.
//  - Carpeta que no se puede leer: una fila que lo dice, no una lista vacía.
//
// Mientras la consulta sea una ruta este handler es el ÚNICO que responde
// (`search/index.ts`): `~/doc.pdf` no debe disparar además la búsqueda por
// extensión ni casar apps por subsecuencia.

import GLib from "gi://GLib"
import type { HandlerMatch, SearchHandler, SearchResult } from "../types"
import { MAX_RESULTADOS } from "../engine"
import { crearResultado } from "./ejecutables"
import { listarCarpeta, entrarEnCarpeta, abrirEnExplorador, type EstadoListado } from "../../data/rutas"
import { carpetaCorta } from "../../data/ejecutables.modelo"
import {
  interpretarRuta, filtrarEntradas, unirRuta, nombreDeRuta, type EntradaCarpeta,
} from "../../data/rutas.modelo"

const CASA = GLib.get_home_dir()

function filaCarpeta(ruta: string): SearchResult {
  return {
    id: `ruta:${ruta}`,
    title: nombreDeRuta(ruta),
    subtitle: carpetaCorta(ruta, CASA),
    iconName: "folder",
    meta: { rutaCarpeta: ruta },
    mantieneAbierto: true,
    action: () => entrarEnCarpeta(ruta),
  }
}

/**
 * Fila de la carpeta que YA se está listando: «entrar» solo repetiría la misma
 * búsqueda, así que activarla la abre en el gestor de archivos y cierra Orion.
 * Id propio: con el de `filaCarpeta`, tras entrar con Intro la lista
 * reutilizaría la fila anterior y su acción de entrar.
 */
function filaCarpetaActual(ruta: string): SearchResult {
  const fila = filaCarpeta(ruta)
  return {
    ...fila,
    id: `ruta-actual:${ruta}`,
    meta: { ...fila.meta, carpetaActual: "1" },
    mantieneAbierto: false,
    action: () => abrirEnExplorador(ruta),
  }
}

function filaInfo(id: string, iconName: string, title: string, subtitle?: string): SearchResult {
  return { id: `ruta-info:${id}`, title, subtitle, iconName, mantieneAbierto: true, action: () => {} }
}

function filaEntrada(carpeta: string, e: EntradaCarpeta): SearchResult {
  const ruta = unirRuta(carpeta, e.nombre)
  if (e.carpeta) return filaCarpeta(ruta)
  const fila = crearResultado({ ruta, mtime: e.mtime, ejecutable: e.ejecutable })
  // Su ficha suma renombrar y mover a la papelera: aquí, tras el cambio, la
  // consulta se repite contra un listado fresco. En la búsqueda por extensión
  // no, porque su índice tarda 30 s en caducar y enseñaría el nombre viejo.
  // Id propio: con el de la búsqueda por extensión (`exe:`), la lista y el panel
  // derecho reutilizarían la fila o la ficha creadas sin esas dos acciones.
  fila.id = `ruta-f:${ruta}`
  fila.meta = { ...fila.meta, appId: fila.id, explorador: "1" }
  return fila
}

/** Fila que explica por qué no hay contenido, o `null` si lo hay. */
function filaDeEstado(carpeta: string, l: EstadoListado): SearchResult | null {
  // `carpetaCorta` pinta la carpeta QUE CONTIENE la ruta: se le pasa un hijo
  // cualquiera para que pinte `carpeta` misma.
  const donde = carpetaCorta(unirRuta(carpeta, "x"), CASA, 60)
  switch (l.estado) {
    case "ok": return null
    case "cargando": return filaInfo(`cargando:${carpeta}`, "content-loading-symbolic", "Buscando…", donde)
    case "sin-permiso":
      return filaInfo(`permiso:${carpeta}`, "dialog-password-symbolic", "No tienes permisos para buscar en esta ruta", donde)
    case "no-existe": return filaInfo(`no-existe:${carpeta}`, "dialog-question-symbolic", "Esta ruta no existe", donde)
    case "error": return filaInfo(`error:${carpeta}`, "dialog-error-symbolic", "No se pudo leer esta ruta", l.mensaje)
  }
}

/** Contenido de `carpeta` filtrado por `prefijo`, con hueco para `reservadas` filas fijas. */
function contenido(carpeta: string, prefijo: string, reservadas: number): SearchResult[] {
  const l = listarCarpeta(carpeta)
  const aviso = filaDeEstado(carpeta, l)
  if (aviso) return [aviso]
  if (l.estado !== "ok") return []
  // Una fila se reserva para avisar de lo que no cabe.
  const { visibles, restantes } = filtrarEntradas(l.entradas, prefijo, MAX_RESULTADOS - reservadas - 1)
  const filas = visibles.map(e => filaEntrada(carpeta, e))
  const faltan = restantes + (l.truncado ? 1 : 0)
  if (faltan > 0) {
    filas.push(filaInfo(
      `mas:${carpeta}`, "view-more-symbolic",
      l.truncado ? "Carpeta muy grande: escribe para filtrar" : `${restantes} más: escribe para filtrar`,
    ))
  }
  if (filas.length === 0) filas.push(filaInfo(`vacia:${carpeta}`, "folder-symbolic", prefijo ? "Nada coincide" : "Carpeta vacía"))
  return filas
}

/**
 * La carpeta pedida y debajo su contenido. Si no existe, o aún no se sabe, solo
 * el aviso: un Intro no debe intentar abrir una ruta que no está.
 */
function carpetaConContenido(carpeta: string): SearchResult[] {
  const filas = contenido(carpeta, "", 1)
  const { estado } = listarCarpeta(carpeta)
  if (estado === "no-existe" || estado === "cargando") return filas
  return [filaCarpetaActual(carpeta), ...filas]
}

function resolver(query: string): SearchResult[] {
  const r = interpretarRuta(query, CASA)
  if (!r) return []
  if (!r.prefijo) return carpetaConContenido(r.carpeta)

  // Sin `/` final: si lo tecleado es exactamente una carpeta, se entra en ella;
  // si no, se autocompleta contra la de arriba. Se sabe por el listado del
  // padre, sin un `stat` síncrono en cada tecla.
  const padre = listarCarpeta(r.carpeta)
  if (padre.estado === "ok") {
    const exacta = padre.entradas.find(e => e.nombre === r.prefijo && e.carpeta)
    if (exacta) return carpetaConContenido(unirRuta(r.carpeta, exacta.nombre))
  }
  return contenido(r.carpeta, r.prefijo, 0)
}

export const rutasHandler: SearchHandler = {
  id: "rutas",
  defaultFor: [],
  inlineFor: [],

  match(query: string): HandlerMatch {
    const filas = resolver(query)
    if (filas.length === 0) return { score: 0 }
    return { score: 1, primero: true, build: () => filas }
  },
}
