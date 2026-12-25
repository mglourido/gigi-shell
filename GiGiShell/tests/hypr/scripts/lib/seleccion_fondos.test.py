"""Qué fondo toca: franjas globales para los sueltos, línea de 24 h propia para cada grupo."""

import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "hypr/scripts/lib"))
import seleccion_fondos as sf  # noqa: E402


def m(hhmm):
    return sf.a_minutos(hhmm)


CFG = {
    "franjas": [{"id": "noche", "start": "21:00"}, {"id": "dia", "start": "07:00"}],   # desordenadas
    "fondos": {"/claro": {"franjas": ["dia"]}, "/oscuro": {"franjas": ["noche"]}},
    "grupos": [{"id": "g", "tramos": [
        {"start": "05:00", "paths": ["/g/alba1", "/g/alba2"]},
        {"start": "12:00", "paths": []},                      # aquí el grupo no sale
        {"start": "20:00", "paths": ["/g/noche", "/g/borrada"]},
    ]}],
}
DISCO = {"/claro", "/oscuro", "/libre", "/g/alba1", "/g/alba2", "/g/noche"}


class Pruebas(unittest.TestCase):
    def test_antes_del_primer_inicio_rige_la_ultima_franja(self):
        for hora, franja in (("00:30", "noche"), ("06:59", "noche"), ("07:00", "dia"), ("20:59", "dia"),
                             ("21:00", "noche")):
            self.assertEqual(sf.franja_actual(CFG, m(hora)), franja, hora)

    def test_un_grupo_cuenta_como_un_solo_fondo_y_sus_imagenes_no_van_sueltas(self):
        self.assertEqual(sf.candidatos(CFG, m("08:00"), DISCO),
                         [("g", ["/g/alba1", "/g/alba2"]), (None, ["/claro"]), (None, ["/libre"])])
        self.assertEqual(sf.candidatos(CFG, m("13:00"), DISCO), [(None, ["/claro"]), (None, ["/libre"])])
        self.assertEqual(sf.candidatos(CFG, m("04:00"), DISCO)[0], ("g", ["/g/noche"]))   # la de ayer

    def test_el_sorteo_evita_lo_puesto_y_sin_candidatos_ignora_los_filtros(self):
        rng = random.Random(1)
        for _ in range(30):
            self.assertNotEqual(sf.elegir(CFG, m("13:00"), DISCO, rng, evitar=(None, "/libre"))[1], "/libre")
            self.assertNotEqual(sf.elegir(CFG, m("08:00"), DISCO, rng, evitar=("g", "/g/alba1"))[0], "g")
        self.assertEqual(sf.elegir(CFG, m("13:00"), {"/oscuro"}, rng), (None, "/oscuro"))
        self.assertIsNone(sf.elegir(CFG, m("13:00"), set(), rng))

    def test_decidir_conserva_lo_que_sigue_siendo_valido(self):
        def decidir(hora, actual, grupo=""):
            return sf.decidir(CFG, {"current": actual, "currentGroup": grupo}, m(hora), DISCO, random.Random(3))

        self.assertEqual(decidir("08:00", "/claro"), (None, "/claro"))
        self.assertNotEqual(decidir("22:00", "/claro")[1], "/claro")          # ya no es apto
        self.assertNotEqual(decidir("08:00", "/no-existe")[1], "/no-existe")
        for hora, actual in (("08:00", "/g/alba1"), ("08:00", "/g/alba2")):    # no re-sortea la variante
            self.assertEqual(decidir(hora, actual, "g"), ("g", actual))
        self.assertEqual(decidir("20:00", "/g/alba1", "g"), ("g", "/g/noche"))  # el grupo muda de variante
        self.assertIsNone(decidir("13:00", "/g/alba1", "g")[0])                 # sin tramo: sorteo normal
        self.assertNotEqual(decidir("08:00", "/g/alba1", "borrado")[0], "borrado")

    def test_proximo_cambio_solo_cuenta_lo_que_afecta_a_lo_puesto(self):
        suelto, grupo = {"current": "/claro"}, {"currentGroup": "g"}
        self.assertEqual(sf.proximo_cambio(CFG, m("08:00"), suelto), m("21:00") - m("08:00"))
        self.assertEqual(sf.proximo_cambio(CFG, m("08:00"), grupo), 4 * 60)
        self.assertEqual(sf.proximo_cambio(CFG, m("23:00"), suelto), 8 * 60)    # cruza medianoche
        self.assertEqual(sf.proximo_cambio(CFG, m("21:00"), suelto), 10 * 60)   # en el límite, el siguiente
        self.assertIsNone(sf.proximo_cambio({}, 0, suelto))

    def test_una_config_de_tipos_raros_no_lanza(self):
        horas = [None, 7, "", "7", "24:00", "12:60", "a:b", "07:00:00"]
        self.assertEqual([sf.a_minutos(h) for h in horas], [None] * len(horas))
        for rara in ({}, {"franjas": 3, "grupos": "x", "fondos": []},
                     {"franjas": [None, {"id": 1, "start": "07:00"}],
                      "grupos": [7, {"id": None}, {"id": "g", "tramos": [3, {"start": "x"}, {"start": "01:00", "paths": 9}]}],
                      "fondos": {"/a": "x", "/b": {"franjas": "dia"}}}):
            self.assertEqual(sf.decidir(rara, {"currentGroup": "g"}, 600, {"/a"})[1], "/a", rara)
            sf.proximo_cambio(rara, 600, {"currentGroup": "g"})


if __name__ == "__main__":
    unittest.main()
