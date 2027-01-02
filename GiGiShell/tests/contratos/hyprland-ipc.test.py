"""Forma de lo que el shell LEE de la sesión viva de Hyprland: `hyprctl -j`, el socket y los eventos.

Solo consultas; ningún dispatch, eval, keyword ni reload."""

import os
import re
import sys
import unittest
from pathlib import Path

from comun import (RAIZ, correr, exigir, exigir_sesion, hyprctl_json, leer, rompe, salida)

PANTALLA = ("ags/servicios/pantalla/service.ts", "ags/servicios/pantalla/modes.ts",
            "ags/servicios/energia/refrescoAhorro.ts", "ags/servicios/escritorios/areaUtilSalida.ts",
            "hypr/scripts/gestos/hypr.py", "hypr/scripts/grabar-pantalla.sh")
VENTANAS = ("ags/servicios/escritorios/operaciones.ts", "hypr/scripts/anclaje.py",
            "hypr/scripts/gestos/gestos.py", "hypr/scripts/grabar-pantalla.sh",
            "hypr/scripts/apagado-preventivo.sh")
ESCRITORIOS = ("ags/servicios/escritorios/operaciones.ts", "ags/servicios/escritorios/plan.ts",
               "hypr/scripts/anclaje.py")
NUMERO = (int, float)


class Base(unittest.TestCase):
    def setUp(self):
        exigir_sesion()

    def campos(self, objeto, esperados, ficheros):
        for campo, tipo in esperados.items():
            self.assertIn(campo, objeto, f"hyprctl ya no da `{campo}`. {rompe(*ficheros)}")
            valor = objeto[campo]
            self.assertTrue(isinstance(valor, tipo) and (tipo is bool or not isinstance(valor, bool)),
                            f"`{campo}` ahora es {type(valor).__name__} ({valor!r}). {rompe(*ficheros)}")

    def omitir_sin_monitores(self):
        monitores = hyprctl_json("monitors", rompera=PANTALLA)
        self.assertIsInstance(monitores, list, rompe(*PANTALLA))
        if not monitores:
            self.skipTest("la sesión de Hyprland no tiene monitores activos")


class Consultas(Base):
    def test_version(self):
        self.campos(hyprctl_json("version"), {"version": str, "tag": str, "commit": str},
                    ["ags/servicios/sistema/informacionLinux.ts"])

    def test_monitores(self):
        hay_monitores = False
        for orden in (("monitors",), ("monitors", "all")):
            monitores = hyprctl_json(*orden, rompera=PANTALLA)
            self.assertIsInstance(monitores, list, rompe(*PANTALLA))
            hay_monitores |= bool(monitores)
            for m in monitores:
                self.campos(m, {"id": int, "name": str, "description": str, "width": int, "height": int,
                                "refreshRate": NUMERO, "x": int, "y": int, "scale": NUMERO, "transform": int,
                                "reserved": list, "vrr": bool, "focused": bool, "disabled": bool,
                                "currentFormat": str, "mirrorOf": str, "availableModes": list,
                                "activeWorkspace": dict}, PANTALLA)
                # Ficha de Ajustes > Sistema y comparación con lo guardado en Ajustes > Pantalla.
                self.campos(m, {"make": str, "model": str, "physicalWidth": int, "physicalHeight": int,
                                "colorManagementPreset": str},
                            ("ags/modulos/ajustes/sistema/monitores.ts", "ags/servicios/pantalla/modes.ts"))
                self.assertEqual(len(m["reserved"]), 4, "`reserved` ya no son 4 bordes. " + rompe(*PANTALLA))
                self.assertIn("id", m["activeWorkspace"], rompe("hypr/scripts/grabar-pantalla.sh"))
                for modo in m["availableModes"]:
                    self.assertRegex(modo, r"^\d+x\d+@\d+(\.\d+)?Hz$",
                                     "cambió el formato de `availableModes`. " + rompe(*PANTALLA))
        if not hay_monitores:
            self.skipTest("la sesión de Hyprland no tiene monitores")

    def test_ventanas(self):
        ventanas = hyprctl_json("clients", rompera=VENTANAS)
        self.assertIsInstance(ventanas, list, rompe(*VENTANAS))
        if not ventanas:
            self.skipTest("no hay ventanas abiertas")
        for v in ventanas:
            self.campos(v, {"address": str, "mapped": bool, "hidden": bool, "at": list, "size": list,
                            "workspace": dict, "floating": bool, "monitor": int, "class": str,
                            "title": str, "initialClass": str, "pid": int, "fullscreen": int}, VENTANAS)
            self.campos(v, {"initialTitle": str, "xwayland": bool},
                        ("ags/servicios/ventanas/emergentesX11.ts", "ags/servicios/multimedia/presentacionApps.ts"))
            self.assertRegex(v["address"], r"^0x[0-9a-f]+$", rompe(*VENTANAS))
            self.assertIsInstance(v["workspace"].get("id"), int, rompe(*VENTANAS))

    def test_ventana_y_escritorio_activos(self):
        activa = hyprctl_json("activewindow", rompera=["hypr/scripts/gestos/hypr.py"])
        self.assertIsInstance(activa, dict, rompe("hypr/scripts/gestos/hypr.py"))
        if activa:
            self.assertIn("address", activa, rompe("hypr/scripts/gestos/hypr.py"))
        escritorio = hyprctl_json("activeworkspace")
        self.assertIsInstance(escritorio, dict, rompe("hypr/scripts/anclaje.py"))
        if not escritorio:
            self.omitir_sin_monitores()
        self.campos(escritorio, {"id": int}, ["hypr/scripts/anclaje.py"])

    def test_escritorios(self):
        escritorios = hyprctl_json("workspaces", rompera=ESCRITORIOS)
        self.assertIsInstance(escritorios, list, rompe(*ESCRITORIOS))
        if not escritorios:
            self.omitir_sin_monitores()
        self.assertTrue(escritorios, rompe(*ESCRITORIOS))
        for e in escritorios:
            self.campos(e, {"id": int, "monitorID": int, "windows": int}, ESCRITORIOS)

    def test_capas(self):
        ficheros = ("ags/servicios/dispositivos/tecladoVirtual.ts",)
        capas = hyprctl_json("layers", rompera=ficheros)
        self.assertIsInstance(capas, dict, rompe(*ficheros))
        todas = []
        for monitor in capas.values():
            self.assertIsInstance(monitor.get("levels"), dict, "`layers` ya no trae `levels`. " + rompe(*ficheros))
            todas += [c for nivel in monitor["levels"].values() for c in nivel]
        for capa in todas:
            self.campos(capa, {"namespace": str, "h": int}, ficheros)

    def test_separador_de_las_respuestas_de_un_lote(self):
        texto = salida("hyprctl", "--batch", "orden-inventada ; orden-inventada")
        self.assertEqual([r.strip() for r in texto.split("\n\n\n")], ["unknown request"] * 2,
                         "cambió cómo `--batch` separa las respuestas. "
                         + rompe("ags/servicios/escritorios/operaciones.ts"))


class Socket(Base):
    def test_el_cliente_de_los_gestos_habla_con_el_socket(self):
        sys.path.insert(0, str(RAIZ / "hypr/scripts/gestos"))
        sys.dont_write_bytecode = True
        from hypr import Hypr
        cliente = Hypr()
        monitores = cliente.json("monitors")
        self.assertIsInstance(monitores, list,
                              "el socket ya no contesta `j/monitors`. " + rompe("hypr/scripts/gestos/hypr.py"))
        self.assertIsInstance(cliente.json("workspaces"), list, rompe("hypr/scripts/gestos/hypr.py"))
        if not monitores:
            self.skipTest("la sesión de Hyprland no tiene monitores activos")
        rect = cliente.geometria_monitor(monitores[0]["id"])
        self.assertTrue(rect and rect[2] > 100 and rect[3] > 100,
                        f"geometría imposible: {rect}. " + rompe("hypr/scripts/gestos/hypr.py"))

    def test_el_socket_de_eventos_esta_donde_se_busca(self):
        ruta = Path(os.environ["XDG_RUNTIME_DIR"], "hypr", os.environ["HYPRLAND_INSTANCE_SIGNATURE"],
                    ".socket2.sock")
        self.assertTrue(ruta.is_socket(), f"no está {ruta.name}. " + rompe("hypr/scripts/anclaje.py"))


class Eventos(unittest.TestCase):
    """Nombres de evento del socket2 (los que llegan por `AstalHyprland` "event" y a anclaje.py).

    No hay forma de listarlos sin provocarlos: se comprueba que el binario aún contiene el nombre.
    Solo los distintivos; `workspace` o `fullscreen` aparecerían siempre."""

    EVENTOS = {
        "openwindow": ["hypr/scripts/anclaje.py"],
        "openlayer": ["ags/servicios/dispositivos/tecladoVirtual.ts", "ags/servicios/sistema/rofiEventos.ts"],
        "closelayer": ["ags/servicios/dispositivos/tecladoVirtual.ts", "ags/servicios/sistema/rofiEventos.ts"],
        "workspacev2": ["ags/servicios/sistema/rofiEventos.ts", "ags/servicios/juegos/registro.ts"],
        "focusedmon": ["ags/servicios/escritorios/cierreAlCambiarEscritorio.ts", "ags/servicios/juegos/registro.ts"],
        "activewindowv2": ["ags/servicios/juegos/registro.ts"],
    }

    def test_el_compositor_aun_conoce_los_eventos(self):
        binario = Path("/usr/bin/Hyprland")
        if not binario.exists():
            self.skipTest("sin /usr/bin/Hyprland")
        datos = binario.read_bytes()
        for evento, ficheros in self.EVENTOS.items():
            with self.subTest(evento=evento):
                for f in ficheros:  # la tabla no puede quedarse atrás del código
                    self.assertIn(f'"{evento}"', leer(f), f"{f} ya no usa {evento}: actualiza este test")
                self.assertIn(evento.encode(), datos, f"Hyprland ya no nombra `{evento}`. {rompe(*ficheros)}")


class Hyprsunset(Base):
    def test_consultas_por_ipc(self):
        exigir("pgrep")
        if correr("pgrep", "-x", "hyprsunset").returncode != 0:
            self.skipTest("hyprsunset no está en marcha")
        for orden in ("temperature", "gamma"):  # sin valor = consulta
            texto = salida("hyprctl", "hyprsunset", orden).strip()
            self.assertRegex(texto, r"^\d+(\.\d+)?$",
                             f"`hyprctl hyprsunset {orden}` ya no responde un número: {texto!r}. "
                             + rompe("ags/servicios/pantalla/service.ts"))


class OrdenesDeHyprsunset(unittest.TestCase):
    def test_opciones_de_arranque(self):
        exigir("hyprsunset")
        r = correr("hyprsunset", "--help")
        for opcion in ("--temperature", "--gamma"):
            self.assertIn(opcion, r.stdout + r.stderr, rompe("ags/servicios/pantalla/service.ts"))


if __name__ == "__main__":
    unittest.main()
