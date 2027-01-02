"""Cada atajo, pulsado de verdad: el Hyprland instalado, con la config del repo y tus ajustes,
ventanas reales y el shell real, todo dentro de una jaula sin pantalla (`_jaula_hyprland.py`).

Se comprueba el EFECTO (lo que Hyprland dice de las ventanas, las capas que aparecen, los ficheros
que salen), así que una actualización que cambie un dispatcher, una orden o una librería lo pone en
rojo. El último caso exige que cada atajo registrado esté probado aquí o excluido con su motivo."""

import collections
import json
import os
import shutil
import subprocess
import time
import unittest
from pathlib import Path

from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar

# Sin efecto que se pueda provocar o leer en una jaula. Cada uno, con su porqué.
EXCLUIDOS = {
    "SWITCH:ON:LID+SWITCH": "la tapa es un interruptor físico: no hay teclado virtual que lo mueva",
    "SWITCH:OFF:LID+SWITCH": "la tapa es un interruptor físico",
    "+MOUSE:274": "solo actúa sobre un aviso real de Steam",
    "SHIFT SUPER+G": "enciende los gestos, que necesitan una cámara",
}
PROBADOS = set()
e = None


def normalizar(atajo):
    *mods, tecla = atajo.split("+")
    return " ".join(sorted(mods)) + "+" + tecla.upper()


def setUpModule():
    global e
    e = Escritorio()
    e.arrancar_shell()


def tearDownModule():
    if e:
        e.cerrar()


class Caso(unittest.TestCase):
    def setUp(self):
        e.vaciar()

    def pulsar(self, atajo, mientras=None):
        PROBADOS.add(normalizar(atajo))
        e.pulsar(atajo, mientras)

    def hasta(self, condicion, mensaje, limite=8):
        self.assertTrue(esperar(condicion, limite), mensaje() if callable(mensaje) else mensaje)

    def nuevas(self, *clases):
        for c in clases:
            e.abrir_ventana(c)

    def por_clase(self, clase):
        return next((v for v in e.ventanas() if v["class"] == clase), None)


class Ventanas(Caso):
    def alternar(self, atajo, campo, puesto, quitado):
        self.nuevas("uno")
        for esperado in (puesto, quitado):
            self.pulsar(atajo)
            self.hasta(lambda: e.activa().get(campo) == esperado, f"{atajo}: {campo} != {esperado}: {e.activa()}")

    def test_pantalla_completa(self):
        self.alternar("SUPER+SHIFT+F", "fullscreen", 2, 0)

    def test_maximizar(self):
        self.alternar("SUPER+SHIFT+W", "fullscreen", 1, 0)

    def test_flotante(self):
        self.alternar("SUPER+SHIFT+Q", "floating", True, False)

    def test_cerrar_la_activa(self):
        self.nuevas("uno", "dos")
        self.pulsar("SUPER+SHIFT+C")
        self.hasta(lambda: [v["class"] for v in e.ventanas()] == ["uno"], lambda: f"quedan {e.ventanas()}")

    def test_cerrar_todas_las_del_escritorio(self):
        self.nuevas("fuera")
        self.pulsar("SUPER+SHIFT+2")
        self.hasta(lambda: self.por_clase("fuera")["workspace"]["id"] == 2, "no se movió al 2")
        self.pulsar("SUPER+1")
        self.hasta(lambda: e.escritorio() == 1, "no volvió al 1")
        self.nuevas("uno", "dos")
        self.pulsar("SUPER+CTRL+SHIFT+C")
        self.hasta(lambda: [v["class"] for v in e.ventanas()] == ["fuera"], lambda: f"quedan {e.ventanas()}")

    def test_foco_y_mover_con_las_flechas(self):
        self.nuevas("uno", "dos")
        x = lambda c: self.por_clase(c)["at"][0]
        izquierda, derecha = sorted(("uno", "dos"), key=x)
        for atajo, clase in (("SUPER+left", izquierda), ("SUPER+right", derecha)):
            self.pulsar(atajo)
            self.hasta(lambda: e.activa().get("class") == clase, lambda: f"{atajo}: activa {e.activa().get('class')}")
        self.pulsar("SUPER+SHIFT+left")
        self.hasta(lambda: x(derecha) < x(izquierda), "SUPER+SHIFT+left no la movió")
        self.pulsar("SUPER+SHIFT+right")
        self.hasta(lambda: x(derecha) > x(izquierda), "SUPER+SHIFT+right no la devolvió")

    def test_dividir_en_vertical_y_moverse_arriba_y_abajo(self):
        self.nuevas("uno", "dos")
        y = lambda c: self.por_clase(c)["at"][1]
        self.pulsar("SUPER+SHIFT+J")
        self.hasta(lambda: y("uno") != y("dos"), "SUPER+SHIFT+J no cambió la división")
        arriba, abajo = sorted(("uno", "dos"), key=y)
        for atajo, clase in (("SUPER+up", arriba), ("SUPER+down", abajo)):
            self.pulsar(atajo)
            self.hasta(lambda: e.activa().get("class") == clase, lambda: f"{atajo}: activa {e.activa().get('class')}")
        self.pulsar("SUPER+SHIFT+up")
        self.hasta(lambda: y(abajo) < y(arriba), "SUPER+SHIFT+up no la movió")
        self.pulsar("SUPER+SHIFT+down")
        self.hasta(lambda: y(abajo) > y(arriba), "SUPER+SHIFT+down no la devolvió")

    def test_arrastrar_y_redimensionar_con_el_raton(self):
        self.nuevas("uno")
        self.pulsar("SUPER+SHIFT+Q")
        self.hasta(lambda: e.activa().get("floating"), "no flota")
        for atajo, campo in (("SUPER+mouse:272", "at"), ("SUPER+mouse:273", "size")):
            v = self.por_clase("uno")
            x, y = v["at"][0] + v["size"][0] // 2, v["at"][1] + v["size"][1] // 2
            e.entrada.mover(x + 20, y + 20)
            time.sleep(0.2)
            self.pulsar(atajo, lambda: (e.entrada.mover(x + 220, y + 140), time.sleep(0.3)))
            self.hasta(lambda: (self.por_clase("uno") or {}).get(campo, v[campo]) != v[campo],
                       f"{atajo}: {campo} no cambió: {v[campo]}")


class Escritorios(Caso):
    def test_ir_a_cada_escritorio(self):
        for i in (2, 3, 4, 5, 6, 7, 8, 9, 10, 1):
            self.pulsar(f"SUPER+{i % 10}")
            self.hasta(lambda: e.escritorio() == i, f"SUPER+{i % 10}: en {e.escritorio()}")

    def test_mover_la_ventana_a_cada_escritorio(self):
        self.nuevas("uno")
        for i in (2, 3, 4, 5, 6, 7, 8, 9, 10, 1):
            self.pulsar(f"SUPER+SHIFT+{i % 10}")
            self.hasta(lambda: self.por_clase("uno")["workspace"]["id"] == i,
                       lambda: f"SUPER+SHIFT+{i % 10}: en {self.por_clase('uno')['workspace']}")
            # Con o sin «seguir a la ventana» (tus ajustes), se vuelve a donde está.
            self.pulsar(f"SUPER+{i % 10}")
            self.hasta(lambda: e.escritorio() == i, "no llega al escritorio")

    def test_escritorio_fijado(self):
        self.pulsar("SUPER+3")
        self.hasta(lambda: e.escritorio() == 3, "no llega al 3")
        self.pulsar("SUPER+SHIFT+S")
        time.sleep(0.3)
        self.pulsar("SUPER+5")
        self.hasta(lambda: e.escritorio() == 5, "no llega al 5")
        for esperado in (3, 5):
            self.pulsar("SUPER+S")
            self.hasta(lambda: e.escritorio() == esperado, f"SUPER+S: en {e.escritorio()}, no en {esperado}")
        self.pulsar("SUPER+3")
        self.hasta(lambda: e.escritorio() == 3, "no llega al 3")
        self.pulsar("SUPER+SHIFT+S")  # se desancla para no dejarlo puesto

    def test_rueda_entre_escritorios_y_mover_ventana_con_ella(self):
        self.nuevas("uno")
        self.pulsar("SUPER+2")
        self.hasta(lambda: e.escritorio() == 2, "no llega al 2")
        self.nuevas("dos")
        for atajo, esperado in (("SUPER+mouse_up", 1), ("SUPER+mouse_down", 2),
                                ("SUPER+ALT+mouse_down", 3), ("SUPER+ALT+mouse_up", 2)):
            self.pulsar(atajo)
            self.hasta(lambda: e.escritorio() == esperado, f"{atajo}: en {e.escritorio()}, no en {esperado}")
        for atajo, esperado in (("SUPER+SHIFT+mouse_down", 3), ("SUPER+SHIFT+mouse_up", 2)):
            self.pulsar(atajo)
            self.hasta(lambda: self.por_clase("dos")["workspace"]["id"] == esperado,
                       lambda: f"{atajo}: {self.por_clase('dos')['workspace']}")
            self.pulsar(f"SUPER+{esperado}")

    def test_compactar(self):
        for n, clase in ((3, "uno"), (6, "dos")):
            self.pulsar(f"SUPER+{n}")
            self.hasta(lambda: e.escritorio() == n, f"no llega al {n}")
            self.nuevas(clase)
        self.pulsar("SUPER+ALT+C")
        ws = lambda: sorted(v["workspace"]["id"] for v in e.ventanas())
        self.hasta(lambda: ws() == [1, 2], lambda: f"escritorios ocupados: {ws()}")

    def test_vista_de_escritorios_mantenida(self):
        """Mientras se sujetan las teclas se ve; al soltar se cierra."""
        self.nuevas("uno")
        vista = []
        self.pulsar("SUPER+Tab", lambda: vista.append(esperar(lambda: "vista-escritorios" in e.capas(), 8)))
        self.assertTrue(vista[0], "SUPER+Tab no abre la vista de escritorios")
        self.hasta(lambda: "vista-escritorios" not in e.capas(), "al soltar no se cierra")

    def test_vista_de_escritorios_fijada(self):
        """Dos toques de Tab la fijan: se queda al soltar y se cierra con Escape."""
        self.pulsar("SUPER+Tab", lambda: (time.sleep(0.02), e.entrada.otro_toque("Tab"), time.sleep(0.3)))
        time.sleep(0.8)
        self.assertIn("vista-escritorios", e.capas(), "no se queda fijada")
        e.pulsar("Escape")
        self.hasta(lambda: "vista-escritorios" not in e.capas(), "Escape no la cierra")

    def test_huecos_y_bordes(self):
        hueco = lambda: e.opcion("general:gaps_out").get("css") or e.opcion("general:gaps_out").get("custom")
        antes = hueco()
        self.pulsar("SUPER+SHIFT+E")
        self.hasta(lambda: hueco() != antes, f"los huecos siguen en {antes}")
        self.pulsar("SUPER+SHIFT+E")
        self.hasta(lambda: hueco() == antes, "no vuelven")


class Paneles(Caso):
    """Cada atajo abre su panel del shell REAL, y el mismo lo cierra."""

    def abre_y_cierra(self, atajo, capa):
        self.assertNotIn(capa, e.capas())
        self.pulsar(atajo)
        self.hasta(lambda: capa in e.capas(), lambda: f"{atajo} no abre {capa}: {e.capas()}")
        time.sleep(0.6)
        self.pulsar(atajo)
        self.hasta(lambda: capa not in e.capas(), lambda: f"{atajo} no cierra {capa}: {e.capas()}")

    def test_notificaciones(self):
        self.abre_y_cierra("SUPER+N", "notification-panel")

    def test_calendario(self):
        self.abre_y_cierra("SUPER+K", "calendar-panel")

    def test_ajustes_rapidos(self):
        self.abre_y_cierra("SUPER+M", "quick-settings")

    def test_ajustes(self):
        self.abre_y_cierra("SUPER+J", "settings-panel")

    def test_orion(self):
        self.abre_y_cierra("SUPER+ALT+SPACE", "orion")

    def test_ocultar_la_barra(self):
        """Se miran los píxeles: según tu ajuste de autoocultado, la barra cambia sin tocar las capas."""
        def franja():
            return subprocess.run(["grim", "-t", "ppm", "-g", "0,0 1920x36", "-"],
                                  capture_output=True, check=True, timeout=10).stdout

        def distinto(a, b):
            return sum(x != y for x, y in zip(a, b)) / len(a)

        e.entrada.mover(960, 600)
        time.sleep(1.5)
        antes = franja()
        self.pulsar("SUPER+B")
        self.hasta(lambda: distinto(franja(), antes) > 0.05, "SUPER+B no cambia la franja de la barra")
        self.pulsar("SUPER+B")
        self.hasta(lambda: distinto(franja(), antes) < 0.03, lambda: f"no vuelve: {distinto(franja(), antes):.2%}")

    def test_suspension_falsa(self):
        estado = lambda: (collections.Counter(e.capas()), e.hypr("monitors")[0]["dpmsStatus"])
        antes = estado()
        self.pulsar("SUPER+SHIFT+D")
        self.hasta(lambda: estado() != antes, "SUPER+SHIFT+D no apaga nada")
        time.sleep(1.5)
        self.pulsar("SUPER+SHIFT+D")
        self.hasta(lambda: estado() == antes, lambda: f"no vuelve: {estado()} / {antes}")


class Lanzadores(Caso):
    def abre_ventana(self, atajo, clase):
        self.pulsar(atajo)
        self.hasta(lambda: any(clase in v["class"].lower() for v in e.ventanas()),
                   lambda: f"{atajo}: no aparece {clase}: {[v['class'] for v in e.ventanas()]}", 25)

    def test_terminal(self):
        self.abre_ventana("SUPER+Q", "kitty")

    @unittest.skipUnless(shutil.which("dolphin"), "sin dolphin")
    def test_gestor_de_archivos(self):
        self.abre_ventana("SUPER+E", "dolphin")

    def abre_rofi(self, atajo):
        self.pulsar(atajo)
        self.hasta(lambda: "rofi" in e.capas(), lambda: f"{atajo}: no sale rofi: {e.capas()}", 15)
        e.pulsar("Escape")
        self.hasta(lambda: "rofi" not in e.capas(), "Escape no cierra rofi")

    def test_lanzador_de_aplicaciones(self):
        self.abre_rofi("SUPER+SPACE")

    def test_selector_de_emojis(self):
        self.abre_rofi("SUPER+period")

    def test_historial_del_portapapeles(self):
        subprocess.run(["cliphist", "store"], input="hola-jaula", text=True, check=True, timeout=10)
        self.abre_rofi("SUPER+V")


class Capturas(Caso):
    def nuevos(self, carpeta, sufijo):
        ruta = e.casa / carpeta
        return set(ruta.glob(f"*{sufijo}")) if ruta.is_dir() else set()

    def fichero_nuevo(self, carpeta, sufijo, antes, atajo):
        self.hasta(lambda: any(f.stat().st_size for f in self.nuevos(carpeta, sufijo) - antes),
                   lambda: f"{atajo}: no sale ningún {sufijo} en ~/{carpeta}", 15)
        return (self.nuevos(carpeta, sufijo) - antes).pop()

    def arrastrar_una_zona(self, atajo):
        """Espera a que `slurp` pida la zona y la marca con el ratón: 300x200."""
        self.pulsar(atajo)
        self.hasta(lambda: "selection" in e.capas(), lambda: f"{atajo}: no pide la zona: {e.capas()}")
        time.sleep(0.4)
        e.entrada.mover(100, 100)
        e.entrada.pulsar([], "mouse:272", lambda: (e.entrada.mover(400, 300), time.sleep(0.2)))

    def test_captura_del_monitor(self):
        carpeta = "Imágenes/Capturas_Pantalla"
        antes = self.nuevos(carpeta, ".png")
        self.pulsar("SUPER+X")
        png = self.fichero_nuevo(carpeta, ".png", antes, "SUPER+X")
        cabecera = png.read_bytes()[:24]
        self.assertEqual(cabecera[:4], b"\x89PNG")
        self.assertEqual(int.from_bytes(cabecera[16:20], "big"), e.hypr("monitors")[0]["width"])

    def test_captura_de_una_zona(self):
        carpeta = "Imágenes/Capturas_Pantalla"
        antes = self.nuevos(carpeta, ".png")
        self.arrastrar_una_zona("SUPER+Z")
        png = self.fichero_nuevo(carpeta, ".png", antes, "SUPER+Z")
        ancho = int.from_bytes(png.read_bytes()[16:20], "big")
        self.assertTrue(290 <= ancho <= 310, f"la zona marcada era de 300 px y salió de {ancho}")
        # El script espera a que hyprshot cierre su salida; wl-copy sigue vivo y no debe retenerla.
        self.hasta(lambda: subprocess.run(["pgrep", "-f", "captura-pantalla.sh"], capture_output=True).returncode,
                   "SUPER+Z: el aviso se retrasa porque algo retiene la salida de hyprshot", 2)

    def grabar(self, atajo, empezar):
        carpeta = "Videos/Grabaciones_Pantalla"
        antes = self.nuevos(carpeta, ".mp4")
        grabando = lambda: subprocess.run(["pgrep", "-x", "wf-recorder"], capture_output=True).returncode == 0
        empezar()
        self.hasta(grabando, f"{atajo}: wf-recorder no arranca", 10)
        time.sleep(1.5)
        return carpeta, antes, grabando

    def parar(self, atajo, carpeta, antes, grabando):
        self.hasta(lambda: not grabando(), f"{atajo}: sigue grabando")
        self.fichero_nuevo(carpeta, ".mp4", antes, atajo)

    @unittest.skipUnless(shutil.which("wf-recorder"), "sin wf-recorder")
    def test_grabar_la_pantalla(self):
        datos = self.grabar("SUPER+SHIFT+X", lambda: self.pulsar("SUPER+SHIFT+X"))
        self.pulsar("SUPER+SHIFT+X")
        self.parar("SUPER+SHIFT+X", *datos)

    @unittest.skipUnless(shutil.which("wf-recorder"), "sin wf-recorder")
    def test_grabar_la_ventana(self):
        self.nuevas("uno")
        def elegir_la_ventana():
            self.pulsar("SUPER+SHIFT+Z")
            self.hasta(lambda: "selection" in e.capas(), "SUPER+SHIFT+Z: no pide la ventana")
            v = self.por_clase("uno")
            time.sleep(0.4)
            e.entrada.mover(v["at"][0] + v["size"][0] // 2, v["at"][1] + v["size"][1] // 2)
            e.entrada.pulsar([], "mouse:272")

        datos = self.grabar("SUPER+SHIFT+Z", elegir_la_ventana)
        self.pulsar("SUPER+SHIFT+Z")
        self.parar("SUPER+SHIFT+Z", *datos)

    @unittest.skipUnless(shutil.which("wf-recorder"), "sin wf-recorder")
    def test_grabar_una_zona(self):
        (e.casa / "Videos/Grabaciones_Pantalla").mkdir(parents=True, exist_ok=True)
        carpeta, antes, grabando = self.grabar("SUPER+SHIFT+P", lambda: self.arrastrar_una_zona("SUPER+SHIFT+P"))
        subprocess.run(["pkill", "-INT", "-x", "wf-recorder"], check=False)
        self.parar("SUPER+SHIFT+P", carpeta, antes, grabando)


class Teclas(Caso):
    """Las teclas de función: la orden que sale tiene que ser la que el equipo entiende."""

    def orden(self, atajo, esperada):
        e.apuntes.unlink(missing_ok=True)
        self.pulsar(atajo)
        self.hasta(lambda: any(esperada in o for o in e.ordenes()), lambda: f"{atajo}: salió {e.ordenes()}")

    def volumen(self, destino):
        r = subprocess.run(["wpctl", "get-volume", destino], capture_output=True, text=True, timeout=10)
        partes = r.stdout.split()
        return (float(partes[1]), "[MUTED]" in r.stdout) if len(partes) > 1 else (None, None)

    def test_volumen_y_microfono(self):
        if not e.audio:
            self.skipTest("sin PipeWire")
        altavoz, micro = "@DEFAULT_AUDIO_SINK@", "@DEFAULT_AUDIO_SOURCE@"
        subprocess.run(["wpctl", "set-volume", altavoz, "50%"], check=True, timeout=10)
        for atajo, destino, esperado in (("XF86AudioRaiseVolume", altavoz, (0.55, False)),
                                         ("XF86AudioLowerVolume", altavoz, (0.50, False)),
                                         ("XF86AudioMute", altavoz, (0.50, True)),
                                         ("XF86AudioMute", altavoz, (0.50, False))):
            self.pulsar(atajo)
            self.hasta(lambda: self.volumen(destino) == esperado, lambda: f"{atajo}: {self.volumen(destino)}")
        antes = self.volumen(micro)[1]
        self.pulsar("XF86AudioMicMute")
        self.hasta(lambda: self.volumen(micro)[1] is not antes, lambda: f"micrófono: {self.volumen(micro)}")

    def test_reproduccion_y_calculadora(self):
        for atajo, esperada in (("XF86AudioNext", "playerctl next"), ("XF86AudioPrev", "playerctl previous"),
                                ("XF86AudioPlay", "playerctl play-pause"),
                                ("XF86AudioPause", "playerctl play-pause"),
                                ("XF86Calculator", "qalculate-gtk")):
            self.orden(atajo, esperada)

    def test_brillo_lo_atiende_el_shell(self):
        for atajo, peticion in (("XF86MonBrightnessUp", "brightness-up"), ("XF86MonBrightnessDown", "brightness-down")):
            self.orden(atajo, f"ags request {peticion}")
            r = subprocess.run(["ags", "request", peticion], capture_output=True, text=True, timeout=10)
            self.assertEqual((r.returncode, r.stdout.strip()), (0, "ok"), f"el shell no atiende {peticion}: {r.stderr}")

    def test_boton_de_encendido(self):
        antes = collections.Counter(e.capas())
        e.apuntes.unlink(missing_ok=True)
        ajustes = e.casa / ".config/gigishell/preferences.json"
        accion = json.loads(ajustes.read_text()).get("accionBotonEncendido") if ajustes.exists() else None
        self.pulsar("XF86PowerOff")
        if accion == "nada":
            return
        self.hasta(lambda: collections.Counter(e.capas()) - antes or e.ordenes()
                   or e.hypr("monitors")[0]["dpmsStatus"] is False,
                   lambda: f"el botón de encendido ({accion or 'por defecto'}) no hace nada")
        e.pulsar("Escape")
        e.evaluar('hl.dispatch(hl.dsp.dpms({ action = "on" }))')


class ZzCobertura(unittest.TestCase):
    """El último: un atajo nuevo sin caso aquí se ve."""

    def test_cada_atajo_tiene_su_prueba(self):
        e.evaluar("local f = io.open('/tmp/usados', 'w') "
                  "for c in pairs(require('gigishell.keybinds').usados) do f:write(c .. '\\n') end f:close()")
        usados = set(Path("/tmp/usados").read_text().splitlines())
        self.assertGreater(len(usados), 60, "no se ha podido leer la lista de atajos")
        sin_probar = sorted(usados - PROBADOS - set(EXCLUIDOS))
        self.assertEqual(sin_probar, [], "atajos sin ninguna prueba")
        self.assertEqual(sorted(set(EXCLUIDOS) - usados), [], "exclusiones de atajos que ya no existen")

    def test_hyprland_no_se_queja_de_la_configuracion(self):
        self.assertEqual([x for x in e.hypr("configerrors") if x], [])


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags",
                                 "awww", "cliphist", "grim", "pgrep", "pkill", "wpctl"))
    unittest.main(verbosity=2)
