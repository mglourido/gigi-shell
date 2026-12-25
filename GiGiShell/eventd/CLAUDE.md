# CLAUDE.md — eventd

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`eventd/` (daemon Rust `gigishell-eventd`: el monitor de eventos de seguridad —journal, archivos
críticos, unidades, SMART y Descargas—. Lo lanza `hypr/gigishell/autostart.lua` desde
`~/.local/bin`; la instancia nueva retira a la anterior. Si el trabajador se cae 5 veces
en 10 minutos, el supervisor avisa en crítico y se detiene: no hay respaldo).

Cómo se compila, y qué necesita un crate nuevo, en [`bin/CLAUDE.md`](../bin/CLAUDE.md) § «Binarios Rust».

## Diseño

- **Sin tokio: un hilo por fuente.** Journal en el principal (`sd_journal_wait`), inotify en otro
  (`poll(2)` con el plazo de su ventana de agrupación), unidades y SMART en otros dos (`sleep` entre
  pasadas). Los sondeos llaman a programas que pueden tardar segundos (`smartctl` despierta discos) y
  en un solo bucle retrasarían los avisos del journal.
- **Dependencias mínimas:** `libc`, `serde_json` y `zip` (para analizar los ZIP grandes por
  partes). sd-journal va por FFI directa y `build.rs` enlaza `libsystemd`.
- **Contrato:** avisos con id `x-gigishell-event` por `notify-send`, y las claves de `security.json`
  (releídas en caliente). **No depende de AGS**: la vigilancia tiene que sobrevivir a su caída.
- **Supervisor y trabajador:** son dos procesos. El supervisor relanza al trabajador si se cae (y
  avisa); tras 5 caídas en 10 min avisa en crítico y se detiene.
- **Una sola instancia, y la nueva gana** (`flock` en `$XDG_RUNTIME_DIR/gigishell-eventd.pid`):
  relanzar es volver a ejecutarlo, así que `hyprctl reload full-reset` no lo duplica.

## Sin probar en vivo

- Los botones de los avisos («Lanzar aislado», «Escanear igualmente», «Actualizar firmas»): en modo
  simulado solo se imprimen. El camino es `notify-send --wait -A`.
- Las reglas de kernel de eventd se probaron con líneas sintéticas (`--stdin` y `cargo test`) y las de
  sistema, además, en vivo con `logger -t sudo …`. Un evento real de kernel (OOM, E/S) solo se verá
  cuando ocurra.

Todo `notify-send` con nombres de archivo lleva `--` antes del título (`textos()` en `notif.rs`): un nombre que empiece
por `-` se leía como opción y no salía el aviso.
