"""La transición de fondos dibujando de verdad: el binario instalado contra el Hyprland y el awww de la jaula,
con la pantalla a escala fraccionaria. Los tests de su crate no llegan a tener pantallas.

Hyprland siempre ofrece `wp_fractional_scale` y `wp_viewporter`, que son opcionales para el binario: un proxy
de Wayland los esconde para comprobar que sin ellos el fondo también cambia, dibujado a tamaño lógico."""

import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import unittest
from pathlib import Path

from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar
from comun import RAIZ, rompe

BINARIO = Path.home() / ".local/bin/gigishell-transicion-fondo"
ESCALA = 1.25


def _bombear(de, a, registros, del_servidor, ocultas):
    """Reenvía los mensajes (y sus descriptores) quitando los anuncios de las interfaces `ocultas`."""
    pendiente, fds = b"", []
    while True:
        try:
            datos, nuevos, _, _ = socket.recv_fds(de, 65536, 28)
        except OSError:
            break
        if not datos:
            break
        pendiente += datos
        fds += nuevos
        sale = b""
        while len(pendiente) >= 8:
            objeto, cabecera = struct.unpack("=II", pendiente[:8])
            tam, op = cabecera >> 16, cabecera & 0xffff
            if len(pendiente) < tam:
                break
            mensaje, pendiente = pendiente[:tam], pendiente[tam:]
            if not del_servidor and objeto == 1 and op == 1:  # wl_display.get_registry
                registros.add(struct.unpack("=I", mensaje[8:12])[0])
            elif del_servidor and objeto in registros and op == 0:  # wl_registry.global
                largo = struct.unpack("=I", mensaje[12:16])[0]
                if mensaje[16:15 + largo].decode() in ocultas:
                    continue
            sale += mensaje
        if sale:
            a.sendall(sale[socket.send_fds(a, [sale], fds) if fds else 0:])
            for fd in fds:
                os.close(fd)
            fds = []
    try:
        a.shutdown(socket.SHUT_WR)
    except OSError:
        pass


def _proxy(ruta, real, ocultas):
    servidor = socket.socket(socket.AF_UNIX)
    servidor.bind(ruta)
    servidor.listen()

    def aceptar():
        while True:
            cliente, _ = servidor.accept()
            compositor = socket.socket(socket.AF_UNIX)
            compositor.connect(real)
            registros = set()
            for de, a, del_servidor in ((cliente, compositor, False), (compositor, cliente, True)):
                threading.Thread(target=_bombear, args=(de, a, registros, del_servidor, ocultas), daemon=True).start()

    threading.Thread(target=aceptar, daemon=True).start()


class Transicion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not BINARIO.exists():
            raise unittest.SkipTest("sin gigishell-transicion-fondo instalado")
        cls.e = Escritorio()
        cls.addClassCleanup(cls.e.cerrar)
        cls.e.arrancar_fondos()
        if not cls.e.fondos:
            raise unittest.SkipTest("sin awww")
        cls.e.evaluar(f'hl.monitor({{ output = "", mode = "preferred", position = "auto", scale = {ESCALA} }})')
        monitor = lambda: cls.e.hypr("monitors")[0]
        if not esperar(lambda: monitor()["scale"] == ESCALA):
            raise AssertionError(f"el monitor de la jaula no toma la escala: {monitor()}")
        cls.fisico = (monitor()["width"], monitor()["height"])
        cls.logico = tuple(round(v / ESCALA) for v in cls.fisico)
        cls.runtime = os.environ["XDG_RUNTIME_DIR"]
        cls.display = os.environ["WAYLAND_DISPLAY"]
        # El socket de awww se llama como el display: sus órdenes no pueden ir por el proxy.
        falsos = Path("/tmp/awww-directo")
        falsos.mkdir()
        (falsos / "awww").write_text(f'#!/bin/sh\nWAYLAND_DISPLAY={cls.display} exec {shutil.which("awww")} "$@"\n')
        (falsos / "awww").chmod(0o755)
        cls.path = f"{falsos}:{os.environ['PATH']}"

    def cambiar(self, nombre, ocultas):
        """Cambia el fondo por el proxy y devuelve el tamaño de los búferes que ha creado el binario."""
        socket_proxy = f"{self.runtime}/proxy-{nombre}"
        _proxy(socket_proxy, f"{self.runtime}/{self.display}", ocultas)
        nuevo = Path(f"/tmp/{nombre}.jpg")
        shutil.copy(RAIZ / "hypr/fondo-predeterminado.jpg", nuevo)
        entorno = {**os.environ, "WAYLAND_DISPLAY": socket_proxy, "WAYLAND_DEBUG": "1", "PATH": self.path}
        for _ in range(3):  # con la máquina cargada se rinde a propósito (`CARGA_MAX`) y no dibuja
            r = subprocess.run([str(BINARIO), "--nuevo", str(nuevo)], env=entorno, capture_output=True,
                               text=True, timeout=30)
            if "carga lenta" not in r.stderr:
                break
        aviso = rompe("transicion-fondo/src/wayland.rs")
        self.assertEqual(r.returncode, 0, aviso + "\n" + r.stderr[-1500:])
        self.assertRegex(r.stderr, r"contagio: \d+ fotogramas", aviso)
        puesto = subprocess.run(["awww", "query"], capture_output=True, text=True, timeout=10).stdout
        self.assertIn(str(nuevo), puesto, aviso)
        tamanos = re.findall(r"zwp_linux_buffer_params_v1[#@]\d+\.create(?:_immed)?\((?:new id [^,]+, )?(\d+), (\d+)",
                             r.stderr)
        self.assertTrue(tamanos, "no se ha visto crear ningún búfer. " + aviso)
        return {(int(w), int(h)) for w, h in tamanos}

    def test_con_escala_fraccionaria_dibuja_a_tamano_fisico(self):
        self.assertEqual(self.cambiar("fraccionaria", set()), {self.fisico})

    def test_sin_escala_fraccionaria_dibuja_a_tamano_logico(self):
        self.assertEqual(self.cambiar("sin-fraccion", {"wp_fractional_scale_manager_v1"}), {self.logico})

    def test_sin_viewporter_dibuja_a_tamano_logico(self):
        self.assertEqual(self.cambiar("sin-viewporter", {"wp_viewporter"}), {self.logico})


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "awww", "awww-daemon"))
    unittest.main(verbosity=2)
