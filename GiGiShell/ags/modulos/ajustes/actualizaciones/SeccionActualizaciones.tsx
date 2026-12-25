// Ajustes > Sistema > Actualizaciones. Una sola búsqueda, que lanza el usuario, repartida en
// importantes (lo que también vigila la barra), sistema, AUR y GiGiShell. Actualizar abre la
// terminal predeterminada: es donde sudo puede pedir la contraseña.
import { createComputed, For, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import {
  BotonAjustes, BotonConfirmar, FilaAjuste, ListaAjustes, PaginacionAjustes, TarjetaAjustes, TextoInformativo, usarPaginacion,
} from "../componentes"
import {
  actualizar, buscarActualizaciones, fallo, fase, INSTALADOR, revision,
} from "../../../servicios/sistema/revisionActualizaciones"
import {
  comandoAur, comandoPrioritarios, comandoShell, comandoSistema, comandoTodo, incompleta, normales,
  prioritarios, totalPendientes,
  type EstadoGrupo, type PaquetePendiente, type RevisionActualizaciones,
} from "../../../servicios/sistema/revisionActualizacionesDatos"
import AvisosActualizaciones from "./AvisosActualizaciones"
import textos from "../../../textos/ajustes/actualizaciones.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

const NOMBRES_GESTOR: Record<string, string> = { arch: "pacman", fedora: "dnf", debian: "apt" }

const libre = fase((f) => f === "reposo")
const lanzar = (comando: (r: RevisionActualizaciones) => string) => () => {
  const r = revision.get()
  if (r) actualizar(comando(r))
}

function Resumen() {
  const t = textos.resumen
  const pendientes = revision((r) => r ? totalPendientes(r) : 0)
  const titulo = createComputed(() => {
    const r = revision()
    if (fase() === "buscando") return t.buscando
    if (fase() === "actualizando") return t.actualizando
    if (!r) return t.sinRevisar
    const n = totalPendientes(r)
    if (n) return n === 1 ? t.una : formatearTexto(t.varias, { cantidad: n })
    return incompleta(r) ? t.incompleto : t.alDia
  })
  const informacion = createComputed(() => {
    const r = revision()
    if (fase() === "buscando") return t.buscandoAyuda
    if (fase() === "actualizando") return t.terminal
    const lineas: string[] = []
    if (fallo() === "terminal") lineas.push(t.sinTerminal)
    if (!r) lineas.push(fallo() === "revision" ? t.error : t.sinRevisarAyuda)
    else {
      if (incompleta(r) && totalPendientes(r)) lineas.push(t.incompleto)
      const hora = GLib.DateTime.new_from_unix_local(r.revisado)?.format("%H:%M") ?? ""
      lineas.push(formatearTexto(t.ultima, { hora }))
      if (totalPendientes(r)) lineas.push(t.terminal)
    }
    return lineas.join("\n")
  })
  return (
    <TarjetaAjustes titulo={t.tarjeta} icono="󰚰">
      <FilaAjuste titulo={titulo} informacion={informacion}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={6} valign={Gtk.Align.CENTER}>
          <BotonAjustes variante="principal" label={t.actualizarTodo} sensitive={libre}
            visible={pendientes((n) => n > 0)} onClicked={lanzar((r) => comandoTodo(r, INSTALADOR))} />
          <BotonAjustes label={t.buscar} sensitive={libre} onClicked={() => buscarActualizaciones()} />
        </box>
      </FilaAjuste>
    </TarjetaAjustes>
  )
}

function ListaPaquetes({ paquetes }: { paquetes: Accessor<PaquetePendiente[]> }) {
  const { pagina, paginas, visibles, irAPagina } = usarPaginacion(paquetes)
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["dev-row"]}
      visible={paquetes((l) => l.length > 0)}>
      <ListaAjustes>
        {/* La versión va en la clave: con la misma clave, <For> no repinta la fila. */}
        <For each={visibles} id={(p: PaquetePendiente) => `${p.name} ${p.from} ${p.to}`}>
          {(p: PaquetePendiente) => (
            <box spacing={12} cssClasses={["sp-rule-row"]}>
              <label cssClasses={["sp-clase-nombre"]} label={p.name} hexpand xalign={0} ellipsize={3} />
              <label cssClasses={["sp-field-hint"]} label={p.from && p.to ? `${p.from} → ${p.to}` : p.to}
                valign={Gtk.Align.CENTER} ellipsize={3} />
              {p.prioridad
                ? <label cssClasses={["sp-field-hint"]} label={textos.prioritarias.tipos[p.prioridad]} valign={Gtk.Align.CENTER} />
                : <box />}
            </box>
          )}
        </For>
      </ListaAjustes>
      <box visible={paginas((n) => n > 1)}>
        <PaginacionAjustes pagina={pagina} paginas={paginas} alCambiar={irAPagina} />
      </box>
    </box>
  )
}

function Importantes() {
  const t = textos.prioritarias
  const lista = revision((r) => r ? prioritarios(r) : [])
  return (
    <TarjetaAjustes titulo={t.titulo} icono="󰀦" visible={lista((l) => l.length > 0)}>
      <ListaPaquetes paquetes={lista} />
      <box orientation={Gtk.Orientation.VERTICAL} spacing={8} cssClasses={["dev-row"]}
        visible={revision((r) => !!r && comandoPrioritarios(r) !== "")}>
        <TextoInformativo label={t.ayuda} />
        <BotonConfirmar etiqueta={t.actualizar} etiquetaConfirmar={t.confirmar}
          ocupado={fase((f) => f !== "reposo")} alConfirmar={lanzar(comandoPrioritarios)} />
      </box>
    </TarjetaAjustes>
  )
}

type PropiedadesOrigen = {
  titulo: string | Accessor<string>
  icono: string
  ayuda: string
  estado: (r: RevisionActualizaciones) => EstadoGrupo
  cantidad: (r: RevisionActualizaciones) => number
  comando: (r: RevisionActualizaciones) => string
  children?: any
}

/** Tarjeta de un origen: cuánto tiene pendiente, su botón y, debajo, el detalle. */
function Origen({ titulo, icono, ayuda, estado, cantidad, comando, children }: PropiedadesOrigen) {
  const t = textos.grupo
  const resumen = revision((r) => {
    if (!r) return ""
    if (estado(r) === "error") return t.error
    if (estado(r) === "no_disponible") return t.noDisponible
    const n = cantidad(r)
    return n === 0 ? t.alDia : n === 1 ? t.unPendiente : formatearTexto(t.pendientes, { cantidad: n })
  })
  return (
    <TarjetaAjustes titulo={titulo} icono={icono} visible={revision((r) => r !== null)}>
      <FilaAjuste titulo={resumen} informacion={ayuda}>
        <BotonAjustes label={t.actualizar} sensitive={libre} onClicked={lanzar(comando)}
          visible={revision((r) => !!r && cantidad(r) > 0 && comando(r) !== "")} />
      </FilaAjuste>
      {children}
    </TarjetaAjustes>
  )
}

function OrigenPaquetes({ origen, ...resto }: { origen: "sistema" | "aur" } &
  Pick<PropiedadesOrigen, "titulo" | "icono" | "ayuda" | "comando">) {
  const lista = revision((r) => r ? normales(r[origen]) : [])
  return (
    <Origen {...resto} estado={(r) => r[origen].estado} cantidad={(r) => r[origen].paquetes.length}>
      <box orientation={Gtk.Orientation.VERTICAL}>
        <box cssClasses={["dev-row"]}
          visible={revision((r) => !!r && r[origen].paquetes.length > 0 && normales(r[origen]).length === 0)}>
          <TextoInformativo label={textos.grupo.soloImportantes} />
        </box>
        <ListaPaquetes paquetes={lista} />
      </box>
    </Origen>
  )
}

function OrigenShell() {
  const t = textos.shell
  const cambios = revision((r) => {
    if (!r || !r.shell.cambios.length) return ""
    const otros = r.shell.pendientes - r.shell.cambios.length
    return [...r.shell.cambios.map((c) => `• ${c}`), ...(otros > 0 ? [formatearTexto(t.otros, { cantidad: otros })] : [])].join("\n")
  })
  return (
    <Origen titulo={t.titulo} icono="󰕮" ayuda={t.ayuda} estado={(r) => r.shell.estado}
      cantidad={(r) => r.shell.pendientes} comando={(r) => comandoShell(r, INSTALADOR)}>
      <box cssClasses={["dev-row"]} visible={cambios((c) => c !== "")}>
        <ListaAjustes>
          <box cssClasses={["sp-rule-row"]}><TextoInformativo label={cambios} /></box>
        </ListaAjustes>
      </box>
    </Origen>
  )
}

export default function SeccionActualizaciones() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14} cssClasses={["sp-section", "dev-section"]} hexpand>
      <Resumen />
      <Importantes />
      <OrigenPaquetes origen="sistema" icono="󰏔" ayuda={textos.sistema.ayuda} comando={comandoSistema}
        titulo={revision((r) => formatearTexto(textos.sistema.titulo, { gestor: NOMBRES_GESTOR[r?.gestor ?? ""] ?? "—" }))} />
      <OrigenPaquetes origen="aur" icono="󰣇" ayuda={textos.aur.ayuda} comando={comandoAur}
        titulo={revision((r) => r?.ayudante ? formatearTexto(textos.aur.titulo, { ayudante: r.ayudante }) : textos.aur.tituloSinAyudante)} />
      <OrigenShell />
      <AvisosActualizaciones />
    </box>
  )
}
