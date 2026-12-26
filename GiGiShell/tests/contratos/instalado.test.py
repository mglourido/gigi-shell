#!/usr/bin/env python3
"""Lo instalado fuera del repo sigue siendo lo del repo. Lo que va a `/etc` y `/usr/local/bin` es una
copia y los binarios Rust son una compilación: cambiar el fuente, o actualizar una librería, no los
toca, y el fallo se ve como una función que hace lo de antes o nada."""

import os
import re
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe

HOGAR = Path(os.path.expanduser("~"))


def copias():
    """(fuente del repo, destino, modo) de cada copia que hace la instalación. Los sudoers quedan
    fuera: `/etc/sudoers.d` no se puede leer sin ser root."""
    pares = [(f"system/{origen}", destino, int(modo, 8))
             for modo, origen, destino in re.findall(
                 r'sudo install -Dm(\d+) "\$SYSTEM_DIR/([^"$]+)" (/[^\s\\";]+)',
                 leer("install.sh").replace("\\\n", " "))
             if "sudoers" not in origen]
    pares += [(base, f"/etc/xdg/{base}", 0o644) for base in ("kdeglobals", "mimeapps.list")]
    pares.append(("system/hibernacion/gigishell-hibernacion.sh", "/usr/local/bin/gigishell-hibernacion", 0o755))
    return sorted(set(pares))


def util(texto):
    """Sin comentarios de línea entera ni huecos: cambiar un comentario no obliga a reinstalar."""
    return [linea.rstrip() for linea in texto.splitlines() if linea.strip() and not linea.lstrip().startswith("#")]


def binarios():
    for instalar in sorted(RAIZ.glob("*/instalar.sh")):
        crate = instalar.parent.name
        if not (instalar.parent / "Cargo.toml").exists():
            continue
        ruta = (Path("/usr/local/bin") if crate == "guardian" else HOGAR / ".local/bin") / f"gigishell-{crate}"
        if ruta.exists():
            yield crate, ruta


class Copias(unittest.TestCase):
    def test_la_lista_de_copias_se_sigue_encontrando(self):
        self.assertGreaterEqual(len(copias()), 10, "install.sh cambió de forma de instalar y este contrato no lo ve")

    def test_cada_copia_instalada_es_la_del_repo(self):
        for fuente, destino, _ in copias():
            if not os.path.exists(destino):
                continue
            with self.subTest(destino):
                self.assertEqual(
                    util(Path(destino).read_text()), util(leer(fuente)),
                    f"{destino} no es {fuente}. Reinstala: sudo install -D {RAIZ / fuente} {destino}")

    def test_lo_que_se_ejecuta_como_root_solo_lo_cambia_root(self):
        for _, destino, modo in copias():
            if not os.path.exists(destino):
                continue
            with self.subTest(destino):
                estado = os.stat(destino)
                self.assertEqual(estado.st_uid, 0, "no es de root")
                self.assertEqual(estado.st_mode & 0o022, 0, "lo puede escribir quien no es root")
                if modo & 0o111:
                    self.assertTrue(estado.st_mode & 0o111, "no es ejecutable")


class Binarios(unittest.TestCase):
    def test_las_librerias_de_cada_binario_siguen_estando(self):
        exigir("ldd")
        for crate, ruta in binarios():
            with self.subTest(crate):
                faltan = [l.strip() for l in correr("ldd", str(ruta)).stdout.splitlines() if "not found" in l]
                self.assertEqual(faltan, [], f"recompila con {crate}/instalar.sh. {rompe(str(ruta))}")

    def test_cada_binario_instalado_sale_de_las_fuentes_de_ahora(self):
        for crate, ruta in binarios():
            with self.subTest(crate):
                self.assertEqual(correr("bash", str(RAIZ / "bin/rust-al-dia.sh"), crate).returncode, 0,
                                 f"{ruta} es anterior a sus fuentes: ejecuta {crate}/instalar.sh")


class Enlaces(unittest.TestCase):
    def test_los_enlaces_y_bases_siguen_en_su_sitio(self):
        if (HOGAR / ".config/ags").resolve() != RAIZ / "ags":
            raise unittest.SkipTest("este checkout no es el instalado")
        r = correr("bash", str(RAIZ / "bin/link.sh"), "--check", limite=60)
        self.assertEqual(r.returncode, 0, "\n".join(l for l in r.stdout.splitlines()
                                                    if not l.startswith(("OK", "KEEP"))) + "\n" + r.stderr)

    def test_ninguna_unidad_del_shell_ha_fallado(self):
        exigir("systemctl")
        for ambito in ("--user", "--system"):
            with self.subTest(ambito):
                r = correr("systemctl", ambito, "list-units", "--state=failed", "--no-legend", "--plain")
                if r.returncode != 0:
                    continue
                self.assertEqual([l.split()[0] for l in r.stdout.splitlines() if "gigishell" in l], [],
                                 f"mira `journalctl {ambito} -u <unidad>`")


if __name__ == "__main__":
    unittest.main()
