import { Gtk } from "ags/gtk4"
import { onCleanup, type Accessor } from "ags"

/** Alto de un campo con `ancho` fijo. */
export const ALTO_CAMPO = 32

/** Entrada numérica reactiva que valida y acota el valor al confirmar o perder el foco. */
export default function CampoNumerico({
  valor,
  minimo,
  maximo,
  caracteres = 2,
  relleno = 2,
  ancho,
  alConfirmar,
}: {
  valor: Accessor<number>
  minimo: number
  maximo: number
  caracteres?: number
  relleno?: number
  /** Ancho y alto fijos en px, centrado en la fila: para alinear varios campos de una tarjeta. */
  ancho?: number
  alConfirmar: (valor: number) => void
}) {
  let entrada: Gtk.Entry
  const representar = (numero: number) => String(numero).padStart(relleno, "0")
  const confirmar = () => {
    if (!entrada) return
    const numeroLeido = parseInt(entrada.get_text().trim(), 10)
    const numero = Number.isNaN(numeroLeido)
      ? minimo
      : Math.max(minimo, Math.min(maximo, numeroLeido))
    entrada.set_text(representar(numero))
    alConfirmar(numero)
  }

  return (
    <entry
      cssClasses={["sp-num-input"]}
      maxLength={caracteres}
      // Con ancho fijo el tamaño natural de GTK (widthChars + relleno) sobra y se sumaba al pedido:
      // se reduce a 1 y manda `widthRequest`, igual que `EntradaTextoAjustes`.
      widthChars={ancho ? 1 : caracteres}
      maxWidthChars={ancho ? 1 : -1}
      xalign={0.5}
      widthRequest={ancho ?? -1}
      heightRequest={ancho ? ALTO_CAMPO : -1}
      halign={ancho ? Gtk.Align.END : Gtk.Align.FILL}
      valign={ancho ? Gtk.Align.CENTER : Gtk.Align.FILL}
      hexpand={false}
      $={(self: Gtk.Entry) => {
        entrada = self
        self.set_text(representar(valor.get()))
        onCleanup(valor.subscribe(() => {
          if (!self.has_focus) self.set_text(representar(valor.get()))
        }))
      }}
      onActivate={confirmar}
    >
      <Gtk.EventControllerFocus onLeave={confirmar} />
    </entry>
  )
}
