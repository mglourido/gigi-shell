# Development

Notes for whoever (you, on another machine) touches the repo — not configuration
for any specific subsystem, that lives in `GiGiShell/README.md` and
`GiGiShell/docs/SETUP.md`.

This file, the tests and the `gigishell` alias are only on disk after a developer install (answer yes to
"¿Vas a desarrollar GiGiShell?"). `gigishell` is git on the bare repo, so use it wherever you would use `git`.

## Tests

The TypeScript, Python and Bash tests live in `GiGiShell/tests/`, mirroring the path of the code they cover.
There is no CI, so run them yourself:

```sh
~/GiGiShell/tests/ejecutar.sh                  # all of them, Rust binaries included (compiles them); changes nothing
~/GiGiShell/tests/ejecutar.sh antivirus        # only the paths containing that text
~/GiGiShell/tests/ejecutar.sh --solo-binarios  # only the Rust binaries' tests
~/GiGiShell/tests/ejecutar.sh --sin-binarios   # everything but those
```

Rust tests live inside their crate; `tests/binarios.txt` lists the crates the runner tests. `tests/contratos/` is the exception to the mirroring: it checks,
read-only, what the shell takes for granted about the real system, so a failure after a package upgrade is
the signal it is there to give. The tests do not cover the interface or the installation: check the former
by hand and the latter with `~/GiGiShell/bin/preflight.sh --installed`.

## File verification before every `git push`

The repo ships a `pre-push` hook that runs automatically on every push and
aborts if it finds something that shouldn't be tracked.

- **`GiGiShell/bin/verify-files.sh`** — checks the *real* type of every tracked file by
  its magic bytes (`file -b`), not by extension. This is intentional: the
  ignore rules in `GiGiShell/gitignore-home` ("Seguridad" section at the top) filter by name/extension, which
  is trivial to dodge by just renaming an executable to `.txt` or `.pdf`. The
  script catches that by checking the actual content: ELF, PE32 (`.exe`),
  Mach-O, Java archive, Microsoft Cabinet, Composite Document File (OLE, the
  format used by old `.doc`/`.xls` files with macros).
- If you have **ClamAV** installed (`clamscan` on PATH), the script also runs
  every file through an actual signature scan. The script distinguishes
  `clamscan`'s exit code: `1` (genuinely infected) blocks the push; any other
  error code (e.g. `2`, "no supported database files found" because
  `freshclam` hasn't been run) just warns and lets it through — a half-configured
  install isn't a security finding. If `clamscan` isn't on PATH at all, same
  treatment: warn and continue, don't block on its absence.
- It also **rejects test files outside `GiGiShell/tests/`** (the folder is optional at install time)
  and **losslessly optimizes changed wallpaper and fastfetch PNGs** with `oxipng` and the `.oga` sounds in `audio/` with
  `flac --ogg --best`: if it changed any, the push
  stops so the result can go into a commit.
- **`GiGiShell/.githooks/pre-push`** is the hook itself; it just invokes
  that script with no arguments (checks all of `git ls-files`, not
  just the push diff).

### How it gets activated (and why you don't need to install it by hand)

Hooks in the repo's own `hooks/` folder don't travel with the repo — that's why they're
versioned under `GiGiShell/.githooks/` and activated by pointing `core.hooksPath` there.
That setting is local to each clone, so `GiGiShell/bin/link.sh` reapplies it
every time it runs (the installer runs it) — it's not a separate manual step.

If you ever need to do it by hand:

```sh
gigishell config core.hooksPath ~/GiGiShell/.githooks
```

### Manual usage

The script calls plain `git`, so outside the hook you have to tell it where the bare repo is:

```sh
cd ~
export GIT_DIR=~/.local/share/gigishell/repo.git GIT_WORK_TREE=~
GiGiShell/bin/verify-files.sh              # checks all tracked files
GiGiShell/bin/verify-files.sh file.ext     # checks only those files
unset GIT_DIR GIT_WORK_TREE
```

### If the hook blocks something you actually want to track

First confirm the file is legitimate (it's not enough that "I put it there" —
if it came from a download or from someone else, actually check it). If it's
legitimate:

```sh
gigishell add -f file.ext
```

`verify-files.sh` will keep flagging it on the next push because it only looks
at content, not whether it's already staged — that's a deliberate repeated
warning, not a bug.

In a genuine emergency (the hook fails over something unrelated to the file,
e.g. `file` isn't installed) you can skip it with `gigishell push --no-verify`, but
that also skips the file verification, so only use it knowing what you're
skipping.
