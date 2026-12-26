#!/usr/bin/env python3
"""jaula-wayland.py <socket> -- <orden…>: ejecuta la orden con un socket Wayland RESTRINGIDO.

Lo usa run-untrusted.sh. Con el socket normal, un programa aislado tiene teclado y puntero virtuales
y captura de pantalla: puede pulsar atajos de Hyprland y salir de la jaula. Con security-context-v1
el compositor no ofrece esos protocolos a quien entra por `socket` (la orden es la que apunta ahí su
WAYLAND_DISPLAY). El contexto dura mientras siga abierto el extremo de escritura de una tubería.

Sale con 69 si no hay socket restringido, y entonces la orden NO se ejecuta; si se ejecutó, con 0.
Sin dependencias: el protocolo se habla a mano."""

import array
import os
import socket
import struct
import subprocess
import sys

GESTOR = "wp_security_context_manager_v1"
# Objetos que crea este cliente; el 1 es wl_display, que ya existe.
REGISTRO, FIN_GLOBALES, ID_GESTOR, CONTEXTO, FIN_ALTA = 2, 3, 4, 5, 6


def cadena(texto):
    b = texto.encode() + b"\0"
    return struct.pack("=I", len(b)) + b + b"\0" * (-len(b) % 4)


def pedir(s, objeto, codigo, args=b"", fds=()):
    anexos = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", fds))] if fds else []
    s.sendmsg([struct.pack("=II", objeto, (8 + len(args)) << 16 | codigo) + args], anexos)


def eventos(s, fin):
    """(objeto, código, cuerpo) hasta el `done` del callback `fin`."""
    datos = b""
    while True:
        trozo = s.recv(65536)
        if not trozo:
            raise OSError("el compositor cerró la conexión")
        datos += trozo
        while len(datos) >= 8:
            objeto, cabecera = struct.unpack_from("=II", datos)
            tam, codigo = cabecera >> 16, cabecera & 0xFFFF
            if len(datos) < tam:
                break
            cuerpo, datos = datos[8:tam], datos[tam:]
            if objeto == 1 and codigo == 0:
                raise OSError("el compositor rechazó la petición")
            if objeto == fin:
                return
            yield objeto, codigo, cuerpo


def crear_contexto(escucha, cierre):
    pantalla = os.environ.get("WAYLAND_DISPLAY") or "wayland-0"   # como libwayland
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(5)
        s.connect(os.path.join(os.environ.get("XDG_RUNTIME_DIR", ""), pantalla))
        pedir(s, 1, 1, struct.pack("=I", REGISTRO))
        pedir(s, 1, 0, struct.pack("=I", FIN_GLOBALES))
        nombre = None
        for objeto, codigo, cuerpo in eventos(s, FIN_GLOBALES):
            if objeto == REGISTRO and codigo == 0:
                global_, largo = struct.unpack_from("=II", cuerpo)
                if cuerpo[8:8 + largo - 1].decode() == GESTOR:
                    nombre = global_
        if nombre is None:
            raise OSError(f"el compositor no ofrece {GESTOR}")
        pedir(s, REGISTRO, 0, struct.pack("=I", nombre) + cadena(GESTOR) + struct.pack("=II", 1, ID_GESTOR))
        pedir(s, ID_GESTOR, 1, struct.pack("=I", CONTEXTO), fds=(escucha, cierre))
        pedir(s, CONTEXTO, 1, cadena("io.github.gigishell"))   # motor de aislamiento
        pedir(s, CONTEXTO, 2, cadena("jaula"))                 # app
        pedir(s, CONTEXTO, 4)                                  # confirmar
        pedir(s, 1, 0, struct.pack("=I", FIN_ALTA))
        list(eventos(s, FIN_ALTA))   # si algo no le valió, el error llega antes que este `done`


def main(argv):
    ruta, separador, *orden = argv
    if separador != "--" or not orden:
        raise SystemExit("uso: jaula-wayland.py <socket> -- <orden…>")
    vivo, mio = None, False
    try:
        with socket.socket(socket.AF_UNIX) as escucha:
            try:
                escucha.bind(ruta)
                mio = True
                escucha.listen(16)
                leer, vivo = os.pipe()   # no heredable: la orden no alarga el contexto
                try:
                    crear_contexto(escucha.fileno(), leer)
                finally:
                    os.close(leer)       # el compositor tiene su copia
            except OSError as e:
                print(f"jaula-wayland: sin socket restringido: {e}", file=sys.stderr)
                return 69
        subprocess.run(orden, check=False)
        return 0
    finally:
        if vivo is not None:
            os.close(vivo)
        if mio and os.path.exists(ruta):
            os.unlink(ruta)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
