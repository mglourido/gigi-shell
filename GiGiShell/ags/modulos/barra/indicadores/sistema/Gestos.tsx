// Indicador del MODO GESTOS: mientras el escritorio se maneja con la mano,
// aparece un icono en la pastilla del sistema, al lado del de cámara.
//
// El color, los glifos y su significado están documentados en
// `docs/hyprland-modulos/gestos/README.md`.
// No es un botón: vive dentro del botón de Quick Settings. Se apaga desde Ajustes
// o con SUPER+SHIFT+G.
import { createComputed, createState } from "ags"
import { Gtk } from "ags/gtk4"
import { crearCicloVida } from "../../../../utilidades/cicloVida"
import { descripcionGestos, gestos } from "../../../../servicios/gestos/estado"
import { tituloBarra } from "../../componentes/tituloBarra"

/** Glifos del indicador: normal y en espera. */
const ICONO = "󱄄"
const ICONO_ESPERA = "󱐵"

export default function Gestos() {
  const cicloVida = crearCicloVida()

  // Mismo patrón que `Camara.tsx`: estado propio alimentado por UNA suscripción
  // dada de baja al desmontar. Este widget lo monta y lo DESMONTA
  // `RanuraCondicionalBarra` en cada encendido del modo, así que una suscripción
  // sin baja se acumularía una por uso, no una por sesión.
  const [descripcion, setDescripcion] = createState(descripcionGestos(gestos.get()))
  const [viendo, setViendo] = createState(gestos.get().mano)
  const [enEspera, setEnEspera] = createState(gestos.get().estado === "espera")
  // Los valores iniciales se siembran a mano arriba: `subscribe` no dispara al
  // registrarse, y el widget nace justo cuando el modo se enciende.
  cicloVida.suscribir(gestos, (g) => {
    setDescripcion(descripcionGestos(g))
    // En espera el icono no se ilumina aunque el modelo siga viendo la mano:
    // ahí «te veo» sería engañoso, porque verte no lleva a hacer nada.
    setViendo(g.mano && g.estado !== "espera")
    setEnEspera(g.estado === "espera")
  })

  return (
    <box
      valign={Gtk.Align.CENTER}
      $={(self: Gtk.Widget) => tituloBarra(self, descripcion)}
      cssClasses={["gestos-indicador"]}
    >
      <label
        cssClasses={createComputed([viendo, enEspera], (v, espera) => {
          const clases = ["icon", "gestos-icono"]
          if (espera) clases.push("en-espera")
          else if (v) clases.push("viendo")
          return clases
        })}
        label={enEspera((e) => (e ? ICONO_ESPERA : ICONO))}
      />
    </box>
  )
}
