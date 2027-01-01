// Qué rutas de servicio se pueden personalizar (Ajustes > Sistema > Rutas de configuración y el
// instalador). Los directorios de la detección son los de `directorios_servicio`, en
// `bin/rutas-servicios.sh`: si cambian allí, cambian aquí.

export const SERVICIOS_RUTA = ["kde", "mime", "udev", "modulos", "logind", "sddm", "sudoers"] as const
export type ServicioRuta = (typeof SERVICIOS_RUTA)[number]
export type RutasServicios = Partial<Record<ServicioRuta, string>>

/** El fichero que GiGiShell instala en cada uno. sudo tiene varios y solo los lee root. */
export const FICHERO_SERVICIO: Record<Exclude<ServicioRuta, "sudoers">, string> = {
  kde: "kdeglobals",
  mime: "mimeapps.list",
  udev: "99-gigishell-usb-writeback.rules",
  modulos: "i2c-dev.conf",
  logind: "99-gigishell-powerkey.conf",
  sddm: "zz-gigishell.conf",
}

/** La ruta lista para guardar, "" si está vacía (detectar) o `null` si no es absoluta. */
export function normalizarRuta(texto: string): string | null {
  const ruta = texto.trim()
  if (!ruta) return ""
  if (!ruta.startsWith("/") || /[\x00-\x1f\x7f]/.test(ruta)) return null
  return ruta.replace(/\/+$/, "") || "/"
}

/** Lo válido del JSON. Lanza si no es un objeto. */
export function interpretarRutas(json: string): RutasServicios {
  const datos = JSON.parse(json)
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) throw new Error("no es un objeto")
  const rutas: RutasServicios = {}
  for (const servicio of SERVICIOS_RUTA) {
    const ruta = typeof datos[servicio] === "string" ? normalizarRuta(datos[servicio]) : null
    if (ruta) rutas[servicio] = ruta
  }
  return rutas
}

const conSubdirectorio = (subdirectorio: string) =>
  ["/etc", "/run", "/usr/local/lib", "/usr/lib"].map((base) => `${base}/${subdirectorio}`)

/** Dónde busca cada servicio, en orden de precedencia. */
export function directoriosPorDefecto(servicio: ServicioRuta, configSistema: string[]): string[] {
  switch (servicio) {
    case "kde":
    case "mime": return configSistema
    case "udev": return conSubdirectorio("udev/rules.d")
    case "modulos": return conSubdirectorio("modules-load.d")
    case "logind": return conSubdirectorio("systemd/logind.conf.d")
    case "sddm": return ["/etc/sddm.conf.d"]
    case "sudoers": return ["/etc/sudoers.d"]
  }
}
