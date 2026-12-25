// «Sin analizar», «Amenazas» y, plegado al final, lo que el usuario ha ignorado de ambos.

import { For, createComputed, createState, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import { BotonAjustes, PaginacionAjustes, TarjetaAjustes, TextoInformativo, TituloAjuste, usarPaginacion } from "../componentes"
import FilaArchivo from "./FilaArchivo"
import {
  analizar, atenderAmenaza, atenderAnalisis, historial, ignorarAmenaza, ignorarAnalisis, verInforme, vivo,
} from "../../../servicios/seguridad/antivirus"
import { duracionAproximada, nombreAmenaza, type Amenaza, type Ruta, type SinAnalizar } from "../../../servicios/seguridad/antivirusDatos"
import { formatearBytes, formatearFecha } from "../../../servicios/disco/formato"
import { carpetaCorta } from "../../guardian/rutas"
import textos from "../../../textos/ajustes/seguridad.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

const FILAS = 8

/** Clave de fila con sus datos dentro: si algo cambia (fecha, reintentos), la fila se rehace. */
const claveDe = (x: unknown) => JSON.stringify(x)

function Lista<T>({ elementos, vacia, fila }: { elementos: Accessor<T[]>; vacia: string; fila: (x: T) => any }) {
  const { pagina, paginas, visibles, irAPagina } = usarPaginacion(elementos, FILAS)
  return (
    <box orientation={Gtk.Orientation.VERTICAL}>
      <box cssClasses={["dev-row"]} visible={elementos((l) => l.length === 0)}><TextoInformativo label={vacia} /></box>
      <box orientation={Gtk.Orientation.VERTICAL}>
        <For each={visibles} id={claveDe}>{(x: T) => <box cssClasses={["dev-row"]}>{fila(x)}</box>}</For>
      </box>
      <box cssClasses={["dev-row"]} visible={paginas((n) => n > 1)}>
        <PaginacionAjustes pagina={pagina} paginas={paginas} alCambiar={irAPagina} />
      </box>
    </box>
  )
}

function FilaSinAnalizar({ x }: { x: SinAnalizar }) {
  const t = textos.sinAnalizar
  const datos = [formatearBytes(x.tam), formatearFecha(x.fecha)]
  if (x.reintentos > 0) datos.push(x.reintentos === 1 ? t.unReintento : formatearTexto(t.reintentos, { n: x.reintentos }))
  if (x.estimado !== null) datos.push(formatearTexto(t.tardaria, { tiempo: duracionAproximada(x.estimado) }))
  const pedido = vivo((v) => v?.forzados.some((f) => f.ruta === x.ruta) ?? false)
  return (
    <FilaArchivo ruta={x.ruta} datos={datos.join(" · ")}
      destacado={x.parcial !== null ? formatearTexto(t.parcial, { n: x.parcial }) : t.motivos[x.motivo]}>
      <BotonAjustes variante="principal" sensitive={pedido((p) => !p)} onClicked={() => analizar(x)}><label label={t.analizar} /></BotonAjustes>
      <BotonAjustes onClicked={() => ignorarAnalisis(x)}><label label={t.ignorar} /></BotonAjustes>
    </FilaArchivo>
  )
}

function FilaAmenaza({ x }: { x: Amenaza }) {
  const t = textos.amenazas
  const datos = [`${formatearBytes(x.tam)} · ${formatearFecha(x.fecha)}`]
  datos.push(x.antivirus === "virustotal"
    ? formatearTexto(t.porVirustotal, { detectan: x.detectan, motores: x.motores }) : t.porClamav)
  if (x.interno) datos.push(formatearTexto(t.dentro, { ruta: x.interno }))
  if (x.carpeta) datos.push(formatearTexto(t.carpeta, { ruta: carpetaCorta(x.carpeta + "/") }))
  if (x.resuelta) datos.push(t.resuelta)
  return (
    <FilaArchivo ruta={x.ruta} datos={datos.join("\n")} destacado={nombreAmenaza(x.firma)}
      claseDestacado={x.resuelta ? "resuelta" : "amenaza"}>
      <BotonAjustes visible={x.sha256 !== null} onClicked={() => x.sha256 && verInforme(x.sha256)}><label label={t.informe} /></BotonAjustes>
      <BotonAjustes visible={!x.resuelta} onClicked={() => ignorarAmenaza(x.id)}><label label={t.ignorar} /></BotonAjustes>
    </FilaArchivo>
  )
}

type Ignorado = { analisis: Ruta } | { amenaza: Amenaza }

function FilaIgnorado({ x }: { x: Ignorado }) {
  const t = textos.ignorados
  const esAmenaza = "amenaza" in x
  return (
    <FilaArchivo ruta={esAmenaza ? x.amenaza.ruta : x.analisis.ruta}
      datos={esAmenaza ? formatearTexto(t.amenaza, { tipo: nombreAmenaza(x.amenaza.firma) }) : t.analisis}>
      <BotonAjustes onClicked={() => esAmenaza ? atenderAmenaza(x.amenaza.id) : atenderAnalisis(x.analisis)}>
        <label label={t.deshacer} />
      </BotonAjustes>
    </FilaArchivo>
  )
}

function Ignorados() {
  const [abierto, establecerAbierto] = createState(false)
  const todos = historial((h): Ignorado[] => [
    ...h.amenazas.filter((a) => a.ignorada).map((amenaza) => ({ amenaza })),
    ...h.ignorados.map((analisis) => ({ analisis })),
  ])
  const visibles = createComputed(() => abierto() ? todos() : [])
  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["dev-row", "sp-fila-desplegable", "av-ignorados"]} visible={todos((l) => l.length > 0)}>
      <button cssClasses={["flat"]} onClicked={() => establecerAbierto(!abierto.get())}>
        <box spacing={10}>
          <TituloAjuste label={todos((l) => formatearTexto(textos.ignorados.titulo, { n: l.length }))} hexpand />
          <label cssClasses={["av-chevron"]} label={abierto((a) => a ? "󰅀" : "󰅂")} />
        </box>
      </button>
      <box orientation={Gtk.Orientation.VERTICAL} visible={abierto}>
        <Lista elementos={visibles} vacia="" fila={(x: Ignorado) => <FilaIgnorado x={x} />} />
      </box>
    </box>
  )
}

export default function HistorialAntivirus() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={12}>
      <TarjetaAjustes titulo={textos.tarjetas.sinAnalizar} icono="󰋗">
        <box cssClasses={["dev-row"]} visible={historial((h) => h.sinAnalizar.length > 0)}>
          <TextoInformativo label={textos.sinAnalizar.descripcion} />
        </box>
        <Lista elementos={historial((h) => h.sinAnalizar)} vacia={textos.sinAnalizar.vacia}
          fila={(x: SinAnalizar) => <FilaSinAnalizar x={x} />} />
      </TarjetaAjustes>
      <TarjetaAjustes titulo={textos.tarjetas.amenazas} icono="󰀦">
        <Lista elementos={historial((h) => h.amenazas.filter((a) => !a.ignorada))} vacia={textos.amenazas.vacia}
          fila={(x: Amenaza) => <FilaAmenaza x={x} />} />
        <Ignorados />
      </TarjetaAjustes>
    </box>
  )
}
