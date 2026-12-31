// Lo que el antivirus analiza ahora y lo que espera: primero lo que ha pedido el usuario.

import { For, createComputed, createState, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import { AjusteInterruptor, BotonAjustes, TarjetaAjustes, TextoInformativo, TituloSubseccion } from "../componentes"
import { avAhorroForzados, setAvAhorroForzados } from "../../../servicios/seguridad/preferencias"
import ArbolCarpeta from "./ArbolCarpeta"
import FilaArchivo from "./FilaArchivo"
import { ahora, cancelarAnalisis, ordenRechazada, vivo } from "../../../servicios/seguridad/antivirus"
import { duracionAproximada, reloj, segundosRestantes, type EnCurso as Analisis, type Pausa } from "../../../servicios/seguridad/antivirusDatos"
import { formatearBytes } from "../../../servicios/disco/formato"
import textos from "../../../textos/ajustes/seguridad.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

const t = textos.cola

function progreso(f: Analisis, pausa: Pausa | null, segundos: number): string {
  const partes: string[] = []
  if (pausa !== null) partes.push(t.pausas[pausa])
  else if (f.inicio === null) partes.push(t.cola)
  else {
    partes.push(reloj(segundos - f.inicio))
    const quedan = segundosRestantes(f, segundos)
    if (quedan !== null) partes.push(formatearTexto(t.quedan, { tiempo: duracionAproximada(quedan) }))
  }
  if (f.carpeta && f.total > 0) partes.push(formatearTexto(t.archivos, { hechos: f.hechos, total: f.total }))
  if (f.tanda) partes.push(formatearTexto(t.tanda, f.tanda))
  if (f.tam > 0) partes.push(formatearBytes(f.tam))
  return partes.join(" · ")
}

/** La fila se construye una vez por análisis (`<For id>`): lo que cambia se lee por accessor. */
function FilaAnalisis({ inicial, lista, pausaComun }: {
  inicial: Analisis
  lista: Accessor<Analisis[]>
  pausaComun?: Accessor<Pausa | null>
}) {
  const analisis = lista((l) => l.find((f) => f.id === inicial.id) ?? inicial)
  const datos = createComputed(() => progreso(analisis(), analisis().pausa ?? pausaComun?.() ?? null, ahora()))
  const [abierto, establecerAbierto] = createState(false)
  const [cancelando, establecerCancelando] = createState(false)
  const cancelar = async () => {
    establecerCancelando(true)
    if (!await cancelarAnalisis(inicial.id)) establecerCancelando(false)
  }
  const boton = (
    <BotonAjustes onClicked={cancelar} sensitive={cancelando((c) => !c)}><label label={t.cancelar} /></BotonAjustes>
  )
  if (!inicial.carpeta) {
    return <box cssClasses={["dev-row"]}><FilaArchivo ruta={inicial.ruta} datos={datos}>{boton}</FilaArchivo></box>
  }
  // El botón de cancelar va fuera del que despliega: uno dentro de otro no recibe bien los clics.
  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["dev-row", "av-carpeta"]}>
      <box spacing={6}>
        <button cssClasses={["flat", "av-desplegar"]} hexpand onClicked={() => establecerAbierto(!abierto.get())}>
          <FilaArchivo ruta={inicial.ruta} carpeta datos={datos}>
            <label cssClasses={["av-chevron"]} label={abierto((a) => a ? "󰅀" : "󰅂")} />
          </FilaArchivo>
        </button>
        {boton}
      </box>
      <ArbolCarpeta carpeta={inicial.ruta} actual={analisis((a) => a.actual)} abierto={abierto} />
    </box>
  )
}

export default function EnCurso() {
  const forzados = vivo((v) => v?.forzados ?? [])
  const automaticos = vivo((v) => v?.automaticos ?? [])
  const ocultos = vivo((v) => v ? Math.max(0, v.totalAutomaticos - v.automaticos.length) : 0)
  return (
    <TarjetaAjustes titulo={textos.tarjetas.enCurso} icono="󰍉">
      <AjusteInterruptor
        titulo={t.ahorro.titulo}
        informacion={t.ahorro.descripcion}
        activo={avAhorroForzados}
        alAlternar={() => setAvAhorroForzados(!avAhorroForzados.get())}
      />
      <box cssClasses={["dev-row"]} visible={ordenRechazada}>
        <TextoInformativo cssClasses={["av-destacado", "aviso"]} label={t.rechazado} />
      </box>
      <box cssClasses={["dev-row"]} visible={vivo((v) => v === null)}>
        <TextoInformativo label={t.sinMonitor} />
      </box>
      <box cssClasses={["dev-row"]} visible={vivo((v) => v !== null && v.forzados.length + v.automaticos.length === 0)}>
        <TextoInformativo label={t.vacia} />
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} visible={forzados((l) => l.length > 0)}>
        <box cssClasses={["dev-row"]}><TituloSubseccion label={t.forzados} /></box>
        <box orientation={Gtk.Orientation.VERTICAL}>
          <For each={forzados} id={(f: Analisis) => f.id}>
            {(f: Analisis) => <FilaAnalisis inicial={f} lista={forzados} />}
          </For>
        </box>
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} visible={automaticos((l) => l.length > 0)}>
        <box cssClasses={["dev-row"]}><TituloSubseccion label={t.automaticos} /></box>
        <box orientation={Gtk.Orientation.VERTICAL}>
          <For each={automaticos} id={(f: Analisis) => f.id}>
            {(f: Analisis) => <FilaAnalisis inicial={f} lista={automaticos} pausaComun={vivo((v) => v?.pausaAutomaticos ?? null)} />}
          </For>
        </box>
        <box cssClasses={["dev-row"]} visible={ocultos((n) => n > 0)}>
          <TextoInformativo label={ocultos((n) => formatearTexto(t.masAutomaticos, { n }))} />
        </box>
      </box>
    </TarjetaAjustes>
  )
}
