## Change

Describe the visible result and the reason for it.

## Validation

Check what applies and note anything you could not test.

- [ ] `GiGiShell/bin/preflight.sh` (run it before opening the PR)
- [ ] `GiGiShell/bin/preflight.sh --installed` if the installation, symlinks or dependencies change
- [ ] `node --test <path>/<file>.test.ts` if pure TypeScript logic changes
- [ ] `python3 hypr/scripts/<file>.test.py` if a Hyprland script that has a test changes
- [ ] `cargo test` in the crate (or its `instalar.sh`) if a Rust binary changes
- [ ] `ags bundle app.ts /tmp/gigishell.js` from `GiGiShell/ags/` if TS, TSX or the `textos/` JSON files change
- [ ] Tested with `ags quit` and then `ags run ~/.config/ags/app.ts` if the interface changes
- [ ] Tested with `hyprctl reload` if Hyprland changes (`hyprctl reload full-reset` if it touches `autostart.lua`)
- [ ] The push passes the pre-push hook (`GiGiShell/bin/verify-files.sh`): no tracked tests or binaries

## Review

- [ ] Documentation updated in the same change: the zone's `CLAUDE.md`, `docs/caracteristicas.md` if a feature is added or removed, and `install.sh`, `bin/link.sh` and `docs/SETUP.md` if dependencies or paths change
- [ ] No personal data or secrets (name, email, tokens, paths containing the username)
- [ ] New files are added with `gigishell add`

## Screenshots or recording

If the interface changes, attach screenshots or a recording.

## Hardware

State the GPU profile and any specific setting used to test it.
