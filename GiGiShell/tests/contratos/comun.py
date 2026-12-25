"""Utilidades de los contratos con el sistema: comprobaciones de SOLO LECTURA contra esta máquina.

Norma de `tests/contratos/`: nada modifica estado, pide contraseña, usa la red ni despierta la GPU
dedicada. Lo que la máquina no tiene (sin sesión, sin batería, sin cámara, sin el programa) se
SALTA; lo que tiene y ya no responde como el shell espera FALLA, diciendo qué fichero se rompería.
No es un test: `tests/ejecutar.sh` solo recoge los `*.test.*`."""

import json
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def rompe(*ficheros):
    return "Rompería: " + ", ".join(ficheros)


def exigir(*programas):
    for programa in programas:
        if not shutil.which(programa):
            raise unittest.SkipTest(f"falta {programa}")


def correr(*orden, entrada=None, entorno=None, limite=20):
    """Con `LC_ALL=C` salvo que `entorno` diga otra cosa: que el idioma no decida el resultado."""
    env = {**os.environ, "LC_ALL": "C", **(entorno or {})}
    try:
        return subprocess.run(orden, input=entrada, capture_output=True, text=True, errors="replace",
                              env=env, timeout=limite, stdin=None if entrada is not None else subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise AssertionError(f"`{' '.join(orden)}` no contestó en {limite} s") from None


def salida(*orden, rompera=(), **kw):
    """stdout de una orden que tiene que salir bien."""
    r = correr(*orden, **kw)
    if r.returncode != 0:
        raise AssertionError(f"`{' '.join(orden)}` salió con {r.returncode}: "
                             f"{(r.stderr or r.stdout).strip()[:300]}\n{rompe(*rompera)}")
    return r.stdout


def leer(ruta):
    """Fichero del repo (ruta relativa a la raíz)."""
    return (RAIZ / ruta).read_text()


def leer_sistema(ruta):
    try:
        return Path(ruta).read_text(errors="replace").strip()
    except OSError:
        return None


def hyprland_vivo():
    firma = os.environ.get("HYPRLAND_INSTANCE_SIGNATURE")
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    return bool(firma and runtime and Path(runtime, "hypr", firma, ".socket.sock").exists())


def exigir_sesion():
    if not hyprland_vivo():
        raise unittest.SkipTest("sin sesión de Hyprland")
    exigir("hyprctl")


def hyprctl_json(*orden, rompera=()):
    texto = salida("hyprctl", "-j", *orden, rompera=rompera)
    try:
        return json.loads(texto)
    except ValueError:
        raise AssertionError(f"`hyprctl -j {' '.join(orden)}` no dio JSON: {texto[:200]!r}\n"
                             f"{rompe(*rompera)}") from None


def sin_comentarios_lua(texto):
    texto = re.sub(r"--\[\[.*?\]\]", "", texto, flags=re.S)
    return "\n".join(re.sub(r"^\s*--.*$|\s--\s.*$", "", linea) for linea in texto.splitlines())


def sin_comentarios_ts(texto):
    texto = re.sub(r"/\*.*?\*/", "", texto, flags=re.S)
    return "\n".join(re.sub(r"^\s*//.*$|\s//\s.*$", "", linea) for linea in texto.splitlines())
