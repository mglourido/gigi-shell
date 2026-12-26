// Los JSON de ~/.config/gigishell se pueden editar a mano. Si uno no se entiende, el shell arranca
// con los valores por defecto y el primer cambio lo pisaría: antes se deja una copia `.roto`.
import GLib from "gi://GLib"

/** El objeto que hay en `ruta`, o `{}` (ausente, vacío o ilegible; lo ilegible se copia aparte). */
export function leerObjetoOApartar(ruta: string): Record<string, unknown> {
  let texto = ""
  try {
    const [ok, contenido] = GLib.file_get_contents(ruta)
    if (!ok) return {}
    texto = new TextDecoder().decode(contenido)
    const leido = JSON.parse(texto)
    if (leido && typeof leido === "object" && !Array.isArray(leido)) return leido
  } catch (_) { /* ausente o JSON inválido */ }
  if (texto.trim()) {
    try { GLib.file_set_contents(`${ruta}.roto`, texto) } catch (_) { /* sin copia: se sigue */ }
  }
  return {}
}
