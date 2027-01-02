"""Los shaders de «contagio» y «perfil», compilados y pintados con el Mesa instalado.

Fuera de pantalla y por software (EGL «surfaceless»): no toca el compositor, la GPU ni el fondo.
Guarda el invariante del relevo con awww: en t = 0 la capa es exactamente el fondo viejo y en t = 1
exactamente el nuevo. Las texturas y los uniforms van como en `src/gl.rs`."""

import ctypes as C
import os
import re
import unittest
from ctypes.util import find_library
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
SRC = RAIZ / "transicion-fondo/src"
ANCHO, ALTO = 64, 36
MAPA_W, MAPA_H = 32, 18

os.environ["LIBGL_ALWAYS_SOFTWARE"] = "1"
if Path("/usr/share/glvnd/egl_vendor.d/50_mesa.json").exists():
    os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"] = "/usr/share/glvnd/egl_vendor.d/50_mesa.json"

# Constantes de EGL y GLES 3.
SURFACELESS, ES_API, NINGUNO = 0x31DD, 0x30A0, 0x3038
TEX2D, RGB, RGBA, RED, UBYTE, FLOAT = 0x0DE1, 0x1907, 0x1908, 0x1903, 0x1401, 0x1406
RGB8, RGBA8, R32F, R16F, LINEAR, NEAREST, BORDE = 0x8051, 0x8058, 0x822E, 0x822D, 0x2601, 0x2600, 0x812F


class Contexto:
    def __init__(self):
        try:
            egl = C.CDLL(find_library("EGL") or "libEGL.so.1")
            self.gl = C.CDLL(find_library("GLESv2") or "libGLESv2.so.2")
        except OSError as error:
            raise unittest.SkipTest(f"faltan EGL/GLES: {error}") from None
        P = C.c_void_p
        egl.eglGetPlatformDisplay.restype = egl.eglCreateContext.restype = P
        egl.eglGetPlatformDisplay.argtypes = [C.c_uint, P, P]
        egl.eglInitialize.argtypes = [P, P, P]
        egl.eglChooseConfig.argtypes = [P, P, P, C.c_int, P]
        egl.eglCreateContext.argtypes = [P, P, P, P]
        egl.eglMakeCurrent.argtypes = [P, P, P, P]
        dpy = egl.eglGetPlatformDisplay(SURFACELESS, None, None)
        if not dpy or not egl.eglInitialize(dpy, None, None):
            raise unittest.SkipTest("Mesa no ofrece EGL sin superficie")
        egl.eglBindAPI(ES_API)
        atributos = (C.c_int * 5)(0x3040, 0x40, 0x3033, 0, NINGUNO)
        config, n = P(), C.c_int()
        assert egl.eglChooseConfig(dpy, atributos, C.byref(config), 1, C.byref(n)) and n.value, "sin config GLES 3"
        ctx = egl.eglCreateContext(dpy, config, None, (C.c_int * 3)(0x3098, 3, NINGUNO))
        assert ctx and egl.eglMakeCurrent(dpy, None, None, ctx), "sin contexto GLES 3"
        self.gl.glGetString.restype = C.c_char_p
        for f in ("glUniform1f", "glUniform2f", "glUniform3f", "glUniform4f"):
            getattr(self.gl, f).argtypes = [C.c_int] + [C.c_float] * int(f[-2])

    def programa(self, vert, frag):
        gl = self.gl
        p = gl.glCreateProgram()
        for tipo, fuente in ((0x8B31, vert), (0x8B30, frag)):
            s = gl.glCreateShader(tipo)
            texto = C.c_char_p(fuente.encode())
            gl.glShaderSource(s, 1, C.byref(texto), None)
            gl.glCompileShader(s)
            ok = C.c_int()
            gl.glGetShaderiv(s, 0x8B81, C.byref(ok))
            registro = C.create_string_buffer(4096)
            gl.glGetShaderInfoLog(s, 4096, None, registro)
            assert ok.value, registro.value.decode(errors="replace")
            gl.glAttachShader(p, s)
        gl.glLinkProgram(p)
        ok = C.c_int()
        gl.glGetProgramiv(p, 0x8B82, C.byref(ok))
        assert ok.value, "el programa no enlaza"
        return p

    def textura(self, interna, w, h, formato, tipo, datos, filtro):
        gl, t = self.gl, C.c_uint()
        gl.glGenTextures(1, C.byref(t))
        gl.glBindTexture(TEX2D, t)
        for nombre, valor in ((0x2801, filtro), (0x2800, filtro), (0x2802, BORDE), (0x2803, BORDE)):
            gl.glTexParameteri(TEX2D, nombre, valor)
        gl.glPixelStorei(0x0CF5, 1)
        gl.glTexImage2D(TEX2D, 0, interna, w, h, 0, formato, tipo, datos)
        return t


def bytes_rgb(w, h, f):
    return (C.c_ubyte * (w * h * 3))(*[v for y in range(h) for x in range(w) for v in f(x, y)])


def viejo(x, y):
    return 200, x * 3, y * 5


def nuevo(x, y):
    # A cuadros: cualquier acercamiento o desplazamiento que quede al final se nota.
    return 10, 240 if (x // 2 + y // 2) % 2 else 20, 255 - y * 5


class Shaders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.c = Contexto()
        gl = cls.c.gl
        cls.p = cls.c.programa((SRC / "pantalla.vert").read_text(), (SRC / "transicion.frag").read_text())
        gl.glUseProgram(cls.p)
        fuente = (SRC / "gl.rs").read_text()
        cls.muestreadores = re.findall(r'"(\w+)"', re.search(r"\[([^\]]*)\]\.iter\(\)\.enumerate", fuente).group(1))
        cls.uniforms = re.findall(r'get_uniform_location\(p, "(\w+)"\)', fuente)
        cls.u = {n: gl.glGetUniformLocation(cls.p, n.encode()) for n in cls.muestreadores + cls.uniforms}
        for i, nombre in enumerate(cls.muestreadores):
            gl.glUniform1i(cls.u[nombre], i)
        vao = C.c_uint()
        gl.glGenVertexArrays(1, C.byref(vao))
        gl.glBindVertexArray(vao)
        destino = cls.c.textura(RGBA8, ANCHO, ALTO, RGBA, UBYTE, None, NEAREST)
        fbo = C.c_uint()
        gl.glGenFramebuffers(1, C.byref(fbo))
        gl.glBindFramebuffer(0x8D40, fbo)
        gl.glFramebufferTexture2D(0x8D40, 0x8CE0, TEX2D, destino, 0)
        assert gl.glCheckFramebufferStatus(0x8D40) == 0x8CD5
        gl.glViewport(0, 0, ANCHO, ALTO)
        cls.viejo = cls.c.textura(RGB8, ANCHO, ALTO, RGB, UBYTE, bytes_rgb(ANCHO, ALTO, viejo), LINEAR)
        cls.nuevo = cls.c.textura(RGB8, ANCHO, ALTO, RGB, UBYTE, bytes_rgb(ANCHO, ALTO, nuevo), LINEAR)

        # Contagio: como `mapa.rs`, el orden de llegada de cada celda (0..1, ordenado por área).
        n = MAPA_W * MAPA_H
        llegada = (C.c_float * n)(*[((i * 101) % n) / (n - 1) for i in range(n)])
        cls.contagio = [cls.c.textura(R32F, MAPA_W, MAPA_H, RED, FLOAT, llegada, NEAREST),
                        cls.c.textura(R16F, MAPA_W, MAPA_H, RED, FLOAT, llegada, LINEAR)]

        # Perfil: como `perfil.py`, un personaje redondo en el centro.
        def radio(x, y):
            return ((x + .5 - MAPA_W / 2) ** 2 + (y + .5 - MAPA_H / 2) ** 2) ** .5

        def campo(x, y):
            sd = radio(x, y) - 6
            return (max(0, min(255, int(sd / 48 * 255))), max(0, min(255, int(-sd / 6 * 255))),
                    max(0, min(255, int((sd + 16) / 32 * 255))))

        def linea(x, y):
            q = int(min(radio(x, y) / 20, 1) * 65535)
            return 128 if abs(radio(x, y) - 6) < 2 else 0, q >> 8, q & 255

        cls.perfil = [cls.c.textura(RGB8, MAPA_W, MAPA_H, RGB, UBYTE, bytes_rgb(MAPA_W, MAPA_H, campo), LINEAR),
                      cls.c.textura(RGB8, MAPA_W, MAPA_H, RGB, UBYTE, bytes_rgb(MAPA_W, MAPA_H, linea), LINEAR)]

    def pintar(self, modo, t, fade=1.0):
        """Los píxeles RGBA como filas de arriba abajo."""
        gl, u = self.c.gl, self.u
        for i, tex in enumerate([self.viejo, self.nuevo, *(self.perfil if modo else self.contagio)]):
            gl.glActiveTexture(0x84C0 + i)
            gl.glBindTexture(TEX2D, tex)
        gl.glUniform1i(u["modo"], modo)
        gl.glUniform2f(u["tamMapa"], MAPA_W, MAPA_H)
        gl.glUniform2f(u["pantalla"], ANCHO, ALTO)
        gl.glUniform4f(u["recorte"], 0, 0, 1, 1)
        gl.glUniform3f(u["tinta"], 0.9, 0.9, 1.0)
        gl.glUniform3f(u["brasa"], 1.0, 0.5, 0.2)
        gl.glUniform1f(u["t"], t)
        gl.glUniform1f(u["fade"], fade)
        gl.glUniform1f(u["glow"], 0.9)
        gl.glUniform1f(u["semilla"], 12.3)
        gl.glDrawArrays(0x0004, 0, 3)
        buf = (C.c_ubyte * (ANCHO * ALTO * 4))()
        gl.glReadPixels(0, 0, ANCHO, ALTO, RGBA, UBYTE, buf)
        self.assertEqual(gl.glGetError(), 0)
        return [[tuple(buf[(ALTO - 1 - y) * ANCHO * 4 + x * 4:][:4]) for x in range(ANCHO)] for y in range(ALTO)]

    def assertEs(self, img, modelo, mensaje):
        peor = max(abs(a - b) for y, fila in enumerate(img) for x, px in enumerate(fila)
                   for a, b in zip(px, (*modelo(x, y), 255)))
        self.assertLessEqual(peor, 2, mensaje)

    def cuantos(self, img):
        """Fracción de píxeles que ya son del fondo nuevo (canal rojo: 200 viejo, 10 nuevo)."""
        return sum(px[0] < 100 for fila in img for px in fila) / (ANCHO * ALTO)

    def test_el_shader_tiene_todo_lo_que_gl_rs_le_pasa(self):
        self.assertEqual(self.muestreadores, ["viejo", "nuevo", "mapa", "liso"])
        faltan = [n for n, loc in self.u.items() if loc < 0]
        self.assertEqual(faltan, [], "GL ignora en silencio un uniform que ya no existe")

    def test_en_los_extremos_es_el_fondo_viejo_y_el_nuevo_sin_restos(self):
        for modo, nombre in ((0, "contagio"), (1, "perfil")):
            self.assertEs(self.pintar(modo, 0.0), viejo, f"{nombre}, t=0: el relevo de awww se vería")
            self.assertEs(self.pintar(modo, 1.0), nuevo, f"{nombre}, t=1: la capa saltaría al apartarse")

    def test_el_contagio_avanza(self):
        fracciones = [self.cuantos(self.pintar(0, t)) for t in (0.2, 0.4, 0.6, 0.8)]
        self.assertEqual(fracciones, sorted(fracciones))
        self.assertLess(fracciones[0], 0.35)
        self.assertTrue(0.2 < fracciones[1] < 0.8, fracciones)
        self.assertGreater(fracciones[-1], 0.85)

    def test_el_perfil_rellena_el_personaje_antes_que_el_mundo(self):
        medio = self.pintar(1, 0.55)
        self.assertLess(medio[ALTO // 2][ANCHO // 2][0], 100, "el centro del personaje ya es nuevo")
        self.assertGreater(medio[1][1][0], 100, "la esquina aún es el fondo viejo")

    def test_el_fundido_es_alfa_premultiplicado(self):
        self.assertEqual({px for fila in self.pintar(0, 0.0, fade=0.0) for px in fila}, {(0, 0, 0, 0)})
        r, g, b, a = self.pintar(0, 0.0, fade=0.5)[0][0]
        self.assertTrue(abs(a - 128) <= 1 and abs(r - 100) <= 2, (r, g, b, a))


if __name__ == "__main__":
    unittest.main()
