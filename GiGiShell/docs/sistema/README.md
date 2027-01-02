# Integración con el sistema

`system/` contiene fuentes que necesitan instalarse fuera del checkout para que las lean el kernel,
udev, logind, systemd o programas que corren como otro usuario. `install.sh` instala esos archivos
con `sudo`; no los enlaza desde la home. Los detalles de opciones y fases del instalador están en
[Instalación](../SETUP.md).

El checkout es la fuente versionada. Editar un archivo bajo `system/` no cambia lo que ya está
instalado en `/etc`, `/usr/local/bin` o `/usr/share`; vuelve a ejecutar el instalador o el paso de
preparación correspondiente para desplegarlo. Los archivos de configuración de usuario y los enlaces
XDG son otra capa: están en `~/.config` o `$XDG_CONFIG_HOME` y los administra AGS o `bin/link.sh`.

## Qué se instala y dónde está explicado

| Fuente | Destino o función | Documentación de uso y mantenimiento |
|---|---|---|
| `system/ananicy/gigishell-ags.rules` | Regla de Ananicy para dar prioridad al panel cuando se activa la opción. | [Prioridad del panel](ananicy.md) |
| `system/teclado/` | Helper root-owned para cambiar F1–F12 en teclados atendidos por `hid_apple`. | [Teclas F1–F12](teclado.md) |
| `system/logind.conf.d/` | Cede el botón físico de encendido a Hyprland. | [Botón de encendido](../hyprland-modulos/energia/boton-encendido.md) |
| `system/modules-load.d/` | Carga `i2c-dev`, necesario para el brillo DDC de monitores externos. | [Brillo](../hyprland-modulos/energia/brillo.md) |
| `system/udev/` | Limita la escritura sucia en discos USB para que el fin de una copia coincida con los datos escritos. | [USB](../hyprland-modulos/usb/README.md) |
| `system/tlp/` | Helper root, perfiles completos y permiso acotado para los cambios de TLP. | [TLP](../hyprland-modulos/energia/tlp.md) |
| `system/hibernacion/` y `system/modprobe.d/` | Preparación de swap/resume y configuración NVIDIA para restaurar VRAM. | [Hibernación](../hyprland-modulos/energia/hibernacion.md) |
| `system/sddm/` | Plantilla del drop-in de SDDM y tema del saludador. | [Instalación](../SETUP.md), [README del tema](../../system/sddm/tema/README.md) |
| `system/camara/` | Helper root con permisos sudoers limitados para bloquear o desbloquear la cámara. | [Cámara](../hyprland-modulos/camara/README.md) |
| `system/clamav/` | Helper root y permisos para actualizar o purgar firmas. | [ClamAV](../hyprland-modulos/seguridad/clamav.md) |
| `system/guardian/` | Unidad de sistema para la protección de archivos. | [Protección de archivos](../hyprland-modulos/seguridad/guardian.md) |
| `system/limpieza/` | Helper root y permisos para las operaciones de limpieza que los necesitan. | [Almacenamiento y limpieza](../hyprland-modulos/almacenamiento/README.md) |

## Límites de privilegios

Las reglas, unidades y helpers root se copian a destinos administrados por root. No se deben
symlinkear a archivos modificables por el usuario: un proceso privilegiado podría acabar ejecutando
código alterado desde la home. Cuando AGS necesita una operación privilegiada, llama al helper
instalado; la regla sudoers limita los comandos y argumentos permitidos. El instalador valida las
reglas nuevas con `visudo` antes de dejarlas activas.

Las reglas udev, los módulos de kernel y las opciones de logind se leen desde sus rutas de sistema
durante el arranque o al enumerar dispositivos. Por eso el instalador verifica que el servicio esté
leyendo el destino elegido y recarga el componente cuando se puede. Una opción que requiera cambio
de initramfs o reinicio lo indica en su guía específica.

## Diagnóstico

Empieza con `~/GiGiShell/bin/preflight.sh --installed` para comprobar los destinos y dependencias que
puede validar automáticamente. Después consulta la página de la integración concreta: varias
funciones siguen operativas sin su helper root, pero la opción asociada se oculta o no puede aplicar
su cambio.
