"""Anclaje de ventanas al escritorio de lanzamiento: qué ventana es de quién y cuándo se mueve.

Sin Hyprland: los eventos llegan por un socketpair y `hyprctl` está sustituido."""

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

RAIZ = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(RAIZ / "hypr/scripts"))
import anclaje  # noqa: E402

PID = 9_000_000   # por encima de pid_max: /proc no los tiene


def ventana(addr, clase, pid, ws=2, **mas):
    return {"address": f"0x{addr}", "initialClass": clase, "pid": pid, "workspace": {"id": ws}, **mas}


class Base(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.d = Path(temporal.name)
        (self.d / "gigishell").mkdir()
        self.luas, self.movidas, self.enfocadas, self.clientes, self.padres = [], [], [], [], {}
        parches = [
            mock.patch.dict(os.environ, {"HOME": temporal.name, "XDG_CONFIG_HOME": temporal.name,
                                         "XDG_RUNTIME_DIR": temporal.name}),
            mock.patch.object(anclaje.Registro, "_eval", staticmethod(self.luas.append)),
            mock.patch.object(anclaje, "hypr_j", lambda *a: self.clientes),
            mock.patch.object(anclaje, "mover_a_workspace",
                              lambda addr, ws, follow: self.movidas.append((addr, ws, follow))),
            mock.patch.object(anclaje, "dispatch", self.enfocadas.append),
            mock.patch.object(anclaje, "ppid_of", self.padres.get),
        ]
        for p in parches:
            p.start()
            self.addCleanup(p.stop)

    def prefs(self, texto):
        (self.d / "gigishell/preferences.json").write_text(texto)


class PruebasObservacion(Base):
    def observar(self, *eventos, antes=(), clases_antes=(), trozo=4096, **kw):
        lee, escribe = socket.socketpair()
        self.addCleanup(lee.close)
        escribe.sendall("".join(f"{e}\n" for e in eventos).encode())
        escribe.close()
        recv = lee.recv
        sock = mock.Mock(wraps=lee)
        sock.recv = lambda _n: recv(trozo)
        anclaje.observe(sock, set(antes), 1, anclar=kw.pop("anclar", True),
                        before_classes=set(clases_antes), **kw)

    def abre(self, *ventanas):
        self.clientes += ventanas
        return [f"openwindow>>{v['address'][2:]},{v['workspace']['id']},{v['initialClass']},t, con coma"
                for v in ventanas]

    def movidos(self):
        return [a for a, _ws, _f in self.movidas]

    def test_ancla_solo_las_ventanas_de_la_app_lanzada(self):
        self.padres[PID + 2] = PID + 1          # splash con otra clase, pero hija de la app
        eventos = self.abre(
            ventana("d", "xdg-desktop-portal-gtk", PID + 9),            # el portal no fija identidad
            ventana("f", "editor-vivo", PID + 8, floating=True),        # diálogo de algo ya abierto
            ventana("a", "miapp", PID + 1),
            ventana("b", "otra", PID + 7),                              # ajena
            ventana("c", "splash", PID + 2),
            ventana("e", "miapp", PID + 3, ws=1),                       # ya está en su sitio
            ventana("9", "miapp", PID + 4))
        self.observar(*eventos, clases_antes={"editor-vivo"}, trozo=7)  # eventos partidos entre lecturas
        self.assertEqual(self.movidas, [("0xa", 1, False), ("0xc", 1, False), ("0x9", 1, False)])
        self.assertIn(f"GiGiShell.anclar_pid({PID + 1}, 1)", self.luas)
        self.assertEqual(self.luas[-1], f"GiGiShell.soltar_pid({PID + 1})")

    def test_una_terminal_termina_en_su_primera_ventana(self):
        self.observar(*self.abre(ventana("a", "kitty", PID + 1), ventana("b", "kitty", PID + 2)))
        self.assertEqual(self.movidos(), ["0xa"])
        self.assertEqual(self.luas, [])   # ni pid que anclar en el compositor

    def test_el_tope_de_ventanas_manda_sobre_el_anclaje(self):
        self.prefs('{"maxVentanasEscritorio": 2}')
        self.clientes += [ventana("1", "x", PID + 5, ws=1), ventana("2", "x", PID + 6, ws=1),
                          ventana("3", "x", PID + 7, ws=1, floating=True),
                          ventana("4", "x", PID + 8, ws=1, hidden=True)]
        eventos = self.abre(ventana("a", "miapp", PID + 1))
        self.observar(*eventos)
        self.assertEqual(self.movidas, [])
        self.prefs('{"maxVentanasEscritorio": 3}')   # flotantes y ocultas no ocupan hueco
        self.observar(*eventos)
        self.assertEqual(self.movidos(), ["0xa"])

    def test_desactivado_no_mueve_las_nuevas_pero_si_trae_la_ya_abierta(self):
        self.observar(*self.abre(ventana("a", "miapp", PID + 1)), anclar=False)
        self.assertEqual(self.movidas, [])
        self.assertFalse([l for l in self.luas if "anclar_pid" in l])
        self.clientes[:] = [ventana("b", "miapp", PID + 1, ws=5)]
        self.observar("urgent>>b", antes={"0xb"}, anclar=False)
        self.assertEqual(self.movidas, [("0xb", 1, True)])
        self.assertEqual(self.enfocadas, ["hl.dsp.focus({window='address:0xb'})"])

    def test_urgent_apagado_o_posterior_a_una_ventana_nueva_no_toca_nada(self):
        self.clientes += [ventana("b", "chat", PID + 5, ws=5)]
        eventos = self.abre(ventana("a", "miapp", PID + 1, ws=1))
        self.observar(*eventos, "urgent>>b", antes={"0xb"})     # es una notificación, no el relanzamiento
        self.prefs('{"traerVentanaUnica": false}')
        self.observar("urgent>>b", antes={"0xb"})
        self.assertEqual((self.movidas, self.enfocadas), ([], []))


class PruebasReparto(Base):
    """Dos lanzamientos en menos de 15 s: cada observador se queda con lo suyo."""

    def test_cede(self):
        self.padres.update({PID + 11: PID + 1})
        viejo, nuevo = "1", "2"
        espera = [(nuevo, None, None, "firefox")]
        hijo = PID + 11
        # 0. La pista de un lanzamiento que aún espera gana al árbol de procesos del viejo.
        self.assertTrue(anclaje.cede(viejo, True, "firefox", hijo, espera, comm="firefox"))
        self.assertFalse(anclaje.cede(nuevo, False, "firefox", hijo,
                                      [(viejo, "firefox", PID + 1, "firefox")], mi_pista="firefox"))
        # 1. El árbol de procesos gana a «el más reciente».
        self.assertFalse(anclaje.cede(viejo, True, "steam", hijo, [(nuevo, None, None, "kitty")]))
        self.assertTrue(anclaje.cede(nuevo, False, "steam", hijo, [(viejo, "steam", PID + 1, None)]))
        # 2. Sin más datos, el más reciente que la reclame.
        self.assertTrue(anclaje.cede(viejo, False, "kitty", PID + 5, [(nuevo, "kitty", PID + 6, None)]))
        self.assertFalse(anclaje.cede(nuevo, False, "kitty", PID + 5, [(viejo, "kitty", PID + 6, None)]))
        self.assertFalse(anclaje.cede(viejo, False, "kitty", PID + 5, [(nuevo, "otra", PID + 6, None)]))

    def test_registro_publica_limpia_fantasmas_y_se_borra(self):
        a = anclaje.Registro(pista="firefox", ws=3)
        b = anclaje.Registro()
        fantasma = self.d / "gigishell-anclaje" / f"{0:020d}-{PID}.json"
        fantasma.write_text(json.dumps({"clase": None, "pid": None, "pista": "kitty"}))
        (fantasma.parent / "basura.json").write_text("{")
        self.assertEqual(b.otros(), [(a.clave, None, None, "firefox")])
        self.assertFalse(fantasma.exists())
        self.assertTrue(a.hay_posterior())
        self.assertFalse(b.hay_posterior())
        a.fijar_identidad("firefox", PID, 3)
        self.assertEqual(b.otros(), [(a.clave, "firefox", PID, "firefox")])
        a.cerrar()
        b.cerrar()
        self.assertEqual(os.listdir(fantasma.parent), ["basura.json"])
        # El otro lado del `hyprctl eval`: sin la función, `if … then` falla en silencio.
        lua = (RAIZ / "hypr/gigishell/anclaje-temprano.lua").read_text()
        llamadas = {f for l in self.luas for f in re.findall(r"GiGiShell\.(\w+)\(", l)}
        self.assertEqual(llamadas, {"esperar_lanzamiento", "fin_espera", "anclar_pid", "soltar_pid"})
        for funcion in llamadas:
            self.assertIn(f"function GiGiShell.{funcion}(", lua)


class PruebasIdentidad(unittest.TestCase):
    def test_pista_del_comando(self):
        for tokens, esperada in (
            (["/usr/lib/firefox/firefox", "%u"], "firefox"),
            (["env", "-u", "DISPLAY", "A=b c", "--unset=X", "Steam", "-x"], "steam"),
            (["VAR=1", "kitty"], "kitty"),
            (["env", "A=1"], None),
            ([], None),
        ):
            self.assertEqual(anclaje.pista_de_comando(tokens), esperada, tokens)

    def test_casa_con_el_comm_truncado_del_kernel_o_con_la_clase(self):
        self.assertTrue(anclaje.casa_pista("gnome-system-monitor", "", "gnome-system-mo"))
        self.assertTrue(anclaje.casa_pista("soffice", "Soffice", "oosplash"))
        self.assertFalse(anclaje.casa_pista(None, "", ""))

    def test_lee_el_arbol_de_procesos_del_kernel(self):
        """Con /proc de verdad y un nombre con espacios y paréntesis, que desalinea un split()."""
        with tempfile.TemporaryDirectory() as d:
            raro = Path(d, "a) (b c")
            raro.symlink_to(sys.executable)
            hijo = subprocess.Popen([str(raro), "-c", "import sys; print(flush=True); sys.stdin.read()"],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    env={**os.environ, "PYTHONHOME": sys.base_prefix})
            try:
                hijo.stdout.readline()
                self.assertEqual(anclaje.comm_de(hijo.pid), "a) (b c")
                self.assertEqual(anclaje.ppid_of(hijo.pid), os.getpid())
                self.assertTrue(anclaje.is_descendant(hijo.pid, os.getpid()))
                self.assertFalse(anclaje.is_descendant(os.getpid(), hijo.pid))
            finally:
                hijo.communicate()
        self.assertIsNone(anclaje.ppid_of(PID))


class PruebasAjustes(Base):
    def test_ausente_o_corrupto_vale_lo_de_fabrica(self):
        for texto in (None, "{roto", "{}"):
            if texto is not None:
                self.prefs(texto)
            self.assertEqual((anclaje.anclaje_activado(), anclaje.traer_ventana_unica(),
                              anclaje.limite_mosaico()), (True, True, 8), texto)
        self.prefs('{"anclarVentanasRofi": false, "traerVentanaUnica": false, "maxVentanasEscritorio": 0}')
        self.assertEqual((anclaje.anclaje_activado(), anclaje.traer_ventana_unica(),
                          anclaje.limite_mosaico()), (False, False, 0))
        self.prefs('{"maxVentanasEscritorio": "muchas"}')
        self.assertEqual(anclaje.limite_mosaico(), 8)
        self.assertIn("M.LIMITE_MOSAICO_DEFECTO = 8\n", (RAIZ / "hypr/gigishell/util.lua").read_text())


if __name__ == "__main__":
    unittest.main()
