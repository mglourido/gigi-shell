"""El demonio de gestos sin cámara ni compositor: config, estado publicado, qué se le pide a
Hyprland con cada gesto y que la cámara se suelte al salir.

mediapipe y OpenCV son falsos en `sys.modules`, así que no hace falta el venv."""

import contextlib
import io
import json
import os
import signal
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

RAIZ = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(RAIZ / "hypr/scripts/gestos"))

# Las rutas del módulo se fijan al importarlo: nunca las de la sesión real.
_BASE = tempfile.TemporaryDirectory()
with mock.patch.dict(os.environ, {f"XDG_{n}": f"{_BASE.name}/{n}"
                                  for n in ("CONFIG_HOME", "DATA_HOME", "RUNTIME_DIR")}):
    import gestos  # noqa: E402
from deteccion import Config, Evento  # noqa: E402
from manos_sinteticas import mano  # noqa: E402


def tearDownModule():
    _BASE.cleanup()


class Base(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.d = Path(temporal.name)
        self.avisos = []
        self.parchear(gestos, "RUTA_CONFIG", str(self.d / "gestos.json"))
        self.parchear(gestos, "RUTA_ESTADO", str(self.d / "estado/gestos-estado.json"))
        self.parchear(gestos, "RUTA_MODELO", str(self.d / "modelo.task"))
        self.parchear(gestos, "RUTA_CERROJO", str(self.d / "cerrojo"))
        self.parchear(gestos, "notificar", lambda *a: self.avisos.append(a))
        parche = mock.patch.dict(os.environ, {"HYPRLAND_INSTANCE_SIGNATURE": "falsa",
                                              "XDG_RUNTIME_DIR": temporal.name})
        parche.start()
        self.addCleanup(parche.stop)

    def parchear(self, objeto, nombre, valor):
        p = mock.patch.object(objeto, nombre, valor)
        p.start()
        self.addCleanup(p.stop)

    def estado(self):
        return json.loads(Path(gestos.RUTA_ESTADO).read_text())


class Configuracion(Base):
    def leer(self, texto=None):
        if texto is not None:
            Path(gestos.RUTA_CONFIG).write_text(texto)
        return gestos.leer_config()

    def test_sin_fichero_o_roto_arranca_de_fabrica(self):
        for texto in (None, "", "{a medias", "[1,2]", '"hola"', "null"):
            cfg, otros = self.leer(texto)
            self.assertEqual(cfg, Config(), texto)
            self.assertEqual(otros, {"fps": gestos.FPS_POR_DEFECTO, "nodo": None}, texto)

    def test_valores_fuera_de_rango_o_de_otro_tipo(self):
        cfg, otros = self.leer(json.dumps({
            "sensibilidad": 9, "paso": -1, "cooldown": "rápido", "ganancia": True,
            "swipe": "no", "puno": False, "fps": 1000, "nodo": 3}))
        self.assertEqual((cfg.umbral_swipe, cfg.paso_arrastre), (0.45, 0.05))
        self.assertEqual((cfg.cooldown_swipe, cfg.ganancia_arrastre), (0.55, 1.8))
        self.assertEqual((cfg.swipe_activo, cfg.puno_activo), (True, False))
        self.assertEqual(otros, {"fps": 30, "nodo": None})

    def test_el_ritmo_no_baja_de_15(self):
        for guardado in (-1, 5, 14):
            _, otros = self.leer(json.dumps({"fps": guardado}))
            self.assertEqual(otros["fps"], 15, guardado)
        self.assertEqual(self.leer(json.dumps({"fps": 20}))[1]["fps"], 20)

    def test_nan_no_llega_al_motor(self):
        cfg, _ = self.leer('{"sensibilidad": NaN}')
        self.assertTrue(0.08 <= cfg.umbral_swipe <= 0.45)


class Estados(Base):
    def test_solo_escribe_lo_que_cambia_y_sin_prisa(self):
        reloj = [100.0]
        self.parchear(gestos.time, "monotonic", lambda: reloj[0])
        p = gestos.Publicador()
        p.publicar({"mano": False})
        self.assertEqual(self.estado(), {"mano": False})
        Path(gestos.RUTA_ESTADO).unlink()
        reloj[0] += 1
        p.publicar({"mano": False})
        self.assertFalse(Path(gestos.RUTA_ESTADO).exists(), "sin cambios no se reescribe")
        p.publicar({"mano": True})
        reloj[0] += 0.05
        p.publicar({"mano": False})
        self.assertEqual(self.estado(), {"mano": True}, "demasiado seguido")
        reloj[0] += 0.2
        p.publicar({"mano": False})
        self.assertEqual(self.estado(), {"mano": False}, "el cambio retenido acaba saliendo")
        self.assertEqual(os.listdir(Path(gestos.RUTA_ESTADO).parent), ["gestos-estado.json"])

    def test_un_solo_demonio(self):
        primero = gestos.tomar_cerrojo()
        self.assertIsNone(gestos.tomar_cerrojo())
        self.assertEqual(Path(gestos.RUTA_CERROJO).read_text(), str(os.getpid()))
        os.close(primero)
        os.close(gestos.tomar_cerrojo())


class HyprFalso:
    def __init__(self, ventana=None, monitor=(0.0, 0.0, 1000.0, 600.0)):
        self.ventana, self.monitor, self.ordenes = ventana, monitor, []

    def ventana_activa(self):
        return self.ventana

    def geometria_monitor(self, _indice):
        return self.monitor

    def __getattr__(self, nombre):
        return lambda *a: self.ordenes.append((nombre, *a))


def ventana(**mas):
    return {"address": "0x1", "at": [100, 100], "size": [400, 200], "floating": False,
            "fullscreen": 0, "monitor": 0, **mas}


class Ordenes(Base):
    def demonio(self, v):
        d = gestos.Demonio(None)
        d.hypr = HyprFalso(v)
        self.parchear(gestos.time, "sleep", lambda _s: None)
        return d

    def arrastrar(self, v, *eventos):
        d = self.demonio(v)
        d._aplicar([Evento("arrastre-inicio"), *eventos])
        return d.hypr.ordenes

    def test_swipe_cambia_de_escritorio(self):
        d = self.demonio(None)
        d._aplicar([Evento("swipe", "derecha"), Evento("swipe", "izquierda")])
        self.assertEqual(d.hypr.ordenes, [("cambiar_workspace", 1), ("cambiar_workspace", -1)])

    def test_una_ventana_en_mosaico_se_recoloca_y_nunca_recibe_coordenadas(self):
        ordenes = self.arrastrar(ventana(), Evento("arrastre", dx=0.3), Evento("arrastre-paso", "derecha"),
                                 Evento("arrastre-fin"), Evento("arrastre-paso", "derecha"))
        self.assertEqual(ordenes, [("recolocar", "derecha", "0x1")])

    def test_una_flotante_sigue_a_la_mano_y_no_se_sale_de_la_pantalla(self):
        ordenes = self.arrastrar(ventana(floating=True),
                                 Evento("arrastre", dx=0.1, dy=0.1), Evento("arrastre", dx=0.1, dy=0.1),
                                 Evento("arrastre-paso", "derecha"),
                                 Evento("arrastre", dx=9, dy=9), Evento("arrastre", dx=-9, dy=-9))
        self.assertEqual(ordenes, [("mover", "0x1", 200, 160),
                                   ("mover", "0x1", 900, 520),      # asoma un cuarto (100 px; 80 mínimo)
                                   ("mover", "0x1", -300, 0)])

    def test_sin_ventana_o_a_pantalla_completa_no_se_toca_nada(self):
        for v in (None, ventana(floating=True, fullscreen=2)):
            d = self.demonio(v)
            d._aplicar([Evento("flotar"), Evento("arrastre-inicio"), Evento("arrastre", dx=0.3),
                        Evento("arrastre-paso", "derecha")])
            self.assertEqual(d.hypr.ordenes, [])

    def test_maximizada_no_es_pantalla_completa(self):
        ordenes = self.arrastrar(ventana(fullscreen=1), Evento("arrastre-paso", "arriba"))
        self.assertEqual(ordenes, [("recolocar", "arriba", "0x1")])

    def test_flotar_actua_sobre_la_ventana_activa(self):
        d = self.demonio(ventana())
        d._aplicar([Evento("flotar")])
        self.assertEqual(d.hypr.ordenes, [("alternar_flotante", "0x1")])

    def test_entrar_en_espera_suelta_la_ventana(self):
        ordenes = self.arrastrar(ventana(), Evento("espera", "entrar"), Evento("arrastre-paso", "derecha"))
        self.assertEqual(ordenes, [])


class Sistema(Base):
    def test_solo_nodos_que_capturan_en_orden_numerico(self):
        caps = {"/dev/video0": ":capture:", "/dev/video1": ":", "/dev/video10": ":capture:"}

        def udevadm(orden, **_):
            nodo = orden[-1].split("=", 1)[1]
            if nodo == "/dev/video2":
                raise OSError("sin udevadm")
            return types.SimpleNamespace(stdout=f"ID_V4L_CAPABILITIES={caps[nodo]}\n")

        self.parchear(gestos.os, "listdir", lambda _d: ["video10", "null", "video1", "video2", "video0"])
        self.parchear(gestos.subprocess, "run", udevadm)
        self.assertEqual(gestos.nodos_captura(), ["/dev/video0", "/dev/video2", "/dev/video10"])

    def test_el_bloqueo_de_la_camara_se_pregunta_al_helper(self):
        helper = self.d / "helper"
        self.parchear(gestos, "HELPER_CAMARA", str(helper))
        self.assertFalse(gestos.camara_bloqueada(), "sin helper no hay bloqueo")
        for salida, esperado in (("blocked 2", True), ("unblocked 2", False), ("", False)):
            helper.write_text(f"#!/bin/sh\necho '{salida}'\n")
            helper.chmod(0o755)
            self.assertIs(gestos.camara_bloqueada(), esperado, salida)

    def test_candidatas_de_mediapipe(self):
        punto = types.SimpleNamespace(x=0.1, y=0.2, z=0.0)
        marca = types.SimpleNamespace(score=0.9)
        r = types.SimpleNamespace(hand_landmarks=[[punto] * 21, [punto] * 21], handedness=[[marca]])
        self.assertEqual([p for _, p in gestos.candidatas(r)], [0.9, 0.0])
        self.assertEqual(gestos.candidatas(types.SimpleNamespace(hand_landmarks=None, handedness=None)), [])


class CapturaFalsa:
    def __init__(self, cv2, abre):
        self.cv2, self.abre, self.soltada = cv2, abre, False

    def isOpened(self):
        return self.abre

    def set(self, *_):
        return True

    def get(self, propiedad):
        return 640

    def read(self):
        time.sleep(0.001)
        return self.cv2.lee, object()

    def release(self):
        self.soltada = True


class Cv2Falso(types.ModuleType):
    CAP_V4L2, CAP_ANY, COLOR_BGR2RGB = 200, 0, 4
    CAP_PROP_FOURCC, CAP_PROP_FRAME_WIDTH, CAP_PROP_FRAME_HEIGHT, CAP_PROP_FPS = 6, 3, 4, 5

    def __init__(self, abre=lambda arg, backend: True):
        super().__init__("cv2")
        self.abre, self.capturas, self.intentos, self.lee = abre, [], [], True

    def VideoCapture(self, arg, backend):
        self.intentos.append((arg, backend))
        self.capturas.append(CapturaFalsa(self, self.abre(arg, backend)))
        return self.capturas[-1]

    def VideoWriter_fourcc(self, *_):
        return 0

    def flip(self, frame, _):
        return frame

    def cvtColor(self, frame, _):
        return frame


def mediapipe_falso(detectar):
    """Los cuatro módulos que importa `correr()`; `detectar(marca_ms)` hace de modelo."""
    class BaseOptions:
        Delegate = types.SimpleNamespace(GPU="gpu", CPU="cpu")

        def __init__(self, **k):
            self.__dict__.update(k)

    delegados = []

    def crear(opciones):
        delegados.append(opciones.base_options.delegate)
        if opciones.base_options.delegate == "gpu":
            raise RuntimeError("sin contexto GL")
        return types.SimpleNamespace(detect_for_video=lambda _imagen, marca: detectar(marca))

    mp, tareas, python, vision = (types.ModuleType(n) for n in
                                  ("mediapipe", "mediapipe.tasks", "mediapipe.tasks.python",
                                   "mediapipe.tasks.python.vision"))
    mp.Image = lambda **k: k
    mp.ImageFormat = types.SimpleNamespace(SRGB=1)
    mp.tasks, tareas.python, python.vision = tareas, python, vision
    python.BaseOptions = BaseOptions
    vision.HandLandmarkerOptions = lambda **k: types.SimpleNamespace(**k)
    vision.RunningMode = types.SimpleNamespace(VIDEO=1)
    vision.HandLandmarker = types.SimpleNamespace(create_from_options=crear)
    return {m.__name__: m for m in (mp, tareas, python, vision)}, delegados


class Camara(Base):
    def test_se_prueba_por_indice_y_luego_por_nombre_soltando_lo_que_no_abre(self):
        cv2 = Cv2Falso(lambda arg, backend: isinstance(arg, str))
        self.assertIs(gestos.Camara._abrir(cv2, "/dev/video2"), cv2.capturas[-1])
        self.assertEqual(cv2.intentos, [(2, cv2.CAP_V4L2), ("/dev/video2", cv2.CAP_V4L2)])
        self.assertTrue(cv2.capturas[0].soltada)
        cv2 = Cv2Falso(lambda *_: False)
        self.assertIsNone(gestos.Camara._abrir(cv2, "/dev/video2"))
        self.assertTrue(all(c.soltada for c in cv2.capturas))


class Arranque(Base):
    """`main()` entero, que es lo que lanza `gestos.sh`."""

    def setUp(self):
        super().setUp()
        for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            self.addCleanup(signal.signal, s, signal.getsignal(s))
        self.parchear(sys, "argv", ["gestos.py"])
        Path(gestos.RUTA_MODELO).write_text("modelo")
        self.parchear(gestos, "camara_bloqueada", lambda: False)
        # Un nodo de pega: nunca los permisos de la cámara real de quien pasa los tests.
        self.nodo = self.d / "video0"
        self.nodo.touch()
        self.nodo.chmod(0o660)
        self.parchear(gestos, "nodos_captura", lambda: [str(self.nodo)])
        self.parchear(gestos, "nombre_camara", lambda _n: "Cámara de pega")
        self.parchear(gestos, "quien_usa", lambda _n: [])
        self.parchear(gestos.os, "access", lambda *_: True)

    def main(self):
        with contextlib.redirect_stderr(io.StringIO()) as self.errores, \
                contextlib.redirect_stdout(io.StringIO()):
            codigo = gestos.main()
        # El cerrojo se suelta al morir el proceso; aquí el proceso sigue vivo.
        for fd in os.listdir("/proc/self/fd"):
            with contextlib.suppress(OSError):
                if os.readlink(f"/proc/self/fd/{fd}") == gestos.RUTA_CERROJO:
                    os.close(int(fd))
        return codigo

    def test_cada_impedimento_se_publica_y_se_avisa_sin_abrir_la_camara(self):
        casos = (("bloqueada", "camara_bloqueada", lambda: True),
                 ("firefox", "quien_usa", lambda _n: ["firefox"]),
                 ("ninguna cámara", "nodos_captura", lambda: []))
        for texto, nombre, falso in casos:
            self.avisos.clear()
            with mock.patch.object(gestos, nombre, falso):
                self.assertEqual(self.main(), 2, texto)
            self.assertIn(texto, self.estado()["motivo"])
            self.assertFalse(self.estado()["activo"])
            self.assertEqual([a[0] for a in self.avisos], ["gestos.no-disponible"])
        Path(gestos.RUTA_MODELO).unlink()
        self.assertEqual(self.main(), 2)
        self.assertIn("modelo", self.estado()["motivo"])

    def test_si_ya_hay_uno_no_pisa_su_estado(self):
        fd = gestos.tomar_cerrojo()
        self.addCleanup(os.close, fd)
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(gestos.main(), 3)
        self.assertFalse(Path(gestos.RUTA_ESTADO).exists())

    def correr(self, al_detectar):
        cv2 = Cv2Falso()
        marcas, estados = [], []

        def detectar(marca):
            marcas.append(marca)
            estados.append(self.estado())
            al_detectar(cv2, len(marcas))
            punto = [types.SimpleNamespace(x=x, y=y, z=z) for x, y, z in mano()]
            return types.SimpleNamespace(hand_landmarks=[punto], handedness=[])

        modulos, delegados = mediapipe_falso(detectar)
        with mock.patch.dict(sys.modules, {**modulos, "cv2": cv2}):
            codigo = self.main()
        self.assertEqual(delegados, ["gpu", "cpu"], "sin GPU se repliega a CPU")
        self.assertEqual(marcas, sorted(set(marcas)), "sellos estrictamente crecientes")
        self.assertTrue(estados[0]["activo"], "el estado que espera gestos.sh")
        self.assertTrue(all(c.soltada for c in cv2.capturas), "la cámara queda cogida")
        self.assertFalse(self.estado()["activo"])
        return codigo

    def test_al_apagarlo_suelta_la_camara(self):
        def al_detectar(_cv2, n):
            if n == 3:
                os.kill(os.getpid(), signal.SIGTERM)

        self.assertEqual(self.correr(al_detectar), 0)
        self.assertEqual(self.avisos, [])

    def test_camara_desenchufada(self):
        def al_detectar(cv2, _n):
            cv2.lee = False

        self.assertEqual(self.correr(al_detectar), 1)
        self.assertEqual([a[0] for a in self.avisos], ["gestos.detenido"])

    def test_bloquear_la_camara_en_marcha_lo_apaga(self):
        def al_detectar(_cv2, n):
            if n == 2:
                self.nodo.chmod(0)   # lo que hace `gigishell-camara block` con la cámara abierta
            elif n == 150:           # sin la vigilancia no saldría nunca: que falle, no que cuelgue
                os.kill(os.getpid(), signal.SIGTERM)

        inicio = time.monotonic()
        self.assertEqual(self.correr(al_detectar), 0)
        self.assertLess(time.monotonic() - inicio, 3, "tarda demasiado en enterarse")
        self.assertEqual([a[0] for a in self.avisos], ["gestos.detenido"])
        self.assertIn("bloquead", self.estado()["motivo"], "Ajustes tiene que poder decir por qué")

    def test_un_nodo_que_desaparece_es_camara_perdida_y_no_bloqueo(self):
        def al_detectar(cv2, n):
            if n == 2:
                self.nodo.unlink()
                cv2.lee = False

        self.assertEqual(self.correr(al_detectar), 1)
        self.assertEqual([a[0] for a in self.avisos], ["gestos.detenido"])
        self.assertIn("perdió", self.avisos[0][2])

    def test_si_el_modelo_revienta_tambien_la_suelta(self):
        def al_detectar(_cv2, n):
            if n == 2:
                raise RuntimeError("fallo del modelo")

        self.assertEqual(self.correr(al_detectar), 1)
        self.assertEqual([a[0] for a in self.avisos], ["gestos.detenido"])


if __name__ == "__main__":
    unittest.main()
