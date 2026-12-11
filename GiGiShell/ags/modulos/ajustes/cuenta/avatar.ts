import { createState } from "ags"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import GdkPixbuf from "gi://GdkPixbuf"
import textos from "../../../textos/ajustes/cuenta.json" with { type: "json" }

// XDG_DATA_HOME, no el cache: la foto se elige en Ajustes y no se regenera desde
// ningún master, así que en ~/.cache un limpiador la borraría para siempre. La
// comparten hyprlock (hyprlock.conf) y bin/link.sh (que migra la ruta vieja).
export const AVATAR_PATH = `${GLib.get_user_data_dir()}/gigishell/face.png`

// Lado de la copia que se guarda. Los consumidores pintan círculos pequeños —AGS a
// 30 px (barra) y 46 px (Ajustes > Cuenta), hyprlock a 26 px con `rounding = -1`—,
// así que 1024 es holgado a propósito: la foto se importa UNA vez y es la única que
// queda (el original puede desaparecer), mientras que guardarla a la medida de hoy
// obligaría a volver a pedirla el día que un consumidor crezca o el monitor tenga
// más escala. Lo que sí se recorta es lo que no aporta nada: una foto de móvil de
// 12 MP se decodificaba entera —en AGS, en cada redibujado— para caber en un botón.
const LADO_AVATAR = 1024

// Las fases caras van por las variantes `_async` de GdkPixbuf: elegir una foto de
// móvil congelaba Ajustes ~0,4 s con 12 MP y ~0,7 s con 48 MP, todo en el hilo de
// GTK. La cabecera (60-170 ms) y el PNG (~165 ms) corren de verdad en el pool de
// hilos de GIO. La DECODIFICACIÓN no: con gdk-pixbuf 2.44 (glycin) la variante
// `_async` sigue bloqueando el hilo principal lo mismo que la síncrona (medido:
// ~140 ms con 12 MP, ~300 ms con 48 MP); se usa igual porque no cuesta más y en los
// gdk-pixbuf sin glycin sí va en un hilo. Sacarla de ahí exigiría hablar con glycin
// directamente (`gi://Gly`, `Loader.load_async`), que decodifica en otro proceso.
// Cada envoltorio cierra su flujo pase lo que pase.
function leerTamano(origen: string): Promise<[number, number]> {
  return new Promise((resolver, rechazar) => {
    GdkPixbuf.Pixbuf.get_file_info_async(origen, null, (_fuente, resultado) => {
      try {
        const [formato, ancho, alto] = GdkPixbuf.Pixbuf.get_file_info_finish(resultado)
        if (formato && ancho > 0 && alto > 0) return resolver([ancho, alto])
      } catch (_) { /* ilegible: mismo aviso que un formato desconocido */ }
      rechazar(new Error(textos.avisos.imagenInvalida))
    })
  })
}

function decodificar(origen: string, ancho: number, alto: number, reducir: boolean): Promise<GdkPixbuf.Pixbuf> {
  const flujo = Gio.File.new_for_path(origen).read(null)
  return new Promise((resolver, rechazar) => {
    const terminar = (_fuente: unknown, resultado: Gio.AsyncResult) => {
      try {
        const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(resultado)
        if (pixbuf) resolver(pixbuf)
        else rechazar(new Error(textos.avisos.imagenInvalida))
      } catch (error) {
        rechazar(error)
      } finally {
        try { flujo.close(null) } catch (_) { /* ya cerrado */ }
      }
    }
    if (reducir) GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(flujo, ancho, alto, true, null, terminar)
    else GdkPixbuf.Pixbuf.new_from_stream_async(flujo, null, terminar)
  })
}

function guardarPng(pixbuf: GdkPixbuf.Pixbuf, ruta: string): Promise<void> {
  const flujo = Gio.File.new_for_path(ruta).replace(null, false, Gio.FileCreateFlags.NONE, null)
  return new Promise((resolver, rechazar) => {
    pixbuf.save_to_streamv_async(flujo, "png", [], [], null, (_fuente, resultado) => {
      try {
        GdkPixbuf.Pixbuf.save_to_stream_finish(resultado)
      } catch (error) {
        try { flujo.close(null) } catch (_) { /* ya cerrado */ }
        return rechazar(error)
      }
      flujo.close_async(GLib.PRIORITY_DEFAULT, null, (_flujo, cierre) => {
        try { flujo.close_finish(cierre); resolver() } catch (error) { rechazar(error) }
      })
    })
  })
}

// El recorte cuadrado se hace AQUÍ, al importar, y no al pintar: con la copia ya
// cuadrada los tres consumidores enseñan el mismo encuadre sin ponerse de acuerdo
// (AGS lo recorta por código en `AvatarPerfil.tsx`; hyprlock, con lo que decida su
// bloque `image`). Una foto apaisada es donde se nota.
async function cuadrarYReducir(origen: string): Promise<GdkPixbuf.Pixbuf> {
  const [anchoOrigen, altoOrigen] = await leerTamano(origen)

  // UNA sola reducción de calidad, y al final. Aquí solo se acota lo que queda en
  // memoria: la decodificación a escala devuelve ya reducido el pixbuf que retiene
  // JS (hasta que pase el GC), y la foto entera solo vive dentro de la carga. El
  // techo es el DOBLE del objetivo porque reducir en dos pasos (decodificar justo a
  // 1024 y volver a escalar) emborrona, y porque al filtro final le viene bien tener
  // de sobra. Con `preserve_aspect_ratio` la caja AMPLIARÍA una imagen ya pequeña,
  // así que solo se aplica si hay que tirar.
  const menorLado = Math.min(anchoOrigen, altoOrigen)
  const techo = LADO_AVATAR * 2
  const factor = menorLado > techo ? techo / menorLado : 1
  const pixbuf = await decodificar(origen, Math.ceil(anchoOrigen * factor), Math.ceil(altoOrigen * factor), factor < 1)

  // El cuadrado centrado es el mismo antes que después de girar (giros de 90° y
  // espejos llevan el centro al centro y conservan el lado menor), así que se recorta
  // y se reduce en la orientación del fichero y se endereza al final, sobre 1024²:
  // girar la imagen entera costaba ~35 ms más en el hilo de GTK.
  const lado = Math.min(pixbuf.get_width(), pixbuf.get_height())
  // Método del pixbuf, no función estática con el origen de primer argumento: eso
  // es la forma de PyGObject y aquí sale como `new_subpixbuf is not a function`.
  const recorte = pixbuf.new_subpixbuf(
    Math.floor((pixbuf.get_width() - lado) / 2),
    Math.floor((pixbuf.get_height() - lado) / 2),
    lado,
    lado,
  )
  // Nada que reducir: una foto ya pequeña se guarda tal cual antes que ampliarla.
  // HYPER y no BILINEAR: el bilineal de GdkPixbuf está pensado para ampliar y al
  // encoger deja la cara lavada; HYPER es el que la documentación manda para
  // reducir. Es el filtro caro, pero corre una sola vez, al elegir la foto.
  const reducido = lado <= LADO_AVATAR
    ? recorte
    : recorte.scale_simple(LADO_AVATAR, LADO_AVATAR, GdkPixbuf.InterpType.HYPER) ?? recorte

  // Las fotos de móvil vienen derechas por EXIF, no por píxeles: sin esto una
  // vertical se guarda TUMBADA. GdkPixbuf no lo aplica solo, solo deja la etiqueta
  // como opción del pixbuf, y ni el subpixbuf ni la copia escalada la heredan: se
  // copia del decodificado antes de enderezar.
  pixbuf.copy_options(reducido)
  return reducido.apply_embedded_orientation() ?? reducido
}

// Las importaciones se encadenan: las dos escriben el mismo temporal, y un doble
// disparo (o dos monitores) intercalados dejarían un PNG mezclado. Gana la última.
let cola: Promise<void> = Promise.resolve()

/**
 * Importa `origen` como foto de perfil: recorte cuadrado centrado, reducción a
 * {@link LADO_AVATAR} y PNG en {@link AVATAR_PATH}. Asíncrona: la cabecera y la
 * codificación corren fuera del hilo de GTK (la decodificación, no siempre: ver
 * arriba).
 *
 * La escritura es en un temporal + `move`, no directa sobre el destino: hyprlock o
 * el propio AGS pueden estar leyendo el fichero, y un PNG a medio escribir se lee
 * como imagen corrupta (avatar en blanco) en vez de dar un error.
 */
export function importarFotoPerfil(origen: string): Promise<void> {
  const importacion = cola.then(async () => {
    const destino = Gio.File.new_for_path(AVATAR_PATH)
    const temporal = Gio.File.new_for_path(`${AVATAR_PATH}.nuevo`)
    GLib.mkdir_with_parents(GLib.path_get_dirname(AVATAR_PATH), 0o700)
    await guardarPng(await cuadrarYReducir(origen), temporal.get_path()!)
    temporal.move(destino, Gio.FileCopyFlags.OVERWRITE, null, null)
  })
  cola = importacion.catch(() => {})
  return importacion
}

export const [avatarRevision, setAvatarRevision] = createState(0)

export function refreshAvatar(): void {
  setAvatarRevision(avatarRevision.get() + 1)
}
