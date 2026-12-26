#!/usr/bin/env python3
"""Pruebas de jaula-wayland.py con un compositor de pega: python3 tests/hypr/scripts/jaula-wayland.test.py

Contrato: la orden solo se ejecuta si el compositor ha aceptado un socket restringido (si no, sale
con 69 sin ejecutarla), y el socket vive exactamente lo que dura la orden."""

import array
import os
import select
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

GUION = Path(__file__).resolve().parents[3] / "hypr/scripts/jaula-wayland.py"
GESTOR = "wp_security_context_manager_v1"


def cadena(texto):
    b = texto.encode() + b"\0"
    return struct.pack("=I", len(b)) + b + b"\0" * (-len(b) % 4)


def leer_cadena(cuerpo):
    largo = struct.unpack_from("=I", cuerpo)[0]
    return cuerpo[4:4 + largo - 1].decode()


class Compositor:
    """Atiende UNA conexión y apunta lo que le piden."""

    def __init__(self, ruta, con_gestor=True):
        self.con_gestor = con_gestor
        self.peticiones = []
        self.fds = []
        self.desconectado = threading.Event()
        self.s = socket.socket(socket.AF_UNIX)
        self.s.bind(str(ruta))
        self.s.listen(1)
        self.s.settimeout(10)
        self.hilo = threading.Thread(target=self.atender, daemon=True)
        self.hilo.start()

    def atender(self):
        c, _ = self.s.accept()
        c.settimeout(10)
        datos, registro, gestor, contexto = b"", None, None, None

        def evento(objeto, codigo, cuerpo):
            c.sendall(struct.pack("=II", objeto, (8 + len(cuerpo)) << 16 | codigo) + cuerpo)

        with c:
            while True:
                trozo, anexos, _, _ = c.recvmsg(4096, socket.CMSG_SPACE(16))
                for nivel, tipo, valor in anexos:
                    if nivel == socket.SOL_SOCKET and tipo == socket.SCM_RIGHTS:
                        self.fds += array.array("i", valor)
                if not trozo:
                    break
                datos += trozo
                while len(datos) >= 8:
                    objeto, cabecera = struct.unpack_from("=II", datos)
                    tam, codigo = cabecera >> 16, cabecera & 0xFFFF
                    if len(datos) < tam:
                        break
                    cuerpo, datos = datos[8:tam], datos[tam:]
                    if objeto == 1 and codigo == 1:
                        registro = struct.unpack("=I", cuerpo)[0]
                        if self.con_gestor:
                            evento(registro, 0, struct.pack("=I", 7) + cadena(GESTOR) + struct.pack("=I", 1))
                    elif objeto == 1 and codigo == 0:
                        evento(struct.unpack("=I", cuerpo)[0], 0, struct.pack("=I", 0))
                    elif objeto == registro:
                        gestor = struct.unpack("=I", cuerpo[-4:])[0]
                        self.peticiones.append(("enlazar", leer_cadena(cuerpo[4:])))
                    elif objeto == gestor and codigo == 1:
                        contexto = struct.unpack("=I", cuerpo)[0]
                        self.peticiones.append(("crear",))
                    elif objeto == contexto:
                        nombre = {1: "motor", 2: "app", 3: "instancia", 4: "confirmar"}[codigo]
                        self.peticiones.append((nombre,) if codigo == 4 else (nombre, leer_cadena(cuerpo)))
        self.desconectado.set()


class Jaula(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d = Path(t.name)
        self.socket = self.d / "jaula.sock"
        self.marca = self.d / "marca"

    def entorno(self, **extra):
        return {"PATH": os.environ["PATH"], "XDG_RUNTIME_DIR": str(self.d), "WAYLAND_DISPLAY": "wayland-pega", **extra}

    def lanzar(self, *orden, **entorno):
        return subprocess.run([sys.executable, "-I", str(GUION), str(self.socket), "--", *orden],
                              env=self.entorno(**entorno), capture_output=True, timeout=20)

    def rechazado(self, resultado):
        self.assertEqual(resultado.returncode, 69, resultado.stderr)
        self.assertFalse(self.marca.exists(), "la orden no se puede ejecutar sin socket restringido")
        self.assertFalse(self.socket.exists(), "no deja el socket tirado")

    def test_sin_compositor_no_ejecuta_la_orden(self):
        self.rechazado(self.lanzar("touch", str(self.marca)))

    def test_sin_security_context_no_ejecuta_la_orden(self):
        Compositor(self.d / "wayland-pega", con_gestor=False)
        self.rechazado(self.lanzar("touch", str(self.marca)))

    def test_no_borra_un_socket_que_no_ha_creado(self):
        """Con un PID repetido el nombre puede ser el de otra jaula en marcha."""
        Compositor(self.d / "wayland-pega")
        with socket.socket(socket.AF_UNIX) as ajeno:
            ajeno.bind(str(self.socket))
            r = self.lanzar("touch", str(self.marca))
            self.assertEqual(r.returncode, 69, r.stderr)
            self.assertFalse(self.marca.exists())
            self.assertTrue(self.socket.is_socket(), "el socket de la otra jaula sigue ahí")

    def test_sin_wayland_display_usa_el_de_siempre(self):
        Compositor(self.d / "wayland-0")
        r = self.lanzar("touch", str(self.marca), WAYLAND_DISPLAY="")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(self.marca.exists())

    def test_el_socket_restringido_dura_lo_que_la_orden(self):
        comp = Compositor(self.d / "wayland-pega")
        listo, sigue = self.d / "listo", self.d / "sigue"
        os.mkfifo(listo)
        os.mkfifo(sigue)
        p = subprocess.Popen([sys.executable, "-I", str(GUION), str(self.socket), "--", "sh", "-c",
                              f"echo > '{listo}'; read x < '{sigue}'; exit 3"], env=self.entorno())
        self.addCleanup(p.kill)
        aviso = os.open(listo, os.O_RDONLY | os.O_NONBLOCK)
        self.addCleanup(os.close, aviso)
        self.assertEqual(select.select([aviso], [], [], 10)[0], [aviso], "la orden no llegó a ejecutarse")

        self.assertTrue(comp.desconectado.wait(5), "no deja abierta una conexión que nadie lee")
        self.assertEqual(comp.peticiones, [
            ("enlazar", GESTOR), ("crear",), ("motor", "io.github.gigishell"), ("app", "jaula"), ("confirmar",)])
        escucha, cierre = comp.fds
        self.assertTrue(self.socket.is_socket())
        with socket.socket(fileno=os.dup(escucha)) as s:
            self.assertEqual(s.getsockname(), str(self.socket), "se entrega el socket que se pidió")
            self.assertTrue(s.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN), "ya escuchando")
        self.assertEqual(select.select([cierre], [], [], 0)[0], [], "sigue vivo mientras corre la orden")

        sigue.write_text("\n")
        self.assertEqual(p.wait(10), 0, "lo que devuelva la orden no se confunde con no haberla ejecutado")
        self.assertEqual(select.select([cierre], [], [], 5)[0], [cierre])
        self.assertEqual(os.read(cierre, 1), b"", "cerrado: el compositor deja de aceptar")
        self.assertFalse(self.socket.exists())
        for fd in comp.fds:
            os.close(fd)


if __name__ == "__main__":
    unittest.main()
