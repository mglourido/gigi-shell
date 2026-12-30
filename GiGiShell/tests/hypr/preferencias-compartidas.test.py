"""Contrato de `preferences.json`: las claves que leen Hyprland, los scripts, el arranque y eventd
son las que Ajustes escribe. Una clave renombrada en un solo lado no da error: el ajuste deja de
hacer efecto y manda el valor de fábrica."""

import re
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
ESCRITOR = "ags/modulos/ajustes/estado/preferencias.ts"
CONTRATO = "ags/servicios/almacenamiento/preferenciasShell.ts"

LECTORES = {
    "hypr/gigishell/autostart.lua": ["limiteArenasMemoria"],
    "hypr/hyprland.lua": ["orion"],
    "hypr/gigishell/boton-apagado.lua": ["botonApagado", "botonCuentaAtras"],
    "hypr/gigishell/daltonismo.lua": ["modoDaltonismo"],
    "hypr/gigishell/escaner-apps.lua": ["escanerAppsInicio"],
    "hypr/gigishell/keybinds.lua": ["seguirVentanaAlMover"],
    "hypr/gigishell/nop-binds.lua": ["absorberSuperSinAtajo"],
    "hypr/gigishell/orion.lua": ["orion"],
    "hypr/gigishell/reparto-ventanas.lua": ["segundaVentanaAlLado"],
    "hypr/gigishell/tapa.lua": ["accionTapa", "tapaIgnorarConPantallaExterna"],
    "hypr/gigishell/ventanas.lua": ["opacidadVentanasInactivas"],
    "hypr/scripts/anclaje.py": ["anclarVentanasRofi", "traerVentanaUnica"],
    "hypr/scripts/battery-monitor.sh": ["batteryMonitor", "apagadoPreventivo", "apagadoPreventivoPct",
                                        "apagadoPreventivoAccion"],
    "hypr/scripts/clipboard-history.sh": ["clipboardHistory"],
    "hypr/scripts/limpiar-portapapeles.sh": ["limpiezaPortapapelesAlIniciar"],
    "hypr/scripts/ram-monitor.sh": ["ramMonitor"],
    "hypr/scripts/screencast-monitor.sh": ["screencastIndicator"],
    "hypr/scripts/temp-monitor.sh": ["tempMonitor"],
    "hypr/scripts/updates-monitor.sh": ["updatesMonitor", "updatesPeriodic", "updatesIntervalHours",
                                        "updatesWatchList"],
    "hypr/scripts/wallpaper.sh": ["transicionFondo", "esperaArranqueFondo", "medirEsperaArranque"],
    "hypr/scripts/lib/gaming-gate.sh": ["gamingFreeze"],
    "inicializador/init.sh": ["startupVolumeMuted", "startupMicMuted", "startupBluetoothOff"],
    "eventd/src/sistema.rs": ["gamingFreeze"],
}

# Ajustes sin interfaz, que se escriben a mano en el fichero: no los genera el escritor.
SIN_INTERFAZ = {"maxVentanasEscritorio", "repartoVentanas", "anchoMinimoVentana", "altoMinimoVentana"}


def sin_comentarios(ruta):
    return re.sub(r"(?m)^\s*(#|--|//).*$", "", (RAIZ / ruta).read_text())


def escritas():
    texto = (RAIZ / ESCRITOR).read_text()
    bloque = re.search(r"const config = \{([^}]+)\}\s*guardarPreferencias\(config\)", texto, re.S)
    internas = set(re.findall(r"(?m)^\s+(\w+):", bloque[1])) if bloque else set()
    codigo = (RAIZ / CONTRATO).read_text()
    tabla = re.search(r"const CLAVES_PLATAFORMA[^=]*= \{([^}]+)\}", codigo, re.S)
    externas = dict(re.findall(r'(\w+):\s*"([^"]+)"', tabla[1])) if tabla else {}
    if not externas or not externas.keys() <= internas:
        raise AssertionError(f"El mapa de {CONTRATO} tiene claves sin valor en {ESCRITOR}")
    return {externas.get(clave, clave) for clave in internas}



class Preferencias(unittest.TestCase):
    def test_el_escritor_se_sigue_entendiendo(self):
        self.assertGreater(len(escritas()), 60, f"cambió la forma de guardar en {ESCRITOR}: actualiza el test")

    def test_cada_clave_que_se_lee_se_escribe(self):
        hay = escritas()
        for lector, claves in LECTORES.items():
            codigo = sin_comentarios(lector)
            for clave in claves:
                with self.subTest(lector=lector, clave=clave):
                    self.assertRegex(codigo, rf"\b{clave}\b", "ya no la lee: quítala de la tabla")
                    self.assertIn(clave, hay, f"Ajustes ya no guarda `{clave}`, que lee {lector}")

    def test_ninguna_lectura_nueva_del_config_se_queda_sin_escritor(self):
        hay = escritas() | SIN_INTERFAZ
        vistas = 0
        for f in (RAIZ / "hypr/gigishell").glob("*.lua"):
            for clave in re.findall(r"util\.prefs\(\)\.(\w+)", sin_comentarios(f)):
                vistas += 1
                self.assertIn(clave, hay, f"{f.name} lee `{clave}`, que nadie escribe")
        for f in (RAIZ / "hypr/scripts").glob("*.sh"):
            for clave in re.findall(r'jq [^\n]*has\("(\w+)"\)[^\n]*\$(?:PREFS|PREFERENCIAS)\b', sin_comentarios(f)):
                vistas += 1
                self.assertIn(clave, hay, f"{f.name} lee `{clave}`, que nadie escribe")
        self.assertGreater(vistas, 8, "la búsqueda de lecturas dejó de encontrar nada")


if __name__ == "__main__":
    unittest.main()
