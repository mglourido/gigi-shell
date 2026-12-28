# Antes del push

Trabaja desde el directorio personal de una instalación de desarrollo de GiGiShell. Ejecuta las pruebas con el runner del proyecto:

```bash
cd ~
GiGiShell/tests/ejecutar.sh
```

- Si cambias un binario Rust, ejecuta también `GiGiShell/tests/ejecutar.sh --rust` o `cargo test --locked` desde el crate. Desde ese mismo crate, `cargo clippy --locked --all-targets` revisa el código y `cargo fmt -- --check` muestra el formato pendiente.
- Si cambias la interfaz, comprueba el comportamiento en GiGiShell sobre Hyprland. Para cambios de instalación, ejecuta `GiGiShell/bin/preflight.sh --installed`.
- El runner ejecuta las pruebas TypeScript con `node --test` (Node 22.18 o posterior). Revisa las pruebas marcadas como `OMITIDO` y repite las que apliquen con sus dependencias disponibles.
- Revisa `gigishell status --short`, `gigishell diff` y `gigishell diff --cached`. Comprueba que el commit incluya los archivos previstos, y ejecuta `gigishell diff --cached --check` con los archivos preparados.
- Ejecuta el push con `gigishell push`. El hook del proyecto valida los archivos. Si el hook optimiza un recurso y detiene el push, revisa y guarda el cambio en un commit antes de reintentar.

Consulta [Desarrollo](.github/DEVELOPMENT.md) para ver cómo se instala y qué comprueba el hook.
