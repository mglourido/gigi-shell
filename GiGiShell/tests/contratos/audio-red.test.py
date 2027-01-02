"""Formato y opciones de PipeWire, NetworkManager, BlueZ y rfkill tal como el shell los interpreta.

Solo consultas: nada cambia volumen, radios ni conexiones, y no se comprueba la conectividad (usa red).
Los nombres de dispositivos y redes no se imprimen en los fallos."""

import json
import re
import shutil
import unittest

from comun import RAIZ, correr, exigir, leer, rompe, salida

VOLUMEN = ("inicializador/init.sh", "hypr/gigishell/keybinds.lua",
           "ags/servicios/multimedia/cambioSalida.ts", "ags/servicios/multimedia/escrituraVolumen.ts")


class PipeWire(unittest.TestCase):
    def setUp(self):
        exigir("wpctl")
        if correr("wpctl", "status").returncode != 0:
            self.skipTest("PipeWire no está en marcha")

    def defecto(self, que="SINK"):
        r = correr("wpctl", "inspect", f"@DEFAULT_AUDIO_{que}@")
        if r.returncode != 0:
            self.skipTest("sin salida de audio por defecto")
        return r.stdout

    def test_wpctl_inspect_da_el_node_name(self):
        self.assertRegex(self.defecto(), r'node\.name\s*=\s*"[^"]+"',
                         "`wpctl inspect` cambió de formato. " + rompe(*VOLUMEN))

    def test_wpctl_volumen(self):
        self.defecto()
        texto = salida("wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@", rompera=VOLUMEN).strip()
        self.assertRegex(texto, r"^Volume: \d+\.\d+( \[MUTED\])?$", rompe(*VOLUMEN))

    def test_wpctl_ordenes(self):
        ayuda = correr("wpctl", "--help").stdout
        for orden in ("get-volume", "set-volume", "set-mute", "set-default", "inspect"):
            self.assertIn(orden, ayuda, f"`wpctl {orden}` ya no existe. {rompe(*VOLUMEN)}")

    def test_pw_metadata_da_la_salida_preferida(self):
        fichero = "ags/servicios/multimedia/cambioSalida.ts"
        exigir("pw-metadata")
        texto = salida("pw-metadata", "-n", "default", "0", "default.configured.audio.sink", rompera=(fichero,))
        if "update:" not in texto:
            self.skipTest("nadie ha elegido una salida de audio")
        valor = re.search(r"value:'(.*)' type:", texto)
        self.assertIsNotNone(valor, "`pw-metadata` cambió de formato. " + rompe(fichero))
        self.assertIn("name", json.loads(valor[1]), rompe(fichero))

    def test_pactl_json_y_listas_cortas(self):
        ficheros = ("ags/servicios/multimedia/origenCapturas.ts", "hypr/scripts/grabar-pantalla.sh",
                    "ags/servicios/multimedia/cambioSalida.ts")
        exigir("pactl")
        for tipo in ("source-outputs", "sink-inputs"):
            self.assertIsInstance(json.loads(salida("pactl", "-f", "json", "list", tipo, rompera=ficheros)), list,
                                  rompe(*ficheros))
        for linea in salida("pactl", "list", "short", "sink-inputs", rompera=ficheros).splitlines():
            self.assertRegex(linea, r"^\d+\t", "la 1.ª columna ya no es el índice. " + rompe(*ficheros))
        por_defecto = salida("pactl", "get-default-sink", rompera=ficheros).strip()
        if por_defecto in ("", "@DEFAULT_SINK@", "auto_null"):
            self.skipTest("sin salida de audio real")
        fuentes = [l.split("\t")[1] for l in salida("pactl", "list", "short", "sources").splitlines()]
        self.assertIn(por_defecto + ".monitor", fuentes,
                      "la fuente monitor ya no se llama <salida>.monitor. " + rompe("hypr/scripts/grabar-pantalla.sh"))

    def test_pw_dump_y_el_filtro_de_quien_graba_la_pantalla(self):
        ficheros = ("hypr/scripts/lib/screencast-pipewire.sh",)
        exigir("pw-dump", "jq")
        volcado = salida("pw-dump", rompera=ficheros)
        nodos = [n for n in json.loads(volcado) if n.get("type") == "PipeWire:Interface:Node"]
        self.assertTrue(nodos, "pw-dump ya no etiqueta nodos como PipeWire:Interface:Node. " + rompe(*ficheros))
        con_clase = [n for n in nodos if "media.class" in (n.get("info") or {}).get("props", {})]
        self.assertTrue(con_clase, "los nodos ya no traen info.props['media.class']. " + rompe(*ficheros))
        for n in con_clase:
            self.assertIn("object.id", n["info"]["props"], rompe(*ficheros))
            self.assertIn("state", n["info"], rompe(*ficheros))
        enlaces = [n for n in json.loads(volcado) if n.get("type") == "PipeWire:Interface:Link"]
        for enlace in enlaces:
            self.assertIsInstance(enlace["info"]["props"].get("link.output.node"), int, rompe(*ficheros))
        programa = re.search(r"pw-dump 2>/dev/null \| jq -r '(.*?)'", leer(ficheros[0]), re.S)
        self.assertIsNotNone(programa, "el test ya no encuentra el filtro jq: actualízalo")
        r = correr("jq", "-r", programa[1], entrada=volcado)
        self.assertEqual(r.returncode, 0, f"este jq rechaza el filtro: {r.stderr[:300]}. {rompe(*ficheros)}")


class NetworkManager(unittest.TestCase):
    FICHEROS = ("hypr/scripts/wifi-monitor.sh",)

    def setUp(self):
        exigir("nmcli")
        if correr("nmcli", "-t", "general").returncode != 0:
            self.skipTest("NetworkManager no está en marcha")

    def test_dispositivos_en_modo_terse(self):
        lineas = salida("nmcli", "-t", "-f", "DEVICE,TYPE", "device", rompera=self.FICHEROS).splitlines()
        if not lineas:
            self.skipTest("NetworkManager no expone dispositivos de red")
        self.assertTrue(all(len(l.split(":")) == 2 for l in lineas), rompe(*self.FICHEROS))
        estado = salida("nmcli", "-t", "-f", "DEVICE,STATE,IP4-CONNECTIVITY", "device", "status",
                        rompera=self.FICHEROS).splitlines()
        self.assertTrue(estado and all(len(l.split(":")) >= 3 for l in estado),
                        "cambiaron los campos de `device status`. " + rompe(*self.FICHEROS))
        salida("nmcli", "-g", "GENERAL.CONNECTION", "device", "show", lineas[0].split(":")[0],
               rompera=self.FICHEROS)

    def test_conectividad_y_textos_del_monitor(self):
        texto = salida("nmcli", "networking", "connectivity", rompera=self.FICHEROS).strip()
        self.assertIn(texto, ("none", "portal", "limited", "full", "unknown"), rompe(*self.FICHEROS))
        # `nmcli monitor` no se puede provocar; con LC_ALL=C imprime la cadena original del binario.
        with open(shutil.which("nmcli"), "rb") as binario:
            self.assertIn(b"Connectivity is now '%s'", binario.read(),
                          "nmcli monitor cambió su mensaje. " + rompe(*self.FICHEROS))

    def test_opciones(self):
        ficheros = ("ags/servicios/red/accionesWifi.ts", "inicializador/init.sh")
        general = correr("nmcli", "--help")
        conectar = correr("nmcli", "device", "wifi", "help")
        radio = correr("nmcli", "radio", "help")
        self.assertIn("--ask", general.stdout + general.stderr, rompe(*ficheros))
        for palabra in ("connect", "rescan"):
            self.assertIn(palabra, conectar.stdout + conectar.stderr, rompe(*ficheros))
        self.assertIn("wifi", radio.stdout + radio.stderr, rompe(*ficheros))


class Bluetooth(unittest.TestCase):
    FICHEROS = ("hypr/scripts/bt-monitor.sh", "ags/servicios/bluetooth/controlDispositivo.ts",
                "ags/servicios/bluetooth/energiaAdaptador.ts", "inicializador/init.sh")

    def setUp(self):
        exigir("bluetoothctl", "systemctl")
        if correr("systemctl", "is-active", "bluetooth").returncode != 0:
            self.skipTest("bluetoothd no está en marcha")
        self.show = correr("bluetoothctl", "show", limite=10).stdout
        if "Controller" not in self.show:
            self.skipTest("sin adaptador Bluetooth")

    def test_estado_del_adaptador(self):
        self.assertRegex(self.show, r"Powered: (yes|no)", rompe(*self.FICHEROS))

    def test_ficha_de_un_dispositivo_emparejado(self):
        lista = correr("bluetoothctl", "devices", "Paired", limite=10).stdout
        mac = re.search(r"^Device ([0-9A-F:]{17}) ", lista, re.M)
        if not mac:
            self.skipTest("sin dispositivos emparejados")
        ficha = correr("bluetoothctl", "info", mac[1], limite=10).stdout
        for patron in (r"(?m)^\s+Name: ", r"Connected: (yes|no)", r"Paired: yes"):
            self.assertTrue(re.search(patron, ficha),
                            f"`bluetoothctl info` ya no trae {patron!r}. {rompe('hypr/scripts/bt-monitor.sh')}")


class Rfkill(unittest.TestCase):
    def test_formato_de_bloqueo(self):
        exigir("rfkill")
        texto = salida("rfkill", "list", "bluetooth")
        if not texto.strip():
            self.skipTest("sin radio Bluetooth")
        self.assertRegex(texto, r"Soft blocked: (yes|no)", rompe("hypr/scripts/boot-healthcheck.sh"))
        self.assertIn("bluetooth", texto.lower(), rompe("hypr/scripts/boot-healthcheck.sh"))


if __name__ == "__main__":
    unittest.main()
