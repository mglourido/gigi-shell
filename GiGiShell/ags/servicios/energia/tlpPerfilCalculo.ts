// servicios/energia/tlpPerfilCalculo.ts
//
// Las dos decisiones sobre TLP, puras para probarlas con Node. Las aplican `tlpPerfil.ts`
// (perfil de energía) y `tlpAuto.ts` (configuración «Normal»/«Ahorro»).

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

/**
 * Un paso del cambio de configuración ligado al ahorro. `previo` es el apunte de la
 * configuración que había al entrar (`null` = no hay cambio vigente).
 *
 * Con el apunte puesto no se vuelve a pedir «ahorro»: quien llama repite el paso cada vez
 * que el helper queda libre, e insistir pisaría un cambio manual hecho durante el ahorro.
 * Al salir solo se restaura si sigue puesto lo que pusimos.
 */
export function pasoConfigAhorro(
  quiere: boolean, previo: TlpMode | null, actual: TlpMode,
): { previo: TlpMode | null; aplicar: TlpMode | null } {
  if (quiere) {
    if (previo !== null) return { previo, aplicar: null }
    return { previo: actual, aplicar: actual === "ahorro" ? null : "ahorro" }
  }
  const restaurar = previo !== null && previo !== actual && actual === "ahorro"
  return { previo: null, aplicar: restaurar ? previo : null }
}
