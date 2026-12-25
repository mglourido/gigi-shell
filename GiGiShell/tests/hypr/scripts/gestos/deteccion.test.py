"""Motor de gestos: qué recorridos de una mano disparan cada acción y, sobre todo, cuáles NO.

Puro, sin cámara ni mediapipe: las manos son las de `manos_sinteticas.py`. Sirven para la lógica,
no para fijar umbrales."""

import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(RAIZ / "hypr/scripts/gestos"))
from deteccion import Config, Estado, Motor, Postura, elegir_mano  # noqa: E402
from manos_sinteticas import mano  # noqa: E402

DT = 1 / 30          # el ritmo de fábrica del demonio


def quieta(segundos, **k):
    return [mano(**k) for _ in range(round(segundos / DT))]


def recorrido(x0, x1, segundos, y0=0.5, y1=0.5, **k):
    n = round(segundos / DT)
    return [mano(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, **k) for i in range(1, n + 1)]


def sin_mano(segundos):
    return [None] * round(segundos / DT)


def pellizco(segundos, x=0.5, y=0.5):
    return quieta(segundos, x=x, y=y, pellizco=True)


def puno(segundos, **k):
    return quieta(segundos, extendidos=0, **k)


def toque():
    """Un pellizco rápido y soltar."""
    return pellizco(0.2) + quieta(0.2)


def doble_cierre():
    return quieta(0.2) + puno(0.2) + quieta(0.2) + puno(0.2)


class Base(unittest.TestCase):
    def motor(self, **cfg):
        self.m = Motor(Config(**cfg))
        self.t = 1000.0
        return self.m

    def correr(self, *tramos):
        eventos = []
        for tramo in tramos:
            for puntos in tramo:
                eventos += self.m.frame(self.t, puntos)
                self.t += DT
        return eventos

    def tipos(self, eventos, *solo):
        return [(e.tipo, e.direccion) if e.direccion else e.tipo for e in eventos
                if not solo or e.tipo in solo]

    def swipes(self, eventos):
        return [e.direccion for e in eventos if e.tipo == "swipe"]


class Swipe(Base):
    def test_un_golpe_a_cada_lado(self):
        for x0, x1, direccion in ((0.2, 0.7, "derecha"), (0.7, 0.2, "izquierda")):
            self.motor()
            ev = self.correr(quieta(0.5, x=x0), recorrido(x0, x1, 0.25), quieta(0.5, x=x1))
            self.assertEqual(self.swipes(ev), [direccion])

    def test_lo_que_no_es_un_golpe_horizontal(self):
        for nombre, tramo in (
            ("vertical", recorrido(0.5, 0.5, 0.25, 0.2, 0.7)),
            ("diagonal", recorrido(0.3, 0.6, 0.25, 0.3, 0.6)),
            ("lento", recorrido(0.2, 0.7, 2.0)),
            ("corto", recorrido(0.4, 0.55, 0.25)),
        ):
            self.motor()
            self.assertEqual(self.swipes(self.correr([tramo[0]] * 15, tramo)), [], nombre)

    def test_volver_la_mano_no_deshace_el_gesto(self):
        for regreso in (0.25, 0.55, 0.9):
            self.motor()
            ev = self.correr(quieta(0.5, x=0.2), recorrido(0.2, 0.7, 0.25), recorrido(0.7, 0.2, regreso),
                             quieta(0.8, x=0.2))
            self.assertEqual(self.swipes(ev), ["derecha"], f"regreso de {regreso} s")

    def test_se_pueden_encadenar_sin_bajar_la_mano(self):
        self.motor()
        ev = self.correr(quieta(0.5, x=0.2), recorrido(0.2, 0.7, 0.25), quieta(0.7, x=0.7),
                         recorrido(0.7, 0.2, 0.25))
        self.assertEqual(self.swipes(ev), ["derecha", "izquierda"])

    def test_perder_la_mano_un_instante_no_lo_estropea(self):
        self.motor()
        golpe = recorrido(0.2, 0.7, 0.3)
        golpe[3:6] = [None] * 3
        self.assertEqual(self.swipes(self.correr(quieta(0.5, x=0.2), golpe, quieta(0.3, x=0.7))), ["derecha"])

    def test_una_mano_que_reaparece_en_otro_sitio_no_es_un_swipe(self):
        self.motor()
        ev = self.correr(quieta(0.5, x=0.2), sin_mano(1.0), quieta(0.5, x=0.8))
        self.assertEqual(ev, [])

    def test_con_el_puno_cerrado_no_se_obedece(self):
        self.motor()
        ev = self.correr(quieta(0.5, x=0.2), puno(0.3, x=0.2), recorrido(0.2, 0.7, 0.25, extendidos=0))
        self.assertEqual(ev, [])
        self.assertIs(self.m.estado, Estado.NEUTRO)

    def test_desactivado_en_ajustes(self):
        self.motor(swipe_activo=False)
        self.assertEqual(self.correr(quieta(0.5, x=0.2), recorrido(0.2, 0.7, 0.25)), [])


class Pellizco(Base):
    def test_agarra_una_vez_y_suelta_al_abrir(self):
        self.motor()
        ev = self.correr(quieta(0.3), pellizco(0.8), quieta(0.3))
        self.assertEqual(self.tipos(ev, "arrastre-inicio", "arrastre-fin"), ["arrastre-inicio", "arrastre-fin"])
        self.assertEqual(self.tipos(ev, "arrastre-paso"), [], "una mano quieta no recoloca")

    def test_un_paso_en_la_direccion_de_la_mano(self):
        for destino, direccion in (((0.65, 0.5), "derecha"), ((0.35, 0.5), "izquierda"),
                                   ((0.5, 0.35), "arriba"), ((0.5, 0.65), "abajo")):
            self.motor()
            ev = self.correr(quieta(0.3), pellizco(0.5),
                             recorrido(0.5, destino[0], 0.3, 0.5, destino[1], pellizco=True),
                             pellizco(1.0, *destino))
            self.assertEqual(self.tipos(ev, "arrastre-paso"), [("arrastre-paso", direccion)])

    def test_un_tiron_rapido_no_encadena_varios_pasos_de_golpe(self):
        self.motor()
        ev = self.correr(quieta(0.3, x=0.2), pellizco(0.5, x=0.2), recorrido(0.2, 0.8, 0.15, pellizco=True))
        self.assertLessEqual(len(self.tipos(ev, "arrastre-paso")), 1)

    def test_el_arrastre_continuo_va_amplificado_desde_donde_se_agarro(self):
        self.motor(ganancia_arrastre=2.0)
        ev = self.correr(quieta(0.3), pellizco(0.5), pellizco(0.5, x=0.6))
        ultimo = [e for e in ev if e.tipo == "arrastre"][-1]
        self.assertAlmostEqual(ultimo.dx, 0.2)
        self.assertAlmostEqual(ultimo.dy, 0.0)

    def test_cerrar_el_puno_encima_suelta_la_ventana(self):
        self.motor()
        ev = self.correr(quieta(0.3), pellizco(0.6), puno(0.6))
        self.assertEqual(self.tipos(ev, "arrastre-inicio", "arrastre-fin"), ["arrastre-inicio", "arrastre-fin"])
        self.assertIs(self.m.postura, Postura.PUNO)

    def test_mano_fuera_del_cuadro_suelta_pero_un_hueco_breve_no(self):
        self.motor()
        ev = self.correr(quieta(0.3), pellizco(0.5), sin_mano(0.2), pellizco(0.3))
        self.assertEqual(self.tipos(ev, "arrastre-inicio", "arrastre-fin"), ["arrastre-inicio"])
        ev = self.correr(sin_mano(1.0))
        self.assertEqual(self.tipos(ev), ["arrastre-fin"])

    def test_ni_la_mano_abierta_ni_el_puno_pellizcan_aunque_se_toquen_los_dedos(self):
        for extendidos, postura in ((4, Postura.ABIERTA), (0, Postura.PUNO)):
            puntos = mano(extendidos=extendidos)
            puntos[4] = puntos[8]                # pulgar sobre la punta del índice
            self.motor()
            self.assertEqual(self.correr([puntos] * 10), [])
            self.assertIs(self.m.postura, postura)

    def test_desactivado_el_pellizco_cuenta_como_puno(self):
        self.motor(pellizco_activo=False)
        self.assertEqual(self.correr(quieta(0.3), pellizco(0.6)), [])
        self.assertIs(self.m.postura, Postura.PUNO)


class DoblePellizco(Base):
    def test_dos_toques_alternan_antes_de_arrastrar(self):
        self.motor()
        ev = self.correr(quieta(0.3), toque(), pellizco(0.2))
        self.assertEqual(self.tipos(ev, "flotar", "arrastre-inicio"),
                         ["arrastre-inicio", "flotar", "arrastre-inicio"])

    def test_tres_toques_alternan_una_sola_vez(self):
        self.motor()
        self.assertEqual(self.tipos(self.correr(quieta(0.3), toque(), toque(), toque()), "flotar"), ["flotar"])

    def test_lo_que_no_es_un_toque(self):
        casi = {
            "agarre largo": pellizco(0.9) + quieta(0.2),
            "tirón que recolocó": pellizco(0.35) + recorrido(0.5, 0.75, 0.06, pellizco=True) + quieta(0.2),
        }
        for nombre, primero in casi.items():
            self.motor()
            ev = self.correr(quieta(0.3), primero, toque())
            self.assertEqual(self.tipos(ev, "flotar"), [], nombre)

    def test_dos_toques_muy_separados_o_desactivado(self):
        self.motor()
        self.assertEqual(self.tipos(self.correr(quieta(0.3), toque(), quieta(2.0), toque()), "flotar"), [])
        self.motor(doble_pellizco_activo=False)
        self.assertEqual(self.tipos(self.correr(quieta(0.3), toque(), toque()), "flotar"), [])


class Espera(Base):
    def test_entra_no_obedece_nada_aguanta_sin_mano_y_sale(self):
        self.motor()
        self.assertEqual(self.tipos(self.correr(doble_cierre())), [("espera", "entrar")])
        ev = self.correr(quieta(0.5, x=0.2), recorrido(0.2, 0.7, 0.25), pellizco(0.5, x=0.7), sin_mano(3.0))
        self.assertEqual(ev, [])
        self.assertIs(self.m.estado, Estado.ESPERA)
        self.assertEqual(self.tipos(self.correr(quieta(2.0), doble_cierre())), [("espera", "salir")])
        self.assertEqual(self.correr(quieta(0.5)), [], "salir no puede disparar un swipe fantasma")

    def test_despacio_y_pasando_por_la_mano_a_medio_cerrar(self):
        self.motor()
        medio = quieta(0.2, extendidos=2)
        cierre = quieta(0.3) + medio + puno(0.3) + medio
        self.assertEqual(self.tipos(self.correr(cierre, cierre)), [("espera", "entrar")])

    def test_dos_cierres_demasiado_separados(self):
        self.motor()
        self.assertEqual(self.correr(quieta(0.2), puno(0.2), quieta(2.5), puno(0.2)), [])

    def test_aparecer_con_el_puno_cerrado_no_es_cerrarlo(self):
        self.motor()
        self.assertEqual(self.correr(quieta(0.3), sin_mano(0.5), puno(0.3), quieta(0.2),
                                     sin_mano(0.5), puno(0.3)), [])

    def test_desactivada(self):
        self.motor(espera_activa=False)
        self.assertEqual(self.correr(doble_cierre()), [])


class Entradas(Base):
    def test_una_mano_colapsada_en_un_punto_no_rompe(self):
        self.motor()
        self.assertEqual(self.correr([[(0.5, 0.5, 0.0)] * 21] * 30), [])

    def test_entre_dos_manos_manda_la_continuidad_no_la_puntuacion(self):
        tuya, cara = mano(0.3), mano(0.8)
        candidatas = [(cara, 0.99), (tuya, 0.6)]
        self.assertIs(elegir_mano(candidatas, (0.3, 0.45)), tuya)
        self.assertIs(elegir_mano(candidatas, None), cara)
        self.assertIsNone(elegir_mano([], (0.3, 0.45)))


if __name__ == "__main__":
    unittest.main()
