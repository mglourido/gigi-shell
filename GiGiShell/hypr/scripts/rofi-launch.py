#!/usr/bin/env python3
"""Abre el selector de apps de Rofi y delega el anclaje en lanzar-anclado.py."""

import os
import shlex
import subprocess
import sys

SCRIPTS = os.path.dirname(os.path.abspath(__file__))
LANZADOR = os.path.join(SCRIPTS, "lanzar-anclado.py")
CONTROL = os.path.join(SCRIPTS, "rofi-control.sh")


def ejecutar(argv):
    """Arranca un helper externo sin dejar una excepción sin manejar en el binding."""
    try:
        return subprocess.run(argv)
    except OSError as error:
        print(f"rofi-launch: no se pudo iniciar {argv[0]}: {error}", file=sys.stderr)
        return None


def main():
    alternar = ejecutar([CONTROL, "alternar", "apps"])
    if alternar is None:
        return 127
    if alternar.returncode == 0:
        return 0
    relevar = ejecutar([CONTROL, "relevar"])
    if relevar is None:
        return 127
    if relevar.returncode != 0:
        return 0

    # rofi sustituye {cmd} y vuelve a trocear la plantilla como un shell, así
    # que la ruta va citada. `{terminal} -e {cmd}` es la plantilla de fábrica.
    lanzar = []
    if os.access(LANZADOR, os.X_OK):
        base = f"{shlex.quote(LANZADOR)} --argv"
        lanzar = ["-run-command", f"{base} {{cmd}}",
                  "-run-shell-command", f"{base} {{terminal}} -e {{cmd}}",
                  # Desde rofi 2.1 `drun` lanza por GIO y se salta `-run-command` SIN avisar:
                  # la app se abre, pero sin anclar y sin el aviso de amenazas.
                  "-theme-str", "configuration { drun { gio-launch: false; } }"]

    # El resto del diseño está en rofi/config.rasi.
    tema_busqueda = 'entry { placeholder: "Buscar aplicaciones"; }'
    resultado = ejecutar([
        "rofi", "-show", "drun",  # rofi-control.sh identifica el lanzador por estos argumentos
        "-display-drun", "",
        "-no-drun-use-desktop-cache",
        "-kb-row-select", "Right",
        "-kb-move-char-forward", "Control+f",
        "-matching", "fuzzy",
        # Sin `exec` ni `categories`: con búsqueda difusa, una línea Exec larga cuadra con
        # casi cualquier cosa.
        "-drun-match-fields", "name,generic,keywords",
        "-sort",
        "-sorting-method", "fzf",
        # `-case-smart` distinguiría mayúsculas en cuanto la búsqueda llevara una.
        "-no-case-sensitive",
        "-theme-str", tema_busqueda,
        # Se cierra tras 5 s de inactividad (cada tecla reinicia el reloj).
        "-timeout-delay", "5",
        "-timeout-action", "kb-cancel",
        *lanzar,
    ])
    return 0 if resultado is not None else 127


if __name__ == "__main__":
    sys.exit(main())
