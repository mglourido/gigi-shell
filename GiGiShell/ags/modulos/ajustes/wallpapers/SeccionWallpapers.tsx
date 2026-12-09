// modulos/ajustes/wallpapers/SeccionWallpapers.tsx — Ajustes > Wallpapers.
//
// Qué transición usa el cambio de fondo (las animadas, la de awww, o las animadas salvo en modo
// ahorro), la espera de la animación al iniciar sesión (`TarjetaArranque`) y la transición
// «perfil»: instalar el modelo de recorte, la caché de contornos y una fila por fondo para
// prepararlo y decidir si lo usa. Toda la lógica está en
// `servicios/fondos/perfilTransicion.ts`; aquí no se lanza nada que el usuario no pulse.
//
// Las filas van con `<For id>` y cada una deriva su accessor de `estadoPerfil` por ruta: con clave,
// el objeto de la fila no vuelve a llegar (ver la auditoría del <For> en modulos/barra/CLAUDE.md) y
// leerlo de ahí dejaría el estado viejo pintado sin un solo error.

import { For, type Accessor, createComputed } from "ags"
import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import Interruptor from "../../../componentes/Interruptor"
import {
  BotonAjustes, FilaAjuste, FilaSelector, ListaAjustes, TarjetaAjustes, TextoInformativo, TituloAjuste,
} from "../componentes"
import { miniatura } from "../../orion/components/sections/rice/comunes"
import {
  avisoPerfil, desinstalarPerfil, detenerPreparacion, estadoPerfil, instalarPerfil,
  olvidarFondo, prepararFondos, refrescarPerfil, trabajoPerfil, usarPerfil, vaciarCachePerfil,
  type EstadoPerfil, type FondoPerfil, type TrabajoPerfil,
} from "../../../servicios/fondos/perfilTransicion"
import { formatearBytes } from "../../../servicios/disco/formato"
import { setTransicionFondo, transicionFondo, type TransicionFondo } from "../preferences"
import { DisplaySelect } from "../../../servicios/pantalla/controls"
import TarjetaArranque from "./TarjetaArranque"
import textos from "../../../textos/ajustes/wallpapers.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

// Alto de una fila de la lista (miniatura + nombre + acciones, con su separador): la lista reserva 5.
const ALTO_FILA_FONDO = 67
// 16:9, a más del doble de lo que había: la caché de miniaturas va a 336×192, así que sigue nítida.
const MINI_ANCHO = 96
const MINI_ALTO = 54

const ocupado = trabajoPerfil((t) => t !== null)
const instalado = estadoPerfil((e) => e?.instalado ?? false)

function textoTrabajo(t: TrabajoPerfil, aviso: string): string {
  if (t?.tipo === "instalar") return textos.perfil.instalando
  if (t?.tipo === "desinstalar") return textos.perfil.desinstalando
  if (t?.tipo === "vaciar") return textos.perfil.vaciando
  if (t?.tipo === "preparar") {
    return formatearTexto(textos.perfil.preparando, {
      nombre: GLib.path_get_basename(t.ruta), hecho: t.hecho + 1, total: t.total,
    })
  }
  if (aviso === "sinRam") return textos.perfil.avisoSinRam
  if (aviso === "sinModelo") return textos.perfil.avisoSinModelo
  if (aviso === "error") return textos.perfil.avisoError
  return ""
}

function textoRam(e: EstadoPerfil | null): string {
  if (!e || !e.instalado || e.ramDisponible >= e.ramNecesaria) return ""
  return formatearTexto(textos.perfil.sinRamActual, {
    disponible: formatearBytes(e.ramDisponible), necesaria: formatearBytes(e.ramNecesaria),
  })
}

function FilaFondo({ inicial }: { inicial: FondoPerfil }) {
  const ruta = inicial.ruta
  const fondo: Accessor<FondoPerfil> = estadoPerfil((e) => e?.fondos.find((f) => f.ruta === ruta) ?? inicial)
  const preparandoEste = trabajoPerfil((t) => t?.tipo === "preparar" && t.ruta === ruta)
  const estado = createComputed([fondo, preparandoEste], (f, p) => {
    if (p) return textos.fondos.estadoPreparando
    if (f.estado === "perfil") return textos.fondos.estadoPerfil
    if (f.estado === "contagio") return textos.fondos.estadoContagio
    return textos.fondos.estadoPendiente
  })

  return (
    <box spacing={10} cssClasses={["dev-row", "sp-fila-compacta"]} valign={Gtk.Align.CENTER}>
      {miniatura(ruta, MINI_ANCHO, MINI_ALTO, "rice-thumb-img")}
      <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand valign={Gtk.Align.CENTER}>
        <TituloAjuste label={GLib.path_get_basename(ruta)} ellipsize={3} maxWidthChars={40} />
        <TextoInformativo label={estado} wrap={false} />
      </box>
      <BotonAjustes
        visible={fondo((f) => f.estado === "pendiente")}
        sensitive={createComputed([ocupado, instalado], (o, i) => !o && i)}
        onClicked={() => prepararFondos([ruta])}
      >
        <label label={textos.fondos.preparar} />
      </BotonAjustes>
      <BotonAjustes
        visible={fondo((f) => f.estado !== "pendiente")}
        sensitive={ocupado((o) => !o)}
        cssClasses={["sp-boton-icono"]}
        tooltipText={textos.fondos.borrarCacheAyuda}
        onClicked={() => olvidarFondo(ruta)}
      >
        <label label="󰆴" />
      </BotonAjustes>
      <box visible={fondo((f) => f.estado === "perfil")} valign={Gtk.Align.CENTER} tooltipText={textos.fondos.usar}>
        <Interruptor activo={fondo((f) => f.usar)} alAlternar={() => usarPerfil(ruta, !fondo.get().usar)} />
      </box>
    </box>
  )
}

const OPCIONES_TRANSICION: TransicionFondo[] = ["animada", "ahorro", "awww"]

export default function SeccionWallpapers() {
  // Una lectura por visita: el estado no cambia solo (nada prepara fondos sin pasar por aquí).
  refrescarPerfil()

  const fondos = estadoPerfil((e) => e?.fondos ?? [])
  const pendientes = () => (estadoPerfil.get()?.fondos ?? []).filter((f) => f.estado === "pendiente").map((f) => f.ruta)
  const preparandoTanda = trabajoPerfil((t) => t?.tipo === "preparar")
  const mensaje = createComputed([trabajoPerfil, avisoPerfil], textoTrabajo)
  const ram = estadoPerfil(textoRam)

  return (
    // `display-select-host`: ahí se dibuja la lista del `DisplaySelect` de la transición; el
    // contenido va `valign START` para que el overlay se estire y la lista tenga alto por debajo.
    <overlay cssClasses={["display-select-host"]} vexpand>
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14} cssClasses={["sp-section", "dev-section"]} hexpand valign={Gtk.Align.START}>

      <TarjetaAjustes titulo={textos.transicion.titulo} icono="󰕧">
        <FilaSelector titulo={textos.transicion.modo}
          informacion={transicionFondo((t) => textos.transicion.explicacion[t])}>
          <DisplaySelect compact={false}
            current={transicionFondo((t) => textos.transicion[t])}
            options={transicionFondo((actual) => OPCIONES_TRANSICION.map((value) => ({
              value, label: textos.transicion[value], active: value === actual,
            })))}
            onSelect={(v) => setTransicionFondo(v as TransicionFondo)}
          />
        </FilaSelector>
      </TarjetaAjustes>

      <TarjetaArranque />

      <TarjetaAjustes titulo={textos.perfil.titulo} icono="󰸉">
        <box cssClasses={["dev-row"]}>
          <TextoInformativo label={textos.perfil.explicacion} />
        </box>
        <FilaAjuste titulo={textos.perfil.modelo}
          informacion={instalado((i) => i ? textos.perfil.modeloInstalado : textos.perfil.modeloNoInstalado)}>
          <BotonAjustes sensitive={ocupado((o) => !o)}
            onClicked={() => instalado.get() ? desinstalarPerfil() : instalarPerfil()}>
            <label label={instalado((i) => i ? textos.perfil.desinstalar : textos.perfil.instalar)} />
          </BotonAjustes>
        </FilaAjuste>
        <FilaAjuste titulo={textos.perfil.cache}
          informacion={estadoPerfil((e) => formatearTexto(textos.perfil.cacheUso, {
            usado: formatearBytes(e?.cacheBytes ?? 0), limite: formatearBytes(e?.limiteBytes ?? 0),
          }))}>
          <BotonAjustes sensitive={ocupado((o) => !o)} onClicked={vaciarCachePerfil}>
            <label label={textos.perfil.vaciar} />
          </BotonAjustes>
        </FilaAjuste>
        <box cssClasses={["dev-row"]} visible={ram((t) => t !== "")}>
          <TextoInformativo label={ram} />
        </box>
        <box cssClasses={["dev-row"]} visible={mensaje((t) => t !== "")} spacing={8}>
          <Gtk.Spinner spinning={ocupado} visible={ocupado} />
          <TextoInformativo label={mensaje} />
        </box>
      </TarjetaAjustes>

      <TarjetaAjustes titulo={textos.fondos.titulo} icono="󰋩"
        detalle={
          <box hexpand halign={Gtk.Align.END}>
            <BotonAjustes
              visible={preparandoTanda((p) => !p)}
              sensitive={createComputed([ocupado, estadoPerfil], (o, e) =>
                !o && !!e?.instalado && e.fondos.some((f) => f.estado === "pendiente"))}
              onClicked={() => prepararFondos(pendientes())}
            >
              <label label={textos.fondos.prepararPendientes} />
            </BotonAjustes>
            <BotonAjustes visible={preparandoTanda} onClicked={detenerPreparacion}>
              <label label={textos.fondos.detener} />
            </BotonAjustes>
          </box>
        }>
        <ListaAjustes cantidad={fondos((l) => l.length)} vacia={textos.fondos.vacia} expandir altoFila={ALTO_FILA_FONDO}>
          <For each={fondos} id={(f: FondoPerfil) => f.ruta}>
            {(f: FondoPerfil) => <FilaFondo inicial={f} />}
          </For>
        </ListaAjustes>
      </TarjetaAjustes>
    </box>
    </overlay>
  )
}
