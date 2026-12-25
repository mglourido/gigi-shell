// Lo que hay dentro de una carpeta que se está analizando, por niveles: cada uno se lee del disco
// al abrirlo y sus filas se tiran al cerrarlo. Una carpeta puede tener decenas de miles de
// archivos, así que además cada nivel enseña POR_TANDA y el resto a petición.

import { For, createComputed, createState, onCleanup, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import Pango from "gi://Pango"
import { BotonAjustes, TextoInformativo } from "../componentes"
import { IconoArchivo } from "./FilaArchivo"
import { nombreArchivo } from "../../guardian/rutas"
import { compararRutas, estadoEnArbol } from "../../../servicios/seguridad/antivirusDatos"
import textos from "../../../textos/ajustes/seguridad.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

const t = textos.cola.arbol
const POR_TANDA = 60
const LOTE_LECTURA = 500

type Entrada = { ruta: string; carpeta: boolean }

/** Entradas de una carpeta en el orden en que las recorre eventd, sin seguir enlaces (él tampoco). */
function listar(carpeta: string, cancelable: Gio.Cancellable, alAcabar: (entradas: Entrada[]) => void): void {
  const entradas: Entrada[] = []
  const acabar = () => {
    if (!cancelable.is_cancelled()) alAcabar(entradas.sort((a, b) => compararRutas(a.ruta, b.ruta)))
  }
  Gio.File.new_for_path(carpeta).enumerate_children_async("standard::name,standard::type",
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_LOW, cancelable, (origen, resultado) => {
      let enumerador: Gio.FileEnumerator
      try {
        enumerador = origen!.enumerate_children_finish(resultado)
      } catch {
        return acabar()
      }
      const seguir = () => enumerador.next_files_async(LOTE_LECTURA, GLib.PRIORITY_LOW, cancelable, (_e, r) => {
        let leidas: Gio.FileInfo[] = []
        try {
          leidas = enumerador.next_files_finish(r)
        } catch { /* se enseña lo leído */ }
        for (const info of leidas) {
          const tipo = info.get_file_type()
          if (tipo !== Gio.FileType.DIRECTORY && tipo !== Gio.FileType.REGULAR) continue
          try {
            entradas.push({ ruta: `${carpeta}/${info.get_name()}`, carpeta: tipo === Gio.FileType.DIRECTORY })
          } catch { /* nombre que no es UTF-8 */ }
        }
        if (leidas.length > 0) seguir()
        else { enumerador.close_async(GLib.PRIORITY_LOW, null, null); acabar() }
      })
      seguir()
    })
}

function Nodo({ entrada, actual }: { entrada: Entrada; actual: Accessor<string | null> }) {
  const [abierto, establecerAbierto] = createState(false)
  const estado = actual((a) => estadoEnArbol(entrada.ruta, entrada.carpeta, a))
  const cabecera = (
    <box spacing={8}>
      <label cssClasses={["av-chevron"]} label={entrada.carpeta ? abierto((a) => a ? "󰅀" : "󰅂") : ""} />
      <IconoArchivo ruta={entrada.ruta} carpeta={entrada.carpeta} tamano={16} />
      <label cssClasses={["av-arbol-nombre"]} label={nombreArchivo(entrada.ruta)} xalign={0} hexpand
        ellipsize={Pango.EllipsizeMode.MIDDLE} />
      <label cssClasses={estado((e) => ["av-arbol-estado", e])} label={estado((e) => t[e])} />
    </box>
  )
  if (!entrada.carpeta) return <box cssClasses={["av-arbol-fila"]}>{cabecera}</box>
  return (
    <box orientation={Gtk.Orientation.VERTICAL}>
      <button cssClasses={["flat", "av-arbol-fila"]} onClicked={() => establecerAbierto(!abierto.get())}>{cabecera}</button>
      <ArbolCarpeta carpeta={entrada.ruta} actual={actual} abierto={abierto} />
    </box>
  )
}

export default function ArbolCarpeta({ carpeta, actual, abierto }: {
  carpeta: string
  actual: Accessor<string | null>
  abierto: Accessor<boolean>
}) {
  const [entradas, establecerEntradas] = createState<Entrada[] | null>(null)
  const [tope, establecerTope] = createState(POR_TANDA)
  const visibles = createComputed(() => (entradas() ?? []).slice(0, tope()))
  const ocultas = createComputed(() => Math.max(0, (entradas()?.length ?? 0) - tope()))
  let lectura: Gio.Cancellable | null = null

  const soltar = abierto.subscribe(() => {
    lectura?.cancel()
    lectura = null
    if (abierto.get()) {
      lectura = new Gio.Cancellable()
      listar(carpeta, lectura, establecerEntradas)
    } else {
      establecerEntradas(null)
      establecerTope(POR_TANDA)
    }
  })
  onCleanup(() => { soltar(); lectura?.cancel() })

  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["av-arbol"]} visible={abierto}>
      <box orientation={Gtk.Orientation.VERTICAL}>
        <For each={visibles} id={(e: Entrada) => e.ruta}>
          {(e: Entrada) => <Nodo entrada={e} actual={actual} />}
        </For>
      </box>
      <TextoInformativo label={t.vacia} visible={entradas((e) => e !== null && e.length === 0)} />
      <BotonAjustes halign={Gtk.Align.START} visible={ocultas((n) => n > 0)}
        onClicked={() => establecerTope(tope.get() + POR_TANDA)}>
        <label label={ocultas((n) => formatearTexto(t.mas, { n }))} />
      </BotonAjustes>
    </box>
  )
}
