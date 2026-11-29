// modulos/ajustes/wallpapers/TarjetaArranque.tsx — Ajustes > Wallpapers > «Al iniciar sesión».
//
// La espera de la animación del fondo al arrancar (`esperaArranqueFondo`, que lee
// `hypr/scripts/wallpaper.sh`) y el botón que pide medirla en el próximo inicio
// (`modulos/medicion-arranque/`). Sin valor guardado es automática, y el campo enseña lo que haría
// `wallpaper.sh`: ESPERA_ARRANQUE_AUTO con algún monitor externo, 0 con solo un panel interno (el
// mismo criterio por nombre de conector que su `esperar_pantalla`).

import { createComputed, onCleanup } from "ags"
import app from "ags/gtk4/app"
import { Gtk } from "ags/gtk4"
import { BotonAjustes, FilaAjuste, TarjetaAjustes, TextoInformativo } from "../componentes"
import {
  ESPERA_ARRANQUE_AUTO, ESPERA_ARRANQUE_MAX, esperaArranqueFondo, medirEsperaArranque,
  setEsperaArranqueFondo, setMedirEsperaArranque,
} from "../preferences"
import textos from "../../../textos/ajustes/wallpapers.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

const PANEL_INTERNO = /^(eDP|LVDS|DSI)-/

function esperaAutomatica(): number {
  const conectores = app.get_monitors().map((m) => m.get_connector() ?? "")
  return conectores.some((c) => !PANEL_INTERNO.test(c)) ? ESPERA_ARRANQUE_AUTO : 0
}

const decimal = (n: number) => n.toFixed(1).replace(".", ",")

export default function TarjetaArranque() {
  const t = textos.arranque
  const auto = esperaAutomatica()

  const campo = Gtk.SpinButton.new_with_range(0, ESPERA_ARRANQUE_MAX, 0.1)
  campo.set_digits(1)
  campo.set_valign(Gtk.Align.CENTER)
  campo.set_css_classes(["account-entry", "sp-espera-arranque"])
  // El campo no se reconstruye: solo se sincroniza, y sin re-emitir lo que acaba de llegar del estado.
  let sincronizando = false
  const pintar = () => {
    sincronizando = true
    campo.set_value(esperaArranqueFondo.get() ?? auto)
    sincronizando = false
  }
  pintar()
  const id = campo.connect("value-changed", () => {
    if (!sincronizando) setEsperaArranqueFondo(campo.get_value())
  })
  const desuscribir = esperaArranqueFondo.subscribe(pintar)
  onCleanup(() => {
    desuscribir()
    campo.disconnect(id)
  })

  const infoEspera = esperaArranqueFondo((v) => v === null
    ? formatearTexto(t.esperaInfoAuto, { segundos: decimal(ESPERA_ARRANQUE_AUTO) })
    : formatearTexto(t.esperaInfo, { segundos: decimal(v) }))
  const infoMedir = createComputed(() => medirEsperaArranque() ? t.medirPendiente : t.medirInfo)

  return (
    <TarjetaAjustes titulo={t.titulo} icono="󰍹">
      <box cssClasses={["dev-row"]}>
        <TextoInformativo label={t.explicacion} />
      </box>
      <FilaAjuste titulo={t.espera} informacion={infoEspera}>
        <BotonAjustes visible={esperaArranqueFondo((v) => v !== null)} onClicked={() => setEsperaArranqueFondo(null)}>
          <label label={t.automatica} />
        </BotonAjustes>
        {campo}
      </FilaAjuste>
      <FilaAjuste titulo={t.medir} informacion={infoMedir}>
        <BotonAjustes onClicked={() => setMedirEsperaArranque(!medirEsperaArranque.get())}>
          <label label={medirEsperaArranque((m) => m ? t.cancelar : t.medirBoton)} />
        </BotonAjustes>
      </FilaAjuste>
    </TarjetaAjustes>
  )
}
