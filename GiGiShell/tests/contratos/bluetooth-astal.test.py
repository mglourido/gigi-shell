"""El botón de Bluetooth enseña el estado real: AstalBluetooth sigue a BlueZ y avisa de cada cambio.

No toca tu adaptador: la AstalBluetooth instalada habla con un BlueZ FALSO en un bus D-Bus privado.
Un rojo tras actualizar `libastal-bluetooth` significa que el shell podría quedarse enseñando un
estado viejo tras un apagado, un reinicio del adaptador o un reinicio de `bluetoothd`."""

import json
import os
import re
import subprocess
import unittest
from pathlib import Path

from comun import correr, exigir, leer, rompe

AQUI = Path(__file__).resolve().parent
QS = "ags/modulos/ajustes-rapidos/QuickSettings.tsx"

PASOS = [
    ("apagar", False), ("encender", True),
    ("bloquear", False), ("encender", True),                     # rfkill
    ("cuelgue", False), ("alta-apagado", False), ("encender", True),   # el dongle se reinicia
    ("cuelgue", False), ("alta-encendido", True),
    ("baja", False), ("alta-encendido", True),                   # desenchufar y volver
    ("apagar", False), ("baja", False), ("alta-encendido", True),
    ("reinicio-apagado", False), ("reinicio-encendido", True),   # systemctl restart bluetooth
    ("parar", False), ("arrancar-encendido", True),
]


class EstadoDelBoton(unittest.TestCase):
    def test_sigue_a_bluez_en_cada_cambio(self):
        exigir("dbus-daemon", "gjs")
        bloque = re.search(r'conectarSenales\(bt, \[([^\]]*)\], syncBtInfo\)', leer(QS))
        senales = re.findall(r'"([^"]+)"', bloque.group(1) if bloque else "")
        self.assertIn("notify::is-powered", senales, "no encuentro las señales del mosaico en " + QS)

        bus = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address=1"],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.addCleanup(bus.stdout.close)
        self.addCleanup(bus.wait)
        self.addCleanup(bus.terminate)
        entorno = {"DBUS_SYSTEM_BUS_ADDRESS": bus.stdout.readline().strip()}
        self.assertTrue(entorno["DBUS_SYSTEM_BUS_ADDRESS"], "dbus-daemon no arrancó")

        falso = subprocess.Popen(["python3", "-B", str(AQUI / "bluez_falso.py")], stdout=subprocess.PIPE,
                                 text=True, env={**os.environ, **entorno})
        self.addCleanup(falso.stdout.close)
        self.addCleanup(falso.wait)
        self.addCleanup(falso.terminate)
        self.assertEqual(falso.stdout.readline().strip(), "listo", "el BlueZ falso no arrancó")

        r = correr("gjs", "-m", str(AQUI / "bluez_cliente.js"),
                   json.dumps({"senales": senales, "pasos": PASOS}), entorno=entorno, limite=90)
        if "AstalBluetooth" in r.stderr and "Typelib" in r.stderr:
            self.skipTest("sin AstalBluetooth")
        vistos = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
        self.assertEqual(len(vistos), len(PASOS) + 1, r.stderr[:600])
        for v in vistos:
            with self.subTest(paso=v["paso"]):
                self.assertEqual((v["encendido"], v["foto"]), (v["real"], v["real"]),
                                 f"tras «{v['paso']}» el botón no enseña el estado real. {rompe(QS)}")


if __name__ == "__main__":
    unittest.main()
