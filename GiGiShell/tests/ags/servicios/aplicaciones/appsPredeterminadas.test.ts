// Apps predeterminadas: el índice de tipos sale de los `globs2` de shared-mime-info y las
// asociaciones van por Gio. Todo con un sistema de ficheros y un catálogo de apps falsos.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, ficheros, GLib, simular, sistema, turno, vencer } from "../energia/_falsos.ts"

interface Datos { visible?: boolean; tipos?: string[]; cat?: string; cmd?: string; claves?: Record<string, string> }
const hechos: string[] = []
function app(id: string, nombre: string, d: Datos = {}) {
  const tipos = d.tipos ?? []
  return {
    tipos,
    get_id: () => id,
    get_name: () => nombre,
    get_display_name: () => nombre,
    get_icon: () => null,
    should_show: () => d.visible ?? true,
    get_categories: () => d.cat ?? "",
    get_commandline: () => d.cmd ?? id.replace(".desktop", ""),
    get_string: (k: string) => d.claves?.[k] ?? null,
    set_as_default_for_type: (m: string) => hechos.push(`defecto ${id} ${m}`),
    add_supports_type: (m: string) => hechos.push(`anadir ${id} ${m}`),
    remove_supports_type: (m: string) => hechos.push(`quitar ${id} ${m}`),
  }
}

let instaladas: ReturnType<typeof app>[] = []
let porDefecto: ReturnType<typeof app> | null = null
const json: Record<string, unknown>[] = []
let fallaArranqueKde = false

simular({
  "gi://GLib": {
    default: {
      ...GLib,
      get_user_data_dir: () => "/falso/datos",
      get_system_data_dirs: () => ["/falso/share", "/falso/sin-mime"],
      file_test: (r: string) => ficheros.has(r),
      shell_parse_argv: (s: string) => [true, s.split(" ")],
    },
  },
  "gi://Gio": {
    default: {
      content_type_get_description: (m: string) => ({ "text/markdown": "Markdown", "text/x-mdx": "Markdown MDX" })[m] ?? "",
      AppInfo: {
        get_all: () => instaladas,
        get_all_for_type: (m: string) => instaladas.filter((a) => a.tipos.includes(m)),
        get_default_for_type: () => porDefecto,
      },
    },
  },
  "ags/process": {
    execAsync: (argv: string[]) => {
      if (fallaArranqueKde && argv[0] === "kwriteconfig6") throw new Error("binario ausente")
      return execAsync(argv)
    },
  },
  "../almacenamiento/json": {
    rutaConfig: (n: string) => `/falso/config/gigishell/${n}`,
    cargarJson: () => ({}),
    saveJsonAsync: (_r: string, d: Record<string, unknown>) => json.push(d),
  },
})
const p = await import("../../../../ags/servicios/aplicaciones/appsPredeterminadas.ts")
const cat = (id: string) => p.CATEGORIAS.find((c) => c.id === id)!

beforeEach(() => { hechos.length = 0; porDefecto = null; ejecutados.length = 0; sistema.programas = new Set() })

test("globs2: se juntan los directorios, se ignora lo que no es extensión y la exacta va primero", () => {
  ficheros.set("/falso/share/mime/globs2", [
    "# comentario", "50:text/x-mdx:*.mdx", "50:text/markdown:*.markdown", "50:text/markdown:*.MD:cs",
    "50:text/x-readme:README*", "50:text/x-raro:*.[0-9]", "linea rota", "",
  ].join("\n"))
  ficheros.set("/falso/datos/mime/globs2", "60:text/markdown:*.md\n")
  const r = p.buscarTiposArchivo("*.md", 10)
  assert.deepEqual(r.map((t) => t.mime), ["text/markdown", "text/x-mdx"])
  assert.deepEqual(r[0].extensiones, ["md", "markdown"])
  assert.equal(p.buscarTiposArchivo(" .MDX ", 10)[0].mime, "text/x-mdx")
  assert.equal(p.buscarTiposArchivo("readme", 10).length, 0)
  assert.equal(p.buscarTiposArchivo("  ", 10).length, 0)
  assert.equal(p.buscarTiposArchivo("markdown", 1).length, 1)
})

test("una app oculta solo entra si es el ayudante de una visible que no anuncia el tipo", () => {
  instaladas = [
    app("okular.desktop", "Okular"),
    app("okular_pdf.desktop", "Okular", { visible: false, tipos: ["application/pdf"] }),
    app("ayudante.desktop", "Sin app", { visible: false, tipos: ["application/pdf"] }),
    app("z.desktop", "Zathura", { tipos: ["application/pdf"] }),
  ]
  assert.deepEqual(p.candidatasCategoria(cat("pdf")).map((c) => c.id), ["okular_pdf.desktop", "z.desktop"])
})

test("fijar solo los tipos que la app sabe abrir; no se quita la predeterminada", () => {
  instaladas = [app("v.desktop", "Visor", { tipos: ["image/png", "image/webp"] })]
  sistema.programas.add("kbuildsycoca6")
  assert.equal(p.fijarCategoria(cat("imagenes"), "v.desktop"), true)
  assert.deepEqual(hechos, ["defecto v.desktop image/png", "defecto v.desktop image/webp"])
  assert.equal(p.fijarCategoria(cat("imagenes"), "otra.desktop"), false)
  porDefecto = instaladas[0]
  assert.equal(p.quitarDeCategoria(cat("imagenes"), "v.desktop"), false)
  assert.equal(p.anadirACategoria(cat("pdf"), "v.desktop"), true)
  assert.equal(p.anadirACategoria(cat("pdf"), "otra.desktop"), false)
  // Varios cambios seguidos, una sola reconstrucción de la caché de KDE.
  vencer()
  assert.deepEqual(ejecutados, [["kbuildsycoca6"]])
})

test("terminal: kitty de reserva, argumentos de su .desktop y persistencia al elegir", () => {
  instaladas = [
    app("alfa.desktop", "Alfa", { cat: "System;TerminalEmulator;", cmd: "alfa %F", claves: { "X-TerminalArgExec": "--", "X-TerminalArgHold": "--hold" } }),
    app("kitty.desktop", "kitty", { cat: "System;TerminalEmulator;" }),
    app("editor.desktop", "Editor", { cat: "Utility;" }),
  ]
  assert.deepEqual(p.candidatasTerminal().map((c) => c.id), ["alfa.desktop", "kitty.desktop"])
  assert.equal(p.actualTerminal()!.id, "kitty.desktop")
  assert.equal(p.lanzadorTerminal(), null, "sin el binario en el PATH")
  sistema.programas = new Set(["kitty", "alfa"])
  assert.deepEqual(p.lanzadorTerminal(), { argv: ["kitty"], argExec: "-e", argHold: "" })

  ficheros.set("/falso/config/xdg-terminals.list", "kitty.desktop\n\nalfa.desktop\n")
  assert.equal(p.fijarTerminal("editor.desktop"), false)
  assert.equal(p.fijarTerminal("alfa.desktop"), true)
  assert.deepEqual(p.lanzadorTerminal(), { argv: ["alfa"], argExec: "--", argHold: "--hold" })
  assert.deepEqual(json.at(-1), { version: 1, terminal: { id: "alfa.desktop", comando: "alfa" } })
  assert.equal(ficheros.get("/falso/config/xdg-terminals.list"), "alfa.desktop\nkitty.desktop\n")
  assert.deepEqual(ejecutados, [], "la selección funciona sin herramientas KDE")
})

test("KDE recibe las dos claves y su fallo al arrancar no impide elegir el terminal", async () => {
  instaladas = [app("terminal.desktop", "Terminal", { cat: "TerminalEmulator;", cmd: "terminal --perfil" })]
  sistema.programas.add("kwriteconfig6")
  assert.equal(p.fijarTerminal("terminal.desktop"), true)
  await turno()
  const base = ["kwriteconfig6", "--file", "kdeglobals", "--group", "General", "--key"]
  assert.deepEqual(ejecutados, [
    [...base, "TerminalApplication", "terminal --perfil"],
    [...base, "TerminalService", "terminal.desktop"],
  ])
  const logs: unknown[][] = []
  const registrar = console.error
  console.error = (...args) => { logs.push(args) }
  fallaArranqueKde = true
  try {
    assert.equal(p.fijarTerminal("terminal.desktop"), true)
    assert.deepEqual(json.at(-1), {
      version: 1, terminal: { id: "terminal.desktop", comando: "terminal --perfil" },
    })
    assert.match(String(logs[0]?.[0]), /kwriteconfig6 falló/)
  } finally {
    fallaArranqueKde = false
    console.error = registrar
  }
})

test("lo actual de una categoría es lo que diga Gio, y un tipo suelto es su propia categoría", () => {
  assert.equal(p.actualCategoria(cat("pdf")), null)
  porDefecto = app("z.desktop", "Zathura", { tipos: ["application/pdf"] })
  assert.equal(p.actualCategoria(cat("pdf"))!.id, "z.desktop")
  const suelta = p.categoriaDeTipo("text/x-raro")
  assert.deepEqual([suelta.id, suelta.mimes], ["text/x-raro", ["text/x-raro"]])
  instaladas = [app("r.desktop", "Raro", { tipos: ["text/x-raro"] })]
  assert.equal(p.fijarCategoria(suelta, "r.desktop"), true)
  assert.deepEqual(hechos, ["defecto r.desktop text/x-raro"])
})
