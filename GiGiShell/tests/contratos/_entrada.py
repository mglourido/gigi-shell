"""Teclado y ratón virtuales para un compositor Wayland: pulsan las teclas FÍSICAS (códigos evdev)
con un mapa xkb real, como lo haría el teclado del equipo. No es un test.

`wtype` no sirve aquí: inventa su propio mapa y Hyprland resuelve los atajos por código de tecla."""

import array
import ctypes
import os
import socket
import struct
import subprocess
import time

# Máscaras xkb, las mismas que `modmask` de `hyprctl binds`.
MODS = {"SHIFT": (1, 42), "CTRL": (4, 29), "ALT": (8, 56), "SUPER": (64, 125)}
BOTONES = {"mouse:272": 0x110, "mouse:273": 0x111, "mouse:274": 0x112}


def _codigos(texto):
    """nombre de keysym en minúsculas -> código evdev, según el mapa que se va a usar."""
    xkb = ctypes.CDLL("libxkbcommon.so.0")
    xkb.xkb_context_new.restype = ctypes.c_void_p
    xkb.xkb_keymap_new_from_string.restype = ctypes.c_void_p
    xkb.xkb_keymap_new_from_string.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_int]
    xkb.xkb_keymap_key_get_syms_by_level.argtypes = [
        ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint32,
        ctypes.POINTER(ctypes.POINTER(ctypes.c_uint32))]
    xkb.xkb_keysym_get_name.argtypes = [ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
    mapa = xkb.xkb_keymap_new_from_string(xkb.xkb_context_new(0), texto.encode(), 1, 0)
    codigos = {}
    nombre = ctypes.create_string_buffer(64)
    for nivel in (0, 1):  # primero lo que da la tecla sola; después, con Shift
        for codigo in range(9, 256):
            simbolos = ctypes.POINTER(ctypes.c_uint32)()
            if xkb.xkb_keymap_key_get_syms_by_level(mapa, codigo, 0, nivel, ctypes.byref(simbolos)) < 1:
                continue
            xkb.xkb_keysym_get_name(simbolos[0], nombre, len(nombre))
            codigos.setdefault(nombre.value.decode().lower(), codigo - 8)
    return codigos


class Entrada:
    def __init__(self, ruta_socket, distribucion="es"):
        self.texto = subprocess.run(["xkbcli", "compile-keymap", "--layout", distribucion],
                                    capture_output=True, text=True, check=True).stdout
        self.codigos = _codigos(self.texto)
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.connect(ruta_socket)
        self.ultimo = 1
        self.globales = {}
        registro = self._nuevo()
        self._enviar(1, 1, struct.pack("<I", registro))
        self._ida_y_vuelta(registro)
        asiento = self._enlazar(registro, "wl_seat", 5)
        # Los ids se estrenan en orden, sin huecos: el gestor antes que su dispositivo.
        dispositivos = []
        for gestor in ("zwp_virtual_keyboard_manager_v1", "zwlr_virtual_pointer_manager_v1"):
            enlazado = self._enlazar(registro, gestor, 1)
            dispositivo = self._nuevo()
            self._enviar(enlazado, 0, struct.pack("<II", asiento, dispositivo))
            dispositivos.append(dispositivo)
        self.teclado, self.raton = dispositivos
        fd = os.memfd_create("mapa")
        datos = self.texto.encode() + b"\0"
        os.write(fd, datos)
        self._ida_y_vuelta(registro)
        self._enviar(self.teclado, 0, struct.pack("<II", 1, len(datos)), [fd])
        os.close(fd)
        self._ida_y_vuelta(registro)
        time.sleep(0.3)  # el compositor da de alta el dispositivo

    def _nuevo(self):
        self.ultimo += 1
        return self.ultimo

    def _enviar(self, objeto, op, cuerpo=b"", fds=()):
        extra = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", fds))] if fds else []
        self.sock.sendmsg([struct.pack("<II", objeto, (8 + len(cuerpo)) << 16 | op) + cuerpo], extra)

    def _ida_y_vuelta(self, registro):
        marca = self._nuevo()
        self._enviar(1, 0, struct.pack("<I", marca))
        resto = b""
        while True:
            resto += self.sock.recv(65536)
            while len(resto) >= 8:
                objeto, palabra = struct.unpack_from("<II", resto)
                tam = palabra >> 16
                if len(resto) < tam:
                    break
                cuerpo, resto = resto[8:tam], resto[tam:]
                if objeto == registro and palabra & 0xFFFF == 0:
                    nombre, largo = struct.unpack_from("<II", cuerpo)
                    interfaz = cuerpo[8:8 + largo - 1].decode()
                    version = struct.unpack_from("<I", cuerpo, 8 + largo + (-largo % 4))[0]
                    self.globales[interfaz] = (nombre, version)
                elif objeto == 1 and palabra & 0xFFFF == 0:
                    raise OSError(f"el compositor rechaza la petición: {cuerpo[12:].decode(errors='replace')}")
                elif objeto == marca:
                    return

    def _enlazar(self, registro, interfaz, version):
        nombre, hay = self.globales[interfaz]
        ident = self._nuevo()
        texto = interfaz.encode() + b"\0"
        self._enviar(registro, 0, struct.pack("<II", nombre, len(texto)) + texto + b"\0" * (-len(texto) % 4)
                     + struct.pack("<II", min(version, hay), ident))
        return ident

    @staticmethod
    def _ahora():
        return int(time.monotonic() * 1000) & 0xFFFFFFFF

    def _tecla(self, codigo, abajo):
        self._enviar(self.teclado, 1, struct.pack("<III", self._ahora(), codigo, int(abajo)))
        time.sleep(0.01)

    def _mods(self, mascara):
        self._enviar(self.teclado, 2, struct.pack("<IIII", mascara, 0, 0, 0))

    def _boton(self, boton, abajo):
        self._enviar(self.raton, 2, struct.pack("<III", self._ahora(), boton, int(abajo)))
        self._enviar(self.raton, 4)
        time.sleep(0.05)

    def mover(self, x, y, ancho=1920, alto=1080):
        self._enviar(self.raton, 1, struct.pack("<IIIII", self._ahora(), x, y, ancho, alto))
        self._enviar(self.raton, 4)
        time.sleep(0.05)

    def codigo(self, tecla):
        return self.codigos[tecla.lower()]

    def otro_toque(self, tecla):
        """Suelta y vuelve a apretar una tecla que está sujeta."""
        self._tecla(self.codigo(tecla), False)
        time.sleep(0.08)
        self._tecla(self.codigo(tecla), True)

    def pulsar(self, mods, tecla, mientras=None):
        """Aprieta los modificadores y la tecla (o botón, o rueda) y suelta todo."""
        mascara = 0
        for m in mods:
            bit, codigo = MODS[m]
            mascara |= bit
            self._tecla(codigo, True)
            self._mods(mascara)
        if tecla in BOTONES:
            self._boton(BOTONES[tecla], True)
            if mientras:
                mientras()
            self._boton(BOTONES[tecla], False)
        elif tecla in ("mouse_up", "mouse_down"):
            time.sleep(0.35)  # `binds:scroll_event_delay`: dos giros más seguidos cuentan como uno
            paso = -1 if tecla == "mouse_up" else 1
            self._enviar(self.raton, 5, struct.pack("<I", 0))  # fuente: rueda
            self._enviar(self.raton, 7, struct.pack("<IIii", self._ahora(), 0, paso * 15 * 256, paso))
            self._enviar(self.raton, 4)
        else:
            codigo = self.codigo(tecla)
            self._tecla(codigo, True)
            if mientras:
                mientras()
            self._tecla(codigo, False)
        for m in reversed(mods):
            bit, codigo = MODS[m]
            mascara &= ~bit
            self._tecla(codigo, False)
            self._mods(mascara)
        time.sleep(0.05)
