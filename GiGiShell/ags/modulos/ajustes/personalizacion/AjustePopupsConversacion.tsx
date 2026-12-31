// modulos/ajustes/personalizacion/AjustePopupsConversacion.tsx
// Bloque de Notificaciones > General: apps cuyo popup de una misma conversación se sustituye por
// el último mensaje. Quien lo aplica es modulos/notificaciones/popup/pila.ts.
import { ListaClasesVentana } from "../componentes"
import { leerClaseVentanaEnfocada } from "../../../servicios/ventanas/ventanaActual"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }
import { addPopupConversacion, popupsConversacion, removePopupConversacion } from "../preferences"

export default function AjustePopupsConversacion() {
  return (
    <ListaClasesVentana
      leerClaseActual={leerClaseVentanaEnfocada}
      clases={popupsConversacion}
      alAnadir={addPopupConversacion}
      alQuitar={removePopupConversacion}
      textos={textos.popupsConversacion}
    />
  )
}
