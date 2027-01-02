# Prioridad del panel con Ananicy

La opción «Dar prioridad al panel con la CPU saturada» instala `ananicy-cpp` si falta y habilita su
servicio. Ananicy aplica `nice -6` a los procesos del panel mediante
`/etc/ananicy.d/gigishell-ags.rules`. El instalador conserva la elección en
`$XDG_CONFIG_HOME/gigishell/ananicy-ags` (por defecto `~/.config/gigishell/ananicy-ags`). El flujo
de instalación y la forma de desactivarla están en [SETUP](../SETUP.md).

La regla usa el nombre de proceso `gjs` (`argv[0]`). `ags/scripts/arrancar.sh` añade al `PATH` el
wrapper `ags/scripts/ananicy/gjs` solo cuando la preferencia está en `si` y la regla está instalada;
si uno de esos nombres cambia, Ananicy deja de encontrar el panel. El helper `prioridadNormal()`
compensa el `nice` heredado al lanzar trabajos que deben conservar prioridad normal.

La fuente de la regla es `system/ananicy/gigishell-ags.rules`; el instalador la copia a
`/etc/ananicy.d/` y recarga o inicia `ananicy-cpp.service`. Tras editar la regla o corregir una
instalación, vuelve a ejecutar `install.sh` y comprueba el estado de `ananicy-cpp.service` y la
presencia de la regla. No edites la copia de `/etc` como fuente de mantenimiento.
