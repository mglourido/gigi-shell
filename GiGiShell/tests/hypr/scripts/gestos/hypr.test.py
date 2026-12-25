"""Puente de los gestos con Hyprland: qué órdenes salen por el socket y cómo se leen las respuestas.

El compositor es un socket falso en un directorio temporal: nada llega a la sesión real."""

import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

RAIZ = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(RAIZ / "hypr/scripts/gestos"))
from hypr import Hypr, SinHyprland  # noqa: E402


def monitor(**mas):
    return {"id": 0, "x": 0, "y": 0, "width": 1920, "height": 1200, "scale": 1.25, "transform": 0,
            "reserved": [0, 40, 0, 0], **mas}


class Base(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory(dir="/tmp")      # la ruta de un socket es corta
        self.addCleanup(temporal.cleanup)
        parche = mock.patch.dict(os.environ, {"XDG_RUNTIME_DIR": temporal.name,
                                              "HYPRLAND_INSTANCE_SIGNATURE": "falsa"})
        parche.start()
        self.addCleanup(parche.stop)
        ruta = Path(temporal.name, "hypr/falsa/.socket.sock")
        ruta.parent.mkdir(parents=True)
        self.recibido, self.respuestas = [], {}
        servidor = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        servidor.bind(str(ruta))
        servidor.listen()
        self.addCleanup(servidor.close)
        threading.Thread(target=self.atender, args=(servidor,), daemon=True).start()
        self.hypr = Hypr()

    def atender(self, servidor):
        while True:
            try:
                cliente, _ = servidor.accept()
            except OSError:
                return
            with cliente:
                orden = cliente.recv(4096).decode()
                self.recibido.append(orden)
                cliente.sendall(self.respuestas.get(orden, "ok").encode())


class Ordenes(Base):
    def test_cambiar_de_escritorio_solo_entre_los_que_existen(self):
        self.assertTrue(self.hypr.cambiar_workspace(1))
        self.hypr.cambiar_workspace(-1)
        self.assertEqual(self.recibido, ["dispatch hl.dsp.focus({workspace='e+1'})",
                                         "dispatch hl.dsp.focus({workspace='e-1'})"])

    def test_recolocar_preselecciona_mueve_y_limpia(self):
        self.hypr.recolocar("izquierda", "0xabc")
        self.assertEqual(self.recibido, [
            "dispatch hl.dsp.layout('preselect left')",
            "dispatch hl.dsp.window.move({direction='left', window='address:0xabc'})",
            "dispatch hl.dsp.layout('preselect none')"])

    def test_una_direccion_desconocida_no_manda_nada(self):
        self.assertFalse(self.hypr.recolocar("diagonal", "0xabc"))
        self.assertEqual(self.recibido, [])

    def test_flotar_y_mover_van_en_tabla_y_a_la_ventana_agarrada(self):
        self.hypr.alternar_flotante("0xabc")
        self.hypr.mover("0xabc", 10.7, 20.2)
        self.assertEqual(self.recibido, [
            "dispatch hl.dsp.window.float({action='toggle', window='address:0xabc'})",
            "dispatch hl.dsp.window.move({x=10, y=20, window='address:0xabc'})"])


class Respuestas(Base):
    def test_ventana_activa(self):
        for respuesta, esperado in (("{}", None), ("no es json", None), ("", None), ("[]", None),
                                    ('{"address": "0x1"}', {"address": "0x1"})):
            self.respuestas["j/activewindow"] = respuesta
            self.assertEqual(self.hypr.ventana_activa(), esperado, respuesta)

    def test_el_area_util_es_logica_y_descuenta_la_barra(self):
        self.respuestas["j/monitors"] = json.dumps([monitor(id=1), monitor(x=100)])
        self.assertEqual(self.hypr.geometria_monitor(0), (100.0, 40.0, 1536.0, 920.0))

    def test_en_una_pantalla_girada_se_intercambian_ancho_y_alto(self):
        # `width`/`height` de `j/monitors` son los del modo, sin rotar.
        for transform, ancho, alto in ((1, 960.0, 1496.0), (2, 1536.0, 920.0), (3, 960.0, 1496.0),
                                       (5, 960.0, 1496.0)):
            self.respuestas["j/monitors"] = json.dumps([monitor(transform=transform)])
            self.assertEqual(self.hypr.geometria_monitor(0)[2:], (ancho, alto), f"transform {transform}")

    def test_monitor_ausente_o_respuesta_rota(self):
        for respuesta in (json.dumps([monitor(id=3)]), "{", "{}"):
            self.respuestas["j/monitors"] = respuesta
            self.assertIsNone(self.hypr.geometria_monitor(0), respuesta)


class SinCompositor(unittest.TestCase):
    def test_sin_sesion_no_hay_cliente(self):
        with mock.patch.dict(os.environ, {}, clear=True), self.assertRaises(SinHyprland):
            Hypr()

    def test_compositor_caido_degrada_sin_reventar(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(
                os.environ, {"XDG_RUNTIME_DIR": d, "HYPRLAND_INSTANCE_SIGNATURE": "muerta"}):
            cliente = Hypr()
            self.assertFalse(cliente.cambiar_workspace(1))
            with self.assertRaises(SinHyprland):
                cliente.ventana_activa()


if __name__ == "__main__":
    unittest.main()
