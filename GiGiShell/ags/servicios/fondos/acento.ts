// servicios/fondos/acento.ts
//
// Acento adaptativo: el color de acento del shell sale del fondo de escritorio.
//
// CÓMO SE APLICA SIN RECOMPILAR NADA
// ----------------------------------
// Desde que `estilos/_colores.scss` tiene las funciones `acento*()`, los ~250
// sitios del tema que llevaban un acento a mano compilan a `var(--acento…, color
// de siempre)`. Aquí solo hace falta definir esas variables: una hoja de una línea
// en un CssProvider propio, y GTK repinta el shell entero. Apagarlo es vaciar esa
// misma hoja: cada `var()` cae en su reserva y vuelven los colores de siempre.
// Nadie tiene que enumerar qué widgets llevan acento, que es justo lo que haría
// que esto se pudriera al añadir el siguiente.
//
// SON TRES ACENTOS, y ese es el arreglo del primer intento: hacer adaptativo solo
// el azul no cambiaba casi nada, porque **la barra nunca fue azul** (en su CSS el
// azul salía 2 veces frente a 4 del violeta y 3 del turquesa). Ver el reparto de
// papeles en el bloque "Acentos" de `_colores.scss`.
//
// ⚠️ NO SE USA `app.apply_css()`, Y NO ES UN CAPRICHO. Ese método CREA UN PROVIDER
// NUEVO en cada llamada y lo apila (`#cssProviders`), así que una sesión que cambie
// de fondo por franjas horarias iría acumulando providers muertos toda la tarde. Y
// su modo `reset` no sirve de escape: `reset_css()` retira TODOS los providers de
// la app, incluido el de `out.css`, o sea que dejaría el shell sin tema. Un
// provider nuestro recargado con `load_from_string()` no tiene ninguno de los dos
// problemas (comprobado en GTK 4.22: la recarga se ve al vuelo y vaciarlo devuelve
// el fallback).
//
// EL COLOR LO SACA UN SCRIPT, NO ESTE MÓDULO
// ------------------------------------------
// `ags/scripts/acento-fondo.py` (Pillow) hace la cuantización y la corrección de
// legibilidad; ahí está documentado por qué el dominante a secas no vale. Va fuera
// del proceso a propósito: son ~150 ms de CPU por fondo y en el hilo de AGS serían
// 150 ms de interfaz congelada. `execAsync` mantiene eso fuera del bucle de GTK.
//
// El extractor puede decir QUE NO HAY ACENTO (un fondo en blanco y negro, una
// captura de pantalla): sale con 1 y sin línea, y entonces el tema se queda con
// sus colores. Es deliberado que ese caso no invente una paleta.
//
// Y NO SE LE LLAMA DOS VECES POR LA MISMA IMAGEN: lo que devuelve se guarda en
// `~/.cache/gigishell/acento-fondo.json`, sellado con el tamaño y el mtime de la imagen
// y los del propio extractor. Con la caché en frío un cambio de fondo cuesta lo de
// siempre (un `python3`, 150 ms fuera del hilo del shell); en caliente —o sea casi
// siempre: las franjas horarias rotan entre las MISMAS imágenes, y cada inicio de
// sesión vuelve a preguntar por el fondo que ya estaba puesto— cuesta un `stat` y se
// pinta en el acto, sin proceso. Las reglas están en `acentoCache.ts`.
//
// EN SEGUNDO PLANO ESTO NO CONSUME NADA, y no por casualidad: no hay temporizador ni
// sondeo ninguno: solo suscripciones. Se recalcula cuando cambia el fondo (lo
// avisa el `FileMonitor` de `wallpaper.json`, o sea inotify), cuando se toca un
// ajuste del acento y cuando cambia la ficha del fondo puesto en Orion. Un `Accessor` de `createState` además NO notifica si el valor no
// cambia, así que reescribir `wallpaper.json` con el mismo fondo —el toggle de
// "aleatorio al iniciar", o una franja que vuelve a elegir la misma imagen— no
// dispara nada. Si algún día esto empieza a costar CPU con el escritorio quieto,
// el fallo está en quien llame a `recalcular()`, no aquí.

import Gdk from "gi://Gdk"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { createState } from "ags"
import { Gtk } from "ags/gtk4"
import { execAsync } from "ags/process"
import { argumentoParametros, decidirAcento, paletaEfectiva, type Manuales } from "./acentoAjustes"
import { ajustesAcento } from "./acentoPreferencias"
import { acentoAdaptativoEnabled, acentoVideos, fondoShell } from "../../modulos/ajustes/preferences"
import { esVideo } from "./formatosFondo"
import { rgbFondoShell } from "../apariencia/fondoShellVar"
import {
  currentWallpaper, firmaImagenDe, releerEstadoFondo, wallpapersConfig,
} from "../../modulos/orion/data/wallpaperConfig"
import {
  buscarEntrada, conEntrada, leerEntradas, sello, serializarEntradas,
  type EntradaAcento,
} from "./acentoCache"
import { hojaDePaleta, paletaDeSalida } from "./acentoCss"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

const EXTRACTOR = `${GLib.get_user_config_dir()}/ags/scripts/acento-fondo.py`
const PREPARAR = rutaScriptHypr("preparar-fondo.py")
const CACHE = `${GLib.get_user_cache_dir()}/gigishell/acento-fondo.json`

/** Lo que el extractor escribe en stderr cuando la imagen no tiene acento. Es la
 * única forma de distinguir ese caso: `execAsync` entrega stderr, no el código de
 * salida. Ver la nota de códigos de salida de `acento-fondo.py`. */
const MARCA_SIN_ACENTO = "sin-acento"

/** Pausa tras el último movimiento de un ajuste avanzado antes de recalcular. */
const RETARDO_AJUSTES_MS = 350

let arrancado = false
let provider: Gtk.CssProvider | null = null

// ── Caché en disco ────────────────────────────────────────────────────────────

/** `null` mientras no se haya leído el fichero (una vez por sesión). */
let entradas: EntradaAcento[] | null = null

/** Tamaño y mtime de un fichero, o `""` si no se puede medir (que vale como "no
 * cachees esto": sin poder comprobar que la imagen sigue igual, una entrada no
 * puede caducar nunca y serviría colores viejos para siempre). */
function selloDeFichero(ruta: string): string {
  try {
    const info = Gio.File.new_for_path(ruta).query_info(
      "standard::size,time::modified",
      Gio.FileQueryInfoFlags.NONE,
      null,
    )
    return sello(info.get_size(), info.get_modification_date_time()?.to_unix() ?? 0)
  } catch (_) {
    return ""
  }
}

/** El fondo de la barra vigente como `#rrggbb`: es contra lo que el extractor corrige
 * la legibilidad, y lo que entra en el sello de la caché. */
function hexFondoBarra(): string {
  return "#" + rgbFondoShell(fondoShell.get()).map((c) => c.toString(16).padStart(2, "0")).join("")
}

/** El sello de la imagen JUNTO CON el del extractor, el fondo de la barra y los
 * parámetros avanzados: tocar el script invalida la caché entera, que es lo que evita
 * seguir viendo los colores del algoritmo viejo sin ningún error que lo explique;
 * cambiar de tema de fondo también, porque la paleta guardada está corregida contra
 * OTRO fondo; y mover un umbral en Ajustes, porque esa paleta salió con los de antes.
 * Los acentos fijados a mano NO entran: se aplican encima, sin volver a extraer. */
function selloDe(fondo: string, barra: string, parametros: string): string {
  const imagen = selloDeFichero(fondo)
  const script = selloDeFichero(EXTRACTOR)
  // La corrección de imagen de la ficha cambia los colores que se miden: entra en el sello. Solo si
  // la hay, para que los sellos de siempre (y la caché que ya existe) sigan valiendo.
  const correccion = firmaImagenDe(fondo)
  if (imagen === "" || script === "") return ""
  return correccion ? sello(imagen, script, barra, parametros, correccion) : sello(imagen, script, barra, parametros)
}

/** La última paleta que salió del fondo (sin los acentos fijados a mano), o `null`.
 * La lee Ajustes para que, al fijar un acento a mano, el selector empiece en el color
 * que ya se estaba viendo y no en uno cualquiera. */
const [acentosExtraidos, setAcentosExtraidos] = createState<string[] | null>(null)
export { acentosExtraidos }

/** Pinta la paleta extraída con los acentos fijados encima (los de la ficha del
 * fondo y, debajo, los de Ajustes: ver `decidirAcento`). */
function pintarPaleta(extraida: string[] | null, manuales: Manuales) {
  setAcentosExtraidos(extraida)
  pintar(hojaDePaleta(paletaEfectiva(extraida, manuales)))
}

function cargarCache(): EntradaAcento[] {
  if (entradas !== null) return entradas
  try {
    const [ok, contenido] = GLib.file_get_contents(CACHE)
    entradas = ok ? leerEntradas(new TextDecoder().decode(contenido)) : []
  } catch (_) {
    entradas = []   // no existe todavía, o es ilegible: se rehará sola
  }
  return entradas
}

function guardarCache(entrada: EntradaAcento) {
  entradas = conEntrada(cargarCache(), entrada)
  try {
    const dir = GLib.path_get_dirname(CACHE)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    GLib.file_set_contents(CACHE, serializarEntradas(entradas))
  } catch (_) { /* sin caché en disco se sigue funcionando, solo más lento */ }
}

// Cada petición se numera y solo la última puede escribir. Sin esto, dos cambios
// de fondo seguidos (aplicar un grupo desde Orion es exactamente eso) pueden
// resolverse en orden inverso —son procesos distintos y no tardan lo mismo— y
// dejar puesto el acento del fondo ANTERIOR, que además no se corregiría hasta el
// siguiente cambio. El síntoma sería un acento que no pega con nada y que
// "se arregla solo" más tarde: imposible de atribuir sin este contador.
let peticion = 0

function pintar(hoja: string) {
  if (provider === null) return
  provider.load_from_string(hoja)
}

// ── Resultado del último trabajo ──────────────────────────────────────────────

/** Cómo terminó el último cálculo. `fallo` y `salida-ilegible` son los únicos que
 * dejan el shell SIN teñir por una causa que no es el fondo. */
type Estado =
  | "apagado" | "apagado-video" | "sin-enfasis" | "sin-fondo" | "cache" | "extraido" | "sin-acento"
  | "fallo" | "salida-ilegible" | "error-interno"

const ESTADO_PATH = `${GLib.get_user_cache_dir()}/gigishell/acento-estado.json`

/**
 * Deja escrito si el fondo actual se enfatizó o no, y por qué. Es la salida que
 * faltaba: antes un fallo del extractor dejaba el tema de fábrica sin ningún rastro
 * y era imposible distinguir "no hay acento" de "no se llegó a calcular".
 * `GLib.file_set_contents` escribe a un temporal y renombra: nunca queda a medias.
 */
function registrar(estado: Estado, fondo: string, intentos: number, paleta: string[] | null, detalle = "") {
  const datos = {
    estado,
    enfatizado: paleta !== null,
    fondo,
    acentos: paleta,
    intentos,
    detalle,
    hora: new Date().toISOString(),
  }
  if (estado === "fallo" || estado === "salida-ilegible" || estado === "error-interno") {
    console.error(`[acento] ${estado} (${intentos} intentos) ${fondo}: ${detalle}`)
  }
  try {
    const dir = GLib.path_get_dirname(ESTADO_PATH)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    GLib.file_set_contents(ESTADO_PATH, JSON.stringify(datos, null, 2))
  } catch (_) { /* el registro es informativo: nunca debe romper el cálculo */ }
}

/** Esperas entre reintentos del extractor. Un fallo del entorno suele ser pasajero
 * (arranque con la CPU saturada, imagen a medio copiar tras cambiarla). */
const REINTENTOS_MS = [1500, 4000]

function pausa(ms: number): Promise<void> {
  return new Promise((resolver) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolver()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** Punto de entrada: pase lo que pase dentro, nunca sale una promesa rechazada
 * (como `void recalcular()` las tragaba sin dejar rastro) y el shell queda con el
 * tema de fábrica, no a medio teñir. */
async function recalcular() {
  const token = ++peticion
  try {
    await calcular(token)
  } catch (error) {
    if (token !== peticion) return
    registrar("error-interno", currentWallpaper.get(), 0, null, String((error as Error)?.message ?? error))
    try { pintar(hojaDePaleta(null)) } catch (_) { /* nada más que hacer */ }
  }
}

/** El énfasis de la ficha del fondo puesto tal como lo usa la decisión. Si cambia,
 * se recalcula; si se edita otra cosa de `wallpapers.json` (una franja, otro fondo),
 * no. */
function enfasisDe(fondo: string): string {
  const e = wallpapersConfig.get().fondos[fondo]
  return JSON.stringify([e?.sinEnfasis ?? false, e?.acentos ?? null, firmaImagenDe(fondo)])
}
let enfasisVisto = ""

async function calcular(token: number) {
  const fondo = currentWallpaper.get()
  enfasisVisto = enfasisDe(fondo)
  const video = esVideo(fondo)
  const decision = decidirAcento({
    activado: acentoAdaptativoEnabled.get(),
    video,
    acentoVideos: acentoVideos.get(),
    fondo: wallpapersConfig.get().fondos[fondo],
    manuales: ajustesAcento.get().manuales,
  })

  if (decision.tipo === "apagado") {
    pintar(hojaDePaleta(null))
    registrar("apagado", "", 0, null)
    return
  }
  // Sin fondo conocido no hay nada que extraer, pero tampoco hay que borrar el
  // acento vigente: `wallpaper.json` se reescribe entero en cada cambio y el
  // monitor puede pillarlo a medias. Un parpadeo al azul por eso sería peor que
  // conservar un instante el color anterior, que además es el mismo casi siempre.
  if (fondo === "") {
    registrar("sin-fondo", "", 0, null, "wallpaper.json sin `current`")
    return
  }
  if (decision.tipo === "fabrica") {
    pintar(hojaDePaleta(null))
    registrar(decision.motivo, fondo, 0, null)
    return
  }

  // La caché primero, y SIN pasar por el bucle de eventos: acertar tiene que ser
  // pintar en el acto. Un `await` aquí metería un fotograma con los colores del
  // fondo anterior en el caso normal, que es justo el que hay que dejar fino.
  const barra = hexFondoBarra()
  const parametros = argumentoParametros(ajustesAcento.get().parametros)
  const selloActual = selloDe(fondo, barra, parametros)
  const guardada = selloActual === "" ? null : buscarEntrada(cargarCache(), fondo, selloActual)
  if (guardada !== null) {
    pintarPaleta(guardada.acentos, decision.manuales)
    registrar("cache", fondo, 0, guardada.acentos)
    return
  }

  const r = await extraer(fondo, barra, parametros, selloActual, () => token === peticion)
  if (r === null || token !== peticion) return   // llegó tarde: manda una petición posterior
  pintarPaleta(r.paleta, decision.manuales)
  registrar(r.estado, fondo, r.intentos, r.paleta, r.detalle)
}

type Extraccion = { paleta: string[] | null, estado: Estado, detalle: string, intentos: number }

/**
 * Lanza el extractor sobre un fondo, con reintentos, y guarda en la caché lo que
 * sea propiedad de la imagen. `null` si `sigueVigente` dice que ya no hace falta.
 *
 * Reintentos: solo para fallos del ENTORNO (rc != 0 sin `sin-acento`, o una
 * salida que no parsea). `sin-acento` es una propiedad de la imagen y no se
 * reintenta. Cada espera comprueba `sigueVigente`: si el fondo cambió, esta
 * petición ya no pinta nada y la nueva se encarga.
 *
 * ⚠️ SIN ESPERA DE ARRANQUE (issue #378). Antes el extractor no se lanzaba hasta
 * 3 s después de arrancar AGS, para no competir con la construcción de ventanas.
 * Pero `wallpaper.sh` publica el fondo de la sesión casi a la vez (al instante en
 * el portátil), y con la caché fría —un sorteo que cae en una imagen sin paleta
 * guardada— el shell salía con el tema de fábrica y cambiaba de color segundos
 * después de verse. El extractor es otro proceso y `execAsync` no bloquea GTK: se
 * lanza en cuanto se sabe el fondo.
 *
 * Un vídeo se analiza por un fotograma suyo (`muestra`, al 10 %: muchos arrancan en
 * negro) que prepara `preparar-fondo.py`, el mismo que usa wallpaper.sh: casi siempre
 * ya está en caché. La caché del acento sigue con la ruta y el sello del VÍDEO, así
 * que acertar no necesita el fotograma.
 */
async function extraer(
  fondo: string, barra: string, parametros: string, selloActual: string, sigueVigente: () => boolean,
): Promise<Extraccion | null> {
  // Un vídeo, o una imagen con corrección, se analiza por lo que da preparar-fondo.py.
  const preparado = esVideo(fondo) || firmaImagenDe(fondo) !== ""
  let paleta: string[] | null = null
  let estado: Estado = "fallo"
  let detalle = ""
  let intentos = 0

  for (;;) {
    intentos++
    try {
      const analizar = preparado ? String(JSON.parse(await execAsync(prioridadNormal(["python3", PREPARAR, fondo])))?.muestra ?? "") : fondo
      if (!sigueVigente()) return null
      paleta = paletaDeSalida(await execAsync(prioridadNormal(["python3", EXTRACTOR, analizar, `--fondo-barra=${barra}`, parametros])))
      estado = paleta !== null ? "extraido" : "salida-ilegible"
      detalle = paleta !== null ? "" : "el extractor salió con 0 pero la línea no es una paleta válida"
    } catch (error) {
      paleta = null
      const mensaje = String((error as Error)?.message ?? error)
      if (mensaje.includes(MARCA_SIN_ACENTO)) {
        estado = "sin-acento"
        detalle = "la imagen no tiene color suficiente"
      } else {
        estado = "fallo"
        detalle = mensaje.trim().slice(0, 300)
      }
    }

    if (estado === "extraido" || estado === "sin-acento") break
    if (!sigueVigente()) return null
    if (intentos > REINTENTOS_MS.length) break
    await pausa(REINTENTOS_MS[intentos - 1])
    if (!sigueVigente()) return null
  }

  // Solo se cachea lo que es propiedad de la imagen: una paleta buena o `sin-acento`.
  if (selloActual !== "" && (estado === "extraido" || estado === "sin-acento")) {
    guardarCache({ ruta: fondo, sello: selloActual, acentos: paleta })
  }
  return { paleta, estado, detalle, intentos }
}

/**
 * La paleta que sale de un fondo cualquiera (no tiene por qué ser el puesto), sin
 * fijados encima: `null` si no tiene color o no se pudo calcular. La usa la ficha
 * del fondo en Orion para enseñar «los calculados». Comparte caché con el acento,
 * así que abrir la ficha del fondo puesto no lanza nada, y calcular la de otro deja
 * su paleta lista para cuando se ponga.
 */
export async function paletaCalculada(fondo: string): Promise<string[] | null> {
  try {
    const barra = hexFondoBarra()
    const parametros = argumentoParametros(ajustesAcento.get().parametros)
    const selloActual = selloDe(fondo, barra, parametros)
    const guardada = selloActual === "" ? null : buscarEntrada(cargarCache(), fondo, selloActual)
    if (guardada !== null) return guardada.acentos
    return (await extraer(fondo, barra, parametros, selloActual, () => true))?.paleta ?? null
  } catch (_) {
    return null
  }
}

/**
 * Arranca el acento adaptativo. Idempotente.
 *
 * `app.ts` lo llama ANTES de construir las ventanas: con la caché en caliente nacen
 * ya teñidas; en frío el shell arranca con sus colores de reserva —un tema completo
 * y válido, no un estado a medias— y se tiñe en cuanto el extractor contesta.
 */
export function initAcentoAdaptativo() {
  if (arrancado) return
  arrancado = true

  const display = Gdk.Display.get_default()
  if (display === null) return   // sin display no hay shell al que teñir

  provider = new Gtk.CssProvider()
  provider.connect("parsing-error", (_p, _s, error) => {
    console.error("[acento] CSS inválido:", error.message)
  })
  Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER)

  // Los tres disparos: cambiar de fondo, encender o apagar el ajuste, y cambiar el
  // tema de fondo del shell. El segundo tiene que recalcular de verdad, no solo
  // repintar, porque al encenderlo el acento del fondo que ya está puesto todavía no
  // se ha extraído nunca. El tercero, porque la corrección de legibilidad depende del
  // fondo de la barra (su sello distinto fuerza una extracción nueva). Los tres son
  // `createState`, que no notifica si el valor no cambia: sin sondeo ni coste en reposo.
  currentWallpaper.subscribe(() => void recalcular())
  acentoAdaptativoEnabled.subscribe(() => void recalcular())
  acentoVideos.subscribe(() => void recalcular())
  // La ficha de cada fondo en Orion (quitar enfatización, colores propios) vive en
  // `wallpapers.json`. Se escribe también al tocar franjas o grupos: solo se
  // recalcula si cambió lo del fondo PUESTO, y entonces acierta en caché.
  wallpapersConfig.subscribe(() => {
    if (enfasisDe(currentWallpaper.get()) !== enfasisVisto) void recalcular()
  })
  fondoShell.subscribe(() => void recalcular())
  // El cuarto: los ajustes avanzados. Con retardo, porque un deslizador emite un
  // valor por píxel y cada uno con la caché fría sería un `python3`: se recalcula
  // cuando el usuario deja de moverlo. Un acento fijado a mano no cambia el sello,
  // así que ese caso acierta en caché y se pinta sin proceso.
  let recalculoPendiente = 0
  ajustesAcento.subscribe(() => {
    if (recalculoPendiente !== 0) GLib.source_remove(recalculoPendiente)
    recalculoPendiente = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETARDO_AJUSTES_MS, () => {
      recalculoPendiente = 0
      void recalcular()
      return GLib.SOURCE_REMOVE
    })
  })

  // Cambiar de fondo ANTES de este arranque (el `setTimeout` de 4 s) no avisaba a
  // nadie: aún no había suscripción, y un aviso perdido del monitor de inotify en
  // esa ventana dejaba el estado en memoria con el fondo viejo. Se relee del disco.
  releerEstadoFondo()
  void recalcular()
}
