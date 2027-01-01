#!/usr/bin/env python3
"""Abre el selector de apps de Rofi y delega el anclaje en lanzar-anclado.py."""

import os
import shlex
import subprocess

SCRIPTS = os.path.dirname(os.path.abspath(__file__))
LANZADOR = os.path.join(SCRIPTS, "lanzar-anclado.py")
CONTROL = os.path.join(SCRIPTS, "rofi-control.sh")


def main():
    if subprocess.run([CONTROL, "alternar", "apps"]).returncode == 0:
        return
    if subprocess.run([CONTROL, "relevar"]).returncode != 0:
        return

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
    subprocess.run([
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


if __name__ == "__main__":
    main()
