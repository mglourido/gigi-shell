// Lógica pura de Ajustes > Actualizaciones: interpreta lo que imprime
// `updates-monitor.sh --revisar` y decide qué comando actualiza cada grupo.
import type { PaqueteActualizable } from "./actualizacionesDatos"

export type Prioridad = "kernel" | "gpu" | "watched"
export type EstadoGrupo = "ok" | "error" | "no_disponible"
export interface PaquetePendiente extends PaqueteActualizable { prioridad: Prioridad | "" }
export interface GrupoPaquetes { estado: EstadoGrupo; paquetes: PaquetePendiente[] }

export interface RevisionActualizaciones {
  /** Segundos Unix. */
  revisado: number
  gestor: string
  ayudante: string
  updateCmd: string
  sistema: GrupoPaquetes
  aur: GrupoPaquetes
  shell: { estado: EstadoGrupo; rama: string; pendientes: number; cambios: string[] }
}

const PRIORIDADES = ["kernel", "gpu", "watched"]
const texto = (v: unknown) => typeof v === "string" ? v : ""
const numero = (v: unknown) => typeof v === "number" && v > 0 ? Math.floor(v) : 0
const estado = (v: unknown): EstadoGrupo => v === "ok" || v === "no_disponible" ? v : "error"

function grupo(v: any): GrupoPaquetes {
  const paquetes = Array.isArray(v?.paquetes) ? v.paquetes : []
  return {
    estado: estado(v?.estado),
    paquetes: paquetes.filter((p: any) => p && texto(p.name)).map((p: any) => ({
      name: p.name, from: texto(p.from), to: texto(p.to),
      prioridad: PRIORIDADES.includes(p.prioridad) ? p.prioridad : "",
    })),
  }
}

/** Lanza si la salida no es una revisión: quien llama lo enseña como error, no como «al día». */
export function interpretarRevision(salida: string): RevisionActualizaciones {
  const d = JSON.parse(salida)
  if (!d || typeof d !== "object" || !numero(d.revisado)) throw new Error("revisión sin datos")
  return {
    revisado: numero(d.revisado),
    gestor: texto(d.gestor),
    ayudante: texto(d.ayudante),
    updateCmd: texto(d.updateCmd),
    sistema: grupo(d.sistema),
    aur: grupo(d.aur),
    shell: {
      estado: estado(d.shell?.estado),
      rama: texto(d.shell?.rama),
      pendientes: numero(d.shell?.pendientes),
      cambios: (Array.isArray(d.shell?.cambios) ? d.shell.cambios : []).filter((c: unknown) => texto(c))
        // «[FEAT] Barra: …»: la etiqueta es para quien desarrolla.
        .map((c: string) => c.replace(/^\[[A-Z]+\]\s*/, "")),
    },
  }
}

export const prioritarios = (r: RevisionActualizaciones): PaquetePendiente[] =>
  [...r.sistema.paquetes, ...r.aur.paquetes].filter((p) => p.prioridad)

/** Lo que se lista bajo cada origen: los prioritarios ya salen arriba. */
export const normales = (g: GrupoPaquetes): PaquetePendiente[] => g.paquetes.filter((p) => !p.prioridad)

/** GiGiShell cuenta como una sola actualización, tenga los commits que tenga. */
export const totalPendientes = (r: RevisionActualizaciones): number =>
  r.sistema.paquetes.length + r.aur.paquetes.length + (r.shell.pendientes ? 1 : 0)

export const incompleta = (r: RevisionActualizaciones): boolean =>
  [r.sistema, r.aur, r.shell].some((g) => g.estado === "error")

// Van a un `sh -c`: fuera todo nombre que no lo sea o que pueda leerse como una opción.
const nombres = (paquetes: PaquetePendiente[]) =>
  paquetes.filter((p) => p.prioridad && /^[A-Za-z0-9@_+][A-Za-z0-9@._+-]*$/.test(p.name)).map((p) => p.name)

export const comandoSistema = (r: RevisionActualizaciones): string => r.updateCmd
export const comandoAur = (r: RevisionActualizaciones): string => r.ayudante ? `${r.ayudante} -Sua` : ""

/** `instalador` llega ya entrecomillado para el shell. La rama se pasa porque, sin ella,
 *  install.sh cambiaría a `main` un equipo que sigue otra. */
export function comandoShell(r: RevisionActualizaciones, instalador: string): string {
  const rama = /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(r.shell.rama) ? `GIGISHELL_BRANCH=${r.shell.rama} ` : ""
  return `${rama}bash ${instalador} --actualizar`
}

/** Solo los prioritarios. Es una actualización parcial, que Arch no admite oficialmente: la
 *  interfaz lo avisa y pide confirmar. Fuera de Arch no se ofrece. */
export function comandoPrioritarios(r: RevisionActualizaciones): string {
  if (r.gestor !== "arch") return ""
  const sistema = nombres(r.sistema.paquetes)
  const aur = r.ayudante ? nombres(r.aur.paquetes) : []
  return [
    sistema.length ? `sudo pacman -Sy --needed ${sistema.join(" ")}` : "",
    aur.length ? `${r.ayudante} -S --needed ${aur.join(" ")}` : "",
  ].filter(Boolean).join(" && ")
}

/** El instalador ya hace el `-Syu` con el ayudante de AUR, así que con el shell pendiente basta él. */
export function comandoTodo(r: RevisionActualizaciones, instalador: string): string {
  if (r.shell.pendientes) return comandoShell(r, instalador)
  return r.ayudante ? `${r.ayudante} -Syu` : comandoSistema(r)
}
