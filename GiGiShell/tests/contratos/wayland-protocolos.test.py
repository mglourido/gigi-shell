"""Los protocolos Wayland de los que viven el shell, sus binarios y las herramientas que lanza.

Se lee el registro del compositor hablando el protocolo a mano (sin dependencias): pedir la lista de
globales no crea superficies ni captura nada."""

import os
import socket
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from comun import rompe

# (alternativas, versión mínima, qué se rompe)
NECESARIOS = [
    (["wl_compositor"], 4, ["transicion-fondo/src/wayland.rs"]),
    (["wl_shm"], 1, ["vista-escritorio/src/captura.rs"]),
    (["wl_output"], 4, ["transicion-fondo/src/wayland.rs"]),
    (["zwlr_layer_shell_v1"], 1, ["ags/ (todas las ventanas del shell)", "transicion-fondo/src/wayland.rs"]),
    (["hyprland_workspace_image_capture_source_manager_v1"], 1, ["vista-escritorio/src/captura.rs"]),
    (["ext_image_copy_capture_manager_v1"], 1, ["vista-escritorio/src/captura.rs"]),
    (["ext_workspace_manager_v1"], 1, ["vista-escritorio/src/captura.rs"]),
    (["ext_session_lock_manager_v1"], 1, ["hypr/hyprlock.conf (bloqueo de pantalla)"]),
    (["wp_security_context_manager_v1"], 1, ["hypr/scripts/jaula-wayland.py (sin él no se lanza aislado)"]),
    (["ext_idle_notifier_v1"], 1, ["hypr/hypridle.conf (inactividad)"]),
    (["hyprland_ctm_control_manager_v1"], 1, ["ags/servicios/pantalla/service.ts (hyprsunset)"]),
    (["ext_data_control_manager_v1", "zwlr_data_control_manager_v1"], 1,
     ["hypr/scripts/clipboard-history.sh"]),
    (["zwlr_screencopy_manager_v1", "ext_image_copy_capture_manager_v1"], 1,
     ["hypr/scripts/captura-pantalla.sh", "hypr/scripts/grabar-pantalla.sh"]),
]

# Con cualquiera de estos, un programa aislado maneja o espía la sesión.
PRIVILEGIADOS = {
    "zwp_virtual_keyboard_manager_v1", "zwlr_virtual_pointer_manager_v1", "zwp_input_method_manager_v2",
    "zwlr_screencopy_manager_v1", "ext_image_copy_capture_manager_v1", "hyprland_toplevel_export_manager_v1",
    "zwlr_data_control_manager_v1", "ext_data_control_manager_v1", "hyprland_global_shortcuts_manager_v1",
    "zwlr_layer_shell_v1", "ext_session_lock_manager_v1", "wp_security_context_manager_v1",
}


def globales():
    pantalla = os.environ.get("WAYLAND_DISPLAY")
    runtime = os.environ.get("XDG_RUNTIME_DIR", "")
    if not pantalla:
        raise unittest.SkipTest("sin sesión Wayland")
    ruta = pantalla if pantalla.startswith("/") else str(Path(runtime, pantalla))
    if not Path(ruta).is_socket():
        raise unittest.SkipTest("sin compositor")
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(5)
        s.connect(ruta)
        # wl_display (objeto 1): get_registry -> id 2; sync -> id 3, que marca el final de la lista.
        s.sendall(struct.pack("=III", 1, 12 << 16 | 1, 2) + struct.pack("=III", 1, 12 << 16 | 0, 3))
        datos, lista = b"", {}
        while True:
            trozo = s.recv(65536)
            if not trozo:
                raise AssertionError("el compositor cerró la conexión sin dar su registro")
            datos += trozo
            while len(datos) >= 8:
                objeto, cabecera = struct.unpack_from("=II", datos)
                tam, codigo = cabecera >> 16, cabecera & 0xFFFF
                if len(datos) < tam:
                    break
                cuerpo, datos = datos[8:tam], datos[tam:]
                if objeto == 3:
                    return lista
                if objeto == 2 and codigo == 0:
                    largo = struct.unpack_from("=I", cuerpo, 4)[0]
                    nombre = cuerpo[8:8 + largo - 1].decode()
                    lista[nombre] = struct.unpack_from("=I", cuerpo, 8 + (largo + 3) // 4 * 4)[0]


class Protocolos(unittest.TestCase):
    def test_el_compositor_ofrece_lo_que_se_usa(self):
        lista = globales()
        for alternativas, version, ficheros in NECESARIOS:
            with self.subTest(protocolo=alternativas[0]):
                self.assertTrue(any(lista.get(n, 0) >= version for n in alternativas),
                                f"el compositor ya no ofrece {' ni '.join(alternativas)} v{version}. "
                                f"{rompe(*ficheros)}")

    def test_el_socket_de_la_jaula_no_da_control_del_escritorio(self):
        """Crea un socket restringido de verdad (desaparece al terminar) y mira qué ofrece."""
        globales()   # omite sin compositor
        guion = Path(__file__).resolve().parents[2] / "hypr/scripts/jaula-wayland.py"
        dentro = "import runpy, sys; print(*runpy.run_path(sys.argv[1])['globales'](), sep='\\n')"
        with tempfile.TemporaryDirectory() as t:
            sock = f"{t}/jaula.sock"
            r = subprocess.run(
                [sys.executable, "-I", str(guion), sock, "--", "env", f"WAYLAND_DISPLAY={sock}",
                 sys.executable, "-B", "-c", dentro, __file__],
                env={**os.environ, "PYTHONPATH": str(Path(__file__).parent)},
                capture_output=True, text=True, timeout=20)
        self.assertEqual(r.returncode, 0, r.stderr)
        ofrecidos = set(r.stdout.split())
        self.assertIn("xdg_wm_base", ofrecidos, f"no se podrían abrir ventanas: {r.stderr}")
        self.assertEqual(sorted(ofrecidos & PRIVILEGIADOS), [],
                         f"Hyprland los ofrece a lo aislado. {rompe('hypr/scripts/run-untrusted.sh')}")


if __name__ == "__main__":
    unittest.main()
