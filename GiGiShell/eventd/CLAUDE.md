# CLAUDE.md — eventd

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`eventd/` (daemon Rust `gigishell-eventd`: el monitor de eventos de seguridad —journal, archivos
críticos, unidades, SMART y Descargas—. Lo lanza `hypr/gigishell/autostart.lua` desde
`~/.local/bin`; la instancia nueva retira a la anterior. Si el trabajador se cae 5 veces
en 10 minutos, el supervisor avisa en crítico y se detiene: no hay respaldo. Plan y estado en
[`docs/rust-migracion.md`](docs/rust-migracion.md), que explica también por qué eventd y guardian
compilan en `~/.cache/gigishell/cargo/<crate>` y no en `target/` — un crate nuevo necesita su
`.cargo/config.toml` o vuelve a llenar el repo de compilados sin avisar).
