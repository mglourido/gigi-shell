// La configuración instalada y el perfil de ejecución de TLP son independientes.

/** `/etc/tlp.conf` que está puesto: lo elige el selector de Ajustes > Energía. */
export type TlpMode = "normal" | "ahorro"

/** Perfil de energía de TLP impuesto por el shell, con los argumentos del helper. `auto` =
 *  ninguno: TLP elige según la fuente de alimentación. */
export type PerfilTlp = "auto" | "sav" | "ac"

export function perfilDeseado(
  { gaming, ahorro, savEnAhorro }: { gaming: boolean; ahorro: boolean; savEnAhorro: boolean },
): PerfilTlp {
  if (gaming) return "ac"
  return ahorro && savEnAhorro ? "sav" : "auto"
}
