import { Gtk } from "ags/gtk4"
import { createComputed, createMemo, createState, type Accessor } from "ags"
import GLib from "gi://GLib"
import {
  idModoActivo,
  nightRules,
  nightRulesEnabled,
  setNightRulesAndSave,
} from "../../../servicios/pantalla/service"
import { activeRuleFor, type NightRule } from "../../../servicios/pantalla/schedule"
import { TextoInformativo } from "../componentes"
import textos from "../../../textos/ajustes/pantalla.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear.ts"
import CampoNumerico from "./CampoNumerico.tsx"
import CanalesPantalla, { SelectorRegla } from "./CanalesPantalla.tsx"

const horaActual = () => {
  const fecha = GLib.DateTime.new_now_local()
  return { h: fecha.get_hour(), m: fecha.get_minute() }
}

const [horaHorario, establecerHoraHorario] = createState(horaActual())
export { horaHorario }
let idReloj: number | null = null
let referenciasReloj = 0

export function adquirirRelojHorario(): void {
  establecerHoraHorario(horaActual())
  if (idReloj === null) {
    idReloj = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
      try { establecerHoraHorario(horaActual()) }
      catch (error) { console.error("[ajustes] no se pudo actualizar la hora del horario:", error) }
      return GLib.SOURCE_CONTINUE
    })
  }
  referenciasReloj++
}

export function liberarRelojHorario(): void {
  referenciasReloj = Math.max(0, referenciasReloj - 1)
  if (referenciasReloj > 0 || idReloj === null) return
  const anterior = idReloj
  idReloj = null
  GLib.source_remove(anterior)
}

// Franja con final vs. "solo la hora a la que empieza" (`end: null`). El segundo existe
// porque obligar a poner un final para decir "a las 22:00 ponla cálida" era justo la queja:
// no siempre se sabe —ni importa— cuándo acaba, y encadenar reglas es más natural.
const MODOS_HORA = [
  { label: textos.reglas.horario.hasta, value: "range" },
  { label: textos.reglas.horario.enAdelante, value: "open" },
]
// Final que se propone al convertir una regla abierta en franja: 8 h después, que es lo
// que dura una noche. Nunca `start` (franja vacía: no regiría nunca).
const FIN_PREDETERMINADO = (inicio: string) => {
  const [h, m] = inicio.split(":")
  return `${String((Number(h) + 8) % 24).padStart(2, "0")}:${m}`
}

const CLAVE_REGLA = Symbol("clave-regla")
let siguienteClaveRegla = 1

/** Mantiene la identidad del widget al reemplazar inmutablemente una regla. */
export function claveReglaHorario(regla: NightRule): number {
  const registro = regla as unknown as Record<symbol, number>
  if (!registro[CLAVE_REGLA]) registro[CLAVE_REGLA] = siguienteClaveRegla++
  return registro[CLAVE_REGLA]
}

export default function FilaReglaHorario({
  regla,
  indice,
}: {
  regla: NightRule
  indice: Accessor<number>
}) {
  const actual = createComputed(() => nightRules()[indice()] ?? regla)

  const actualizar = (cambios: Partial<NightRule>) => {
    const posicion = indice.get()
    const reglas = nightRules.get().slice()
    if (!reglas[posicion]) return
    reglas[posicion] = { ...reglas[posicion], ...cambios }
    setNightRulesAndSave(reglas)
  }
  const establecerParteHora = (campo: "start" | "end", parte: 0 | 1, valor: number) => {
    const reglaActual = nightRules.get()[indice.get()]
    if (!reglaActual) return
    const partes = (reglaActual[campo] ?? FIN_PREDETERMINADO(reglaActual.start)).split(":")
    partes[parte] = String(valor).padStart(2, "0")
    actualizar({ [campo]: `${partes[0]}:${partes[1]}` } as Partial<NightRule>)
  }
  const borrar = () => setNightRulesAndSave(
    nightRules.get().filter((_, posicion) => posicion !== indice.get()),
  )

  const memorizar = <T,>(obtener: (regla: NightRule) => T) =>
    createMemo(() => obtener(actual()))
  const horaInicio = memorizar((valor) => Number(valor.start.split(":")[0]))
  const minutoInicio = memorizar((valor) => Number(valor.start.split(":")[1]))
  const finEditable = memorizar((valor) => valor.end ?? FIN_PREDETERMINADO(valor.start))
  const horaFin = createMemo(() => Number(finEditable().split(":")[0]))
  const minutoFin = createMemo(() => Number(finEditable().split(":")[1]))
  const modoHora = memorizar((valor) => valor.end == null ? "open" : "range")

  const canalesActivos = createComputed(() => {
    if (!nightRulesEnabled() || idModoActivo() !== null) return [] as string[]
    const hora = horaHorario()
    const reglas = nightRules()
    const estaRegla = reglas[indice()]
    if (!estaRegla) return [] as string[]
    const canales: string[] = []
    if (activeRuleFor(hora, reglas, "temp") === estaRegla) {
      canales.push(textos.reglas.canales.luzNocturnaBreve)
    }
    if (activeRuleFor(hora, reglas, "brightness") === estaRegla) {
      canales.push(textos.reglas.canales.brilloBreve)
    }
    return canales
  })

  return (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={4}
      cssClasses={canalesActivos((canales) =>
        canales.length ? ["sp-rule-card", "active"] : ["sp-rule-card"])}
    >
      <box spacing={5} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
        <label cssClasses={["sp-rule-chan", "narrow"]} label={textos.reglas.horario.desde} halign={Gtk.Align.START} />
        <CampoNumerico valor={horaInicio} minimo={0} maximo={23} alConfirmar={(valor) => establecerParteHora("start", 0, valor)} />
        <TextoInformativo label=":" />
        <CampoNumerico valor={minutoInicio} minimo={0} maximo={59} alConfirmar={(valor) => establecerParteHora("start", 1, valor)} />
        <SelectorRegla opciones={MODOS_HORA} valor={modoHora} alSeleccionar={(modo) =>
          actualizar({ end: modo === "open" ? null : finEditable.get() })} />
        <box spacing={5} valign={Gtk.Align.CENTER} visible={modoHora((modo) => modo === "range")}>
          <CampoNumerico valor={horaFin} minimo={0} maximo={23} alConfirmar={(valor) => establecerParteHora("end", 0, valor)} />
          <TextoInformativo label=":" />
          <CampoNumerico valor={minutoFin} minimo={0} maximo={59} alConfirmar={(valor) => establecerParteHora("end", 1, valor)} />
        </box>
        <label
          cssClasses={["sp-rule-active-chip"]}
          label={textos.reglas.horario.vigente}
          visible={canalesActivos((canales) => canales.length > 0)}
          tooltipText={canalesActivos((canales) => formatearTexto(
            textos.reglas.horario.tooltipVigente,
            { canales: canales.join(" · ") },
          ))}
          valign={Gtk.Align.CENTER}
        />
        <box hexpand />
        <button cssClasses={["sp-rule-del"]} onClicked={borrar} valign={Gtk.Align.CENTER} tooltipText={textos.reglas.acciones.borrar}>
          <label label="󰅖" />
        </button>
      </box>

      <CanalesPantalla actual={actual} alCambiar={actualizar} />
    </box>
  )
}
