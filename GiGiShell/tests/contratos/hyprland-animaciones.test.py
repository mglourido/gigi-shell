"""El Hyprland que corre aceptó las curvas y animaciones de `animaciones.lua` (solo lectura).

Una hoja que una versión nueva renombre o retire no rompe el arranque: esa animación vuelve sin
avisar a la de por defecto."""

import unittest

from comun import RAIZ, correr, exigir, exigir_sesion, hyprctl_json, rompe

FICHERO = "hypr/gigishell/animaciones.lua"
LEER = r"""
hl = { config = function() end,
       curve = function(n, t) print(table.concat({ "curva", n, t.points[1][1], t.points[1][2],
                                                   t.points[2][1], t.points[2][2] }, "|")) end,
       animation = function(t) print(table.concat({ "hoja", t.leaf, t.speed, t.bezier, t.style or "" }, "|")) end }
dofile(arg[1])
"""


class Animaciones(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        exigir("lua", "hyprctl")
        exigir_sesion()
        r = correr("lua", "-", str(RAIZ / FICHERO), entrada=LEER)
        assert r.returncode == 0, r.stderr
        lineas = [linea.split("|") for linea in r.stdout.splitlines()]
        cls.curvas = {c[1]: [float(v) for v in c[2:]] for c in lineas if c[0] == "curva"}
        cls.hojas = {h[1]: (float(h[2]), h[3], h[4]) for h in lineas if h[0] == "hoja"}
        vivas, beziers = hyprctl_json("animations", rompera=(FICHERO,))[:2]
        cls.vivas = {a["name"]: a for a in vivas}
        cls.beziers = {b["name"]: b for b in beziers}

    def test_cada_hoja_existe_y_quedo_como_se_pidio(self):
        self.assertTrue(self.hojas)
        mal = []
        for nombre, (velocidad, curva, estilo) in self.hojas.items():
            viva = self.vivas.get(nombre)
            if viva is None:
                mal.append(f"{nombre}: Hyprland ya no la conoce")
            elif (round(viva["speed"], 2), viva["bezier"], viva["style"]) != (velocidad, curva, estilo):
                mal.append(f"{nombre}: {viva['speed']} {viva['bezier']} {viva['style']!r}")
        self.assertEqual(mal, [], rompe(FICHERO) + " (¿falta recargar Hyprland?)")

    def test_cada_curva_quedo_definida(self):
        for nombre, puntos in self.curvas.items():
            viva = self.beziers.get(nombre)
            self.assertIsNotNone(viva, f"falta la curva {nombre}. " + rompe(FICHERO))
            reales = [viva[k] for k in ("X0", "Y0", "X1", "Y1")]
            for pedido, real in zip(puntos, reales):
                self.assertAlmostEqual(pedido, real, 2, nombre)


if __name__ == "__main__":
    unittest.main()
