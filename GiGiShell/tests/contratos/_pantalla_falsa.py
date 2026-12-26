"""Compositor Wayland padre que no dibuja nada: lo mínimo para que un Hyprland anidado arranque sin
pantalla ni sesión (Aquamarine no tiene modo «solo headless»: exige un padre o una tarjeta KMS).

Le dice al anidado con qué nodo de render trabajar, confirma sus ventanas y da por presentado cada
fotograma. Los búferes se reciben y se descartan. No es un test.

Uso: python3 _pantalla_falsa.py <ruta del socket> <nodo de render>
"""

import array
import os
import selectors
import socket
import struct
import sys
import time

# nombre global -> (interfaz, versión que se anuncia)
GLOBALES = {1: ("wl_compositor", 6), 2: ("xdg_wm_base", 6), 3: ("wl_seat", 9),
            4: ("zwp_linux_dmabuf_v1", 4), 5: ("wl_shm", 1)}
FORMATOS = [0x34325258, 0x34325241, 0x34324258, 0x34324241, 0x30335258, 0x30335241]  # XR24 AR24 XB24…
MODIFICADORES = [0, 0x00FFFFFFFFFFFFFF]  # lineal y «el que elija el controlador»
ANCHO, ALTO = 1920, 1080


def cadena(texto):
    datos = texto.encode() + b"\0"
    return struct.pack("<I", len(datos)) + datos + b"\0" * (-len(datos) % 4)


def lista(datos):
    return struct.pack("<I", len(datos)) + datos + b"\0" * (-len(datos) % 4)


class Cliente:
    def __init__(self, sock, nodo):
        self.sock, self.nodo = sock, nodo
        self.objetos = {1: "wl_display"}
        self.entrada, self.fds = b"", []
        self.superficies = {}   # superficie -> {"pendiente", "puesto", "marcos"}
        self.papeles = {}       # xdg_surface -> superficie
        self.marcos = []        # (vencimiento, callback)
        self.serie = 0

    def enviar(self, objeto, evento, cuerpo=b"", fds=()):
        mensaje = struct.pack("<II", objeto, (8 + len(cuerpo)) << 16 | evento) + cuerpo
        extra = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", fds))] if fds else []
        self.sock.sendmsg([mensaje], extra)

    def nueva(self, ident, interfaz):
        self.objetos[ident] = interfaz

    def borrar(self, ident):
        self.objetos.pop(ident, None)
        self.enviar(1, 1, struct.pack("<I", ident))

    def responder(self, callback):
        self.serie += 1
        self.enviar(callback, 0, struct.pack("<I", self.serie))
        self.borrar(callback)

    def feedback(self, ident):
        tabla = b"".join(struct.pack("<IIQ", f, 0, m) for f in FORMATOS for m in MODIFICADORES)
        fd = os.memfd_create("formatos")
        os.write(fd, tabla)
        dispositivo = struct.pack("<Q", os.stat(self.nodo).st_rdev)
        self.enviar(ident, 1, struct.pack("<I", len(tabla)), [fd])
        os.close(fd)
        self.enviar(ident, 2, lista(dispositivo))
        self.enviar(ident, 4, lista(dispositivo))
        self.enviar(ident, 6, struct.pack("<I", 0))
        indices = struct.pack(f"<{len(tabla) // 16}H", *range(len(tabla) // 16))
        self.enviar(ident, 5, lista(indices))
        self.enviar(ident, 3)
        self.enviar(ident, 0)

    def configurar(self, superficie):
        for xdg, suya in self.papeles.items():
            if suya != superficie:
                continue
            for tope, interfaz in list(self.objetos.items()):
                if interfaz == f"xdg_toplevel:{xdg}":
                    self.enviar(tope, 0, struct.pack("<ii", ANCHO, ALTO) + lista(b""))
                    self.serie += 1
                    self.enviar(xdg, 0, struct.pack("<I", self.serie))

    def peticion(self, objeto, op, datos):
        interfaz = self.objetos.get(objeto, "")
        u = lambda i: struct.unpack_from("<I", datos, i)[0]
        if interfaz == "wl_display":
            ident = u(0)
            if op == 0:
                self.nueva(ident, "wl_callback")
                self.responder(ident)
            else:
                self.nueva(ident, "wl_registry")
                for nombre, (global_, version) in GLOBALES.items():
                    self.enviar(ident, 0, struct.pack("<I", nombre) + cadena(global_) + struct.pack("<I", version))
        elif interfaz == "wl_registry":
            largo = u(4)
            global_ = datos[8:8 + largo - 1].decode()
            ident = u(8 + largo + (-largo % 4) + 4)
            self.nueva(ident, global_)
            if global_ == "wl_seat":
                self.enviar(ident, 0, struct.pack("<I", 0))  # sin teclado ni ratón: los pone la prueba
                self.enviar(ident, 1, cadena("seat0"))
        elif interfaz == "wl_compositor":
            self.nueva(u(0), "wl_surface" if op == 0 else "wl_region")
            if op == 0:
                self.superficies[u(0)] = {"pendiente": None, "puesto": None, "marcos": [], "configurada": False}
        elif interfaz == "wl_surface":
            superficie = self.superficies.get(objeto)
            if op == 0:
                self.superficies.pop(objeto, None)
                self.borrar(objeto)
            elif op == 1:
                superficie["pendiente"] = u(0)
            elif op == 3:
                self.nueva(u(0), "wl_callback")
                superficie["marcos"].append(u(0))
            elif op == 6:
                if not superficie["configurada"]:
                    superficie["configurada"] = True
                    self.configurar(objeto)
                nuevo, anterior = superficie["pendiente"], superficie["puesto"]
                if nuevo is not None:
                    if anterior and anterior != nuevo and anterior in self.objetos:
                        self.enviar(anterior, 0)  # wl_buffer.release
                    superficie["puesto"], superficie["pendiente"] = nuevo, None
                vence = time.monotonic() + 1 / 60
                self.marcos += [(vence, c) for c in superficie["marcos"]]
                superficie["marcos"] = []
        elif interfaz == "xdg_wm_base":
            if op == 2:
                self.nueva(u(0), "xdg_surface")
                self.papeles[u(0)] = u(4)
            elif op == 1:
                self.nueva(u(0), "xdg_positioner")
        elif interfaz == "xdg_surface":
            if op == 1:
                self.nueva(u(0), f"xdg_toplevel:{objeto}")
            elif op == 0:
                self.papeles.pop(objeto, None)
                self.borrar(objeto)
        elif interfaz.startswith("xdg_toplevel") and op == 0:
            self.borrar(objeto)
        elif interfaz == "wl_seat":
            if op < 3:
                self.nueva(u(0), "entrada")
        elif interfaz == "zwp_linux_dmabuf_v1":
            if op == 1:
                self.nueva(u(0), "params")
            elif op in (2, 3):
                self.nueva(u(0), "feedback")
                self.feedback(u(0))
        elif interfaz == "params":
            if op == 0:
                self.borrar(objeto)
            elif op == 1:
                os.close(self.fds.pop(0))
            elif op == 3:
                self.nueva(u(0), "wl_buffer")
        elif interfaz == "wl_shm" and op == 0:
            self.nueva(u(0), "wl_shm_pool")
            os.close(self.fds.pop(0))
        elif interfaz == "wl_shm_pool":
            if op == 0:
                self.nueva(u(0), "wl_buffer")
        elif interfaz in ("wl_buffer", "wl_region") and op == 0:
            self.borrar(objeto)

    def leer(self):
        datos, extra, _, _ = self.sock.recvmsg(65536, socket.CMSG_SPACE(64 * 4))
        for nivel, tipo, bruto in extra:
            if nivel == socket.SOL_SOCKET and tipo == socket.SCM_RIGHTS:
                recibidos = array.array("i")
                recibidos.frombytes(bruto[:len(bruto) - len(bruto) % 4])
                self.fds.extend(recibidos)
        if not datos:
            return False
        self.entrada += datos
        while len(self.entrada) >= 8:
            objeto, palabra = struct.unpack_from("<II", self.entrada)
            tam = palabra >> 16
            if len(self.entrada) < tam:
                break
            self.peticion(objeto, palabra & 0xFFFF, self.entrada[8:tam])
            self.entrada = self.entrada[tam:]
        return True


def main(ruta, nodo):
    escucha = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    escucha.bind(ruta)
    escucha.listen()
    sel = selectors.DefaultSelector()
    sel.register(escucha, selectors.EVENT_READ, None)
    clientes = []
    while True:
        pendientes = [v for c in clientes for v, _ in c.marcos]
        espera = max(0, min(pendientes) - time.monotonic()) if pendientes else None
        for clave, _ in sel.select(espera):
            if clave.data is None:
                sock, _ = escucha.accept()
                cliente = Cliente(sock, nodo)
                clientes.append(cliente)
                sel.register(sock, selectors.EVENT_READ, cliente)
                continue
            try:
                vivo = clave.data.leer()
            except OSError:
                vivo = False
            if not vivo:
                sel.unregister(clave.fileobj)
                clientes.remove(clave.data)
                clave.fileobj.close()
        ahora = time.monotonic()
        for c in clientes:
            listos = [m for v, m in c.marcos if v <= ahora]
            c.marcos = [(v, m) for v, m in c.marcos if v > ahora]
            for callback in listos:
                c.responder(callback)


if __name__ == "__main__":
    main(*sys.argv[1:3])
