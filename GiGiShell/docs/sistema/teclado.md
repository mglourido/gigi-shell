# Teclas F1–F12 en teclados `hid_apple`

En Ajustes > Dispositivos > Teclado, «F1–F12 como teclas de función» cambia qué envía la fila
superior en teclados que el kernel maneja con `hid_apple`, incluidos algunos teclados SONiX que se
identifican como Apple. En modo estándar, F1–F12 envían las teclas de función y `Fn` más F envía las
funciones multimedia; en modo multimedia se recupera el comportamiento normal del driver. Los
teclados que no usan `hid_apple` no muestran esta opción.

AGS consulta el estado y solicita los cambios a
`/usr/local/bin/gigishell-teclado-fn`. `install.sh` instala ese helper como root y limita sudoers a
los verbos `estandar` y `multimedia`; la consulta `status` no necesita privilegios. El cambio se
aplica al parámetro del kernel en vivo y queda persistido en dos archivos:

- `/etc/modprobe.d/gigishell-teclado-fn.conf` configura cargas futuras del módulo.
- `/etc/tmpfiles.d/gigishell-teclado-fn.conf` escribe el parámetro en sysfs durante el arranque,
  incluso si `hid_apple` ya se cargó desde el initramfs.

Para volver al modo multimedia desde la interfaz, apaga la opción. El helper retira ambos archivos y
restaura `fnmode=3` en el módulo activo. Si la interfaz o el helper faltan, se puede comprobar el
parámetro en `/sys/module/hid_apple/parameters/fnmode`; el código fuente del helper está en
`system/teclado/gigishell-teclado-fn.sh`.
