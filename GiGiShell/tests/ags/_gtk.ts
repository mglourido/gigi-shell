// Dobles de GTK, del runtime JSX y de "ags" para probar la lógica que vive en los .tsx (con _tsx.ts).
// No es un test. Los widgets son objetos que guardan lo que se les pone: nada se pinta.

/** Cualquier cosa de una librería gi que el test no simule: se puede leer, llamar y construir. */
export function universal(ruta: string): any {
  const miembros = new Map<string, any>()
  const proxy: any = new Proxy(function () {}, {
    get(destino, p) {
      if (p === Symbol.toPrimitive) return () => 0
      if (typeof p === "symbol") return Reflect.get(destino, p)
      if (p === "then") return undefined
      if (p === "prototype") return destino.prototype
      if (p === "toString") return () => ruta
      if (!miembros.has(p)) miembros.set(p, universal(`${ruta}.${p}`))
      return miembros.get(p)
    },
    set(_d, p, v) { miembros.set(String(p), v); return true },
    apply: (_d, _t, args) => widget(ruta, {}, args),
    construct: (_d, args, nuevo) =>
      widget(ruta, args[0], args, nuevo === proxy ? null : nuevo.prototype),
  })
  return proxy
}

/** Todo widget creado, en orden: para encontrar los que el código crea a mano y no devuelve. */
export const creados: any[] = []

const METODOS_SUELTOS = new Set([
  "popup", "popdown", "present", "show", "hide", "destroy", "emit", "activate", "close", "unparent",
  "reorder", "start", "stop", "cancel", "pop", "push", "select", "refresh", "launch",
])

export function widget(tipo: string, props?: any, args: unknown[] = [], prototipo: object | null = null): any {
  const hijos: any[] = []
  const clases = new Set<string>()
  const senales = new Map<string, ((...a: any[]) => any)[]>()
  const llamadas: [string, unknown[]][] = []
  const propias: Record<string, unknown> = {}
  if (props && typeof props === "object" && !Array.isArray(props)) Object.assign(propias, props)
  for (const c of [propias.css_classes, propias.cssClasses].flat()) if (typeof c === "string") clases.add(c)

  let yo: any
  const adoptar = (c: any) => { if (c && typeof c === "object") c.padre = yo }
  const soltar = (c: any) => {
    const i = hijos.indexOf(c)
    if (i >= 0) hijos.splice(i, 1)
    if (c?.padre === yo) c.padre = null
  }
  const base: any = Object.create(prototipo ?? Object.prototype)
  Object.assign(base, {
    tipo, args, props: propias, clases, senales, llamadas, padre: null,
    vivos: null as null | (() => any[]),
    append(c: any) { hijos.push(c); adoptar(c) },
    // Gtk.Grid: la posición queda en `llamadas`; el hijo, en el árbol como cualquier otro.
    attach(c: any, ...celda: unknown[]) { llamadas.push(["attach", [c, ...celda]]); base.append(c) },
    prepend(c: any) { hijos.unshift(c); adoptar(c) },
    insert_child_after(c: any, tras: any) { hijos.splice(hijos.indexOf(tras) + 1, 0, c); adoptar(c) },
    remove(c: any) { soltar(c) },
    set_child(c: any) { for (const h of [...hijos]) soltar(h); if (c) base.append(c) },
    get_child: () => yo.hijos[0] ?? null,
    get_first_child: () => yo.hijos[0] ?? null,
    get_last_child: () => yo.hijos.at(-1) ?? null,
    get_next_sibling: () => yo.padre?.hijos[yo.padre.hijos.indexOf(yo) + 1] ?? null,
    get_parent: () => yo.padre,
    get_root: () => propias.root ?? null,
    add_css_class(c: string) { clases.add(c) },
    remove_css_class(c: string) { clases.delete(c) },
    has_css_class: (c: string) => clases.has(c),
    set_css_classes(cs: string[]) { clases.clear(); for (const c of cs) clases.add(c) },
    get_css_classes: () => [...clases],
    // [mínimo, natural, líneas base]: quien coloca un desplegable a mano lo desestructura.
    measure: () => [0, 100, -1, -1],
    connect(senal: string, fn: (...a: any[]) => any) {
      if (!senales.has(senal)) senales.set(senal, [])
      senales.get(senal)!.push(fn)
      return senales.get(senal)!.length
    },
    disconnect() {},
    add_controller(c: unknown) { llamadas.push(["add_controller", [c]]) },
  })
  const porDefecto: Record<string, unknown> = {
    visible: true, mapped: false, sensitive: true, active: false, value: 0, text: "", width: 0, height: 0,
    scale_factor: 1,
  }
  yo = new Proxy(base, {
    get(destino, p) {
      if (p === "hijos") return destino.vivos ? destino.vivos() : hijos
      if (typeof p === "symbol" || p in destino) return Reflect.get(destino, p)
      if (p === "then") return undefined
      if (p in propias) return propias[p]
      if (p.startsWith("set_")) {
        return (...a: unknown[]) => { llamadas.push([p, a]); propias[p.slice(4)] = a[0] }
      }
      if (p.startsWith("get_")) {
        const nombre = p.slice(4)
        return () => nombre in propias ? propias[nombre]
          : nombre in porDefecto ? porDefecto[nombre] : universal(`${tipo}.${p}()`)
      }
      if (p in porDefecto) return porDefecto[p]
      if (p.includes("_") || METODOS_SUELTOS.has(p)) {
        return (...a: unknown[]) => { llamadas.push([p, a]) }
      }
      return undefined
    },
    set(destino, p, v) {
      if (typeof p === "symbol" || p in destino) Reflect.set(destino, p, v)
      else propias[p] = v
      return true
    },
  })
  creados.push(yo)
  return yo
}

// ── "ags": estado reactivo ──────────────────────────────────────────────────

let rastreo: Set<any> | null = null

function accesor(leer: () => any, suscribir: (fn: () => void) => () => void): any {
  // Como en gnim: `acc()` lee (y se apunta como dependencia), `acc.get()` lee sin apuntarse y
  // `acc(f)` deriva otro.
  const a: any = (f?: (v: any) => any) => {
    if (f) return createComputed(() => f(a()))
    rastreo?.add(a)
    return leer()
  }
  a.get = leer
  a.peek = leer
  a.subscribe = suscribir
  a.as = (f: (v: any) => any) => accesor(() => f(a()), suscribir)
  return a
}

let vivas = 0
/** Suscripciones sin dar de baja en todos los estados (los derivados acaban en ellos). */
export const suscripcionesVivas = () => vivas

export function createState(inicial: any): [any, (v: any) => void] {
  let valor = inicial
  const oyentes = new Set<() => void>()
  const leer = accesor(() => valor, (fn) => {
    if (!oyentes.has(fn)) vivas++
    oyentes.add(fn)
    return () => { if (oyentes.delete(fn)) vivas-- }
  })
  return [leer, (nuevo: any) => {
    const siguiente = typeof nuevo === "function" ? nuevo(valor) : nuevo
    if (Object.is(siguiente, valor)) return
    valor = siguiente
    for (const fn of [...oyentes]) fn()
  }]
}

/** Lo que `fn` lee con `acc()`: dentro de un <With> o un efecto, cada cambio lo rehace todo. */
export function dependencias(fn: () => unknown): Set<any> {
  const antes = rastreo
  const vistas = new Set<any>()
  rastreo = vistas
  try { fn() } finally { rastreo = antes }
  return vistas
}

export function createComputed(a: any, b?: (...v: any[]) => any): any {
  const leer = Array.isArray(a) ? () => b!(...a.map((d: any) => d())) : a
  return accesor(leer, (fn) => {
    const deps: any[] = Array.isArray(a) ? a : [...dependencias(a)]
    const bajas = deps.map((d) => d.subscribe(fn))
    return () => { for (const baja of bajas) baja() }
  })
}

const camello = (s: string) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase())

export function createBinding(objeto: any, ...ruta: string[]): any {
  const leer = () => ruta.reduce((o, p) => o == null ? o : o[camello(p)] ?? o[p], objeto)
  return accesor(leer, (fn) => {
    const id = objeto?.connect?.(`notify::${ruta[0]}`, fn)
    return () => objeto?.disconnect?.(id)
  })
}

export const limpiezas: (() => void)[] = []
export const onCleanup = (fn: () => void) => { limpiezas.push(fn) }
export const createRoot = (fn: (soltar: () => void) => unknown) => fn(() => {})
export function createEffect(fn: () => void) {
  // Como en gnim, el efecto muere con su ámbito: la baja queda en `limpiezas`.
  const bajas = [...dependencias(fn)].map((d) => d.subscribe(fn))
  limpiezas.push(() => { for (const baja of bajas) baja() })
}

/** `<For>`: los hijos se calculan al mirar, así que siguen al estado; se reutilizan por elemento. */
export function For({ each, children }: any): any {
  const hechos = new Map<unknown, any>()
  const w = widget("For")
  w.lista = each
  w.vivos = () => (each() ?? []).map((elemento: unknown, i: number) => {
    if (!hechos.has(elemento)) hechos.set(elemento, children(elemento, createState(i)[0]))
    return hechos.get(elemento)
  })
  return w
}

const listasDe = (w: any): any[] => [...(w?.lista ? [w.lista] : []), ...(w?.hijos ?? []).flatMap(listasDe)]

/**
 * `<With>`: construir leyendo con `acc()` lo ataría a ese estado (se reharía en cada cambio): es un error.
 * También lo es retirar una rama con un `<For>` cuya lista cambió a la vez y no está vacía: gnim avisa a ese
 * `<For>` ya desechado y crea filas que nadie limpia.
 */
export function With({ value, children }: any): any {
  let de: unknown
  let hecho: any[] | null = null
  let listas: { lista: any; antes: any[] }[] = []
  const w = widget("With")
  w.vivos = () => {
    const v = value()
    if (hecho === null || !Object.is(v, de)) {
      for (const { lista, antes } of listas) {
        const ahora = lista() ?? []
        if (ahora.length && (ahora.length !== antes.length || ahora.some((e: unknown, i: number) => e !== antes[i]))) {
          throw new Error("un <For> dentro de un <With> que se retira debe quedarse con la lista vacía")
        }
      }
      de = v
      const leidas = dependencias(() => { hecho = aplanar(children(v)) })
      if (leidas.size) throw new Error("un hijo de <With> lee estado con `acc()` al construirse: usa `acc.get()`")
    }
    listas = hecho!.flatMap(listasDe).map((lista: any) => ({ lista, antes: lista() ?? [] }))
    return hecho
  }
  return w
}

export const ags = {
  createState, createComputed, createMemo: createComputed, createBinding, createEffect, createRoot,
  onCleanup, onMount: (fn: () => void) => fn(), For, With,
  // `new Accessor(leer, suscribir)`: el constructor devuelve el accessor, no la instancia.
  Accessor: class {
    constructor(leer: () => any, suscribir: (fn: () => void) => () => void) { return accesor(leer, suscribir) }
  },
}

// ── JSX ─────────────────────────────────────────────────────────────────────

const Fragment = Symbol("Fragment")

function aplanar(hijos: unknown): any[] {
  if (Array.isArray(hijos)) return hijos.flatMap(aplanar)
  return hijos === null || hijos === undefined || hijos === false || hijos === true || hijos === "" ? [] : [hijos]
}

/** Un componente que no se prueba: guarda sus props y deja sus hijos dentro del árbol. */
export function componenteVacio(tipo: string) {
  return (props: any = {}) => {
    const w = widget(tipo)
    if (typeof props !== "object") return w
    for (const [k, v] of Object.entries(props)) {
      if (k === "children" && typeof v !== "function") for (const h of aplanar(v)) w.append(h)
      else w.props[k] = v
    }
    return w
  }
}

function jsx(etiqueta: any, props: any = {}): any {
  if (etiqueta === Fragment) return aplanar(props.children)
  // Un componente propio es una función normal; una clase de una librería simulada, un universal.
  const clase = typeof etiqueta === "function" && etiqueta.toString().includes(".")
    && !etiqueta.toString().includes("{")
  if (typeof etiqueta === "function" && !clase) return etiqueta(props)
  const w = widget(typeof etiqueta === "string" ? etiqueta : etiqueta.toString())
  for (const [k, v] of Object.entries(props)) {
    if (k === "$") continue
    if (k === "children") for (const h of aplanar(v)) w.append(h)
    else w.props[k] = v
    if ((k === "class" || k === "cssClasses") && typeof v !== "function") {
      for (const c of aplanar(v).flatMap((t: string) => t.split(" "))) w.clases.add(c)
    }
  }
  props.$?.(w)
  return w
}

export const jsxRuntime = { jsx, jsxs: jsx, Fragment }

// ── Mirar y manejar el árbol ────────────────────────────────────────────────

/** El valor de una prop, resuelto si es reactiva. */
export const valor = (v: any): any => typeof v === "function" && typeof v.subscribe === "function" ? v() : v

export const prop = (w: any, nombre: string) => valor(w.props[nombre])

/** El nodo y todos sus descendientes; con `soloVisibles`, sin las ramas con `visible` a falso. */
export function arbol(nodo: any, soloVisibles = false): any[] {
  if (Array.isArray(nodo)) return nodo.flatMap((n) => arbol(n, soloVisibles))
  if (!nodo || typeof nodo !== "object" || !nodo.props) return nodo === undefined || nodo === null ? [] : [nodo]
  if (soloVisibles && valor(nodo.props.visible) === false) return []
  return [nodo, ...arbol(nodo.hijos, soloVisibles)]
}

/** Todos los textos que se leerían: etiquetas y texto suelto, ya resueltos. */
export function textos(nodo: any, soloVisibles = true): string[] {
  return arbol(nodo, soloVisibles).flatMap((n) => {
    const v = n?.props ? prop(n, "label") : valor(n)
    return typeof v === "string" || typeof v === "number" ? [String(v)] : []
  })
}

export const tiene = (w: any, clase: string) => {
  const dinamicas = [prop(w, "class"), prop(w, "cssClasses")].flat()
  return w.clases.has(clase) || dinamicas.some((c) => typeof c === "string" && c.split(" ").includes(clase))
}

export const porClase = (nodo: any, clase: string) => arbol(nodo).filter((n) => n?.props && tiene(n, clase))

/** Lo que haría un clic: `onClicked` de JSX o las señales "clicked" conectadas a mano. */
export function pulsar(w: any): unknown {
  if (w.props.onClicked) return w.props.onClicked(w)
  const conectadas = w.senales.get("clicked")
  if (!conectadas) throw new Error(`${w.tipo} no se puede pulsar`)
  return conectadas.map((fn: any) => fn(w))[0]
}

export function emitir(w: any, senal: string, ...args: unknown[]): unknown[] {
  return (w.senales.get(senal) ?? []).map((fn: any) => fn(w, ...args))
}
