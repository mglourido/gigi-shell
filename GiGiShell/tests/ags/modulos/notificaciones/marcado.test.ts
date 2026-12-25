import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { aMarcadoPango, aplanarParrafos, limpiarMarcado } from "../../../../ags/modulos/notificaciones/marcado.ts"

const MODULO = new URL("../../../../ags/modulos/notificaciones/marcado.ts", import.meta.url).href

test("solo pasan las etiquetas de Pango, balanceadas", () => {
  assert.equal(aMarcadoPango("<b><i>hola</b> adiós"), "<b><i>hola</i></b> adiós")
  assert.equal(aMarcadoPango("</b>sin abrir <u>sin cerrar"), "sin abrir <u>sin cerrar</u>")
  assert.equal(aMarcadoPango('<a href="http://ejemplo.invalid/?a>b">enlace</a><img src="x.png"/>'), "<u>enlace</u>")
  assert.equal(aMarcadoPango("uno<br/>dos <span size='x'>tres</span>"), "uno\ndos tres")
})

test("lo que no es marcado se escapa y las entidades válidas se respetan", () => {
  assert.equal(aMarcadoPango("R&D: 3 < 5 > 1 &amp; &#8364; &nbsp;"), "R&amp;D: 3 &lt; 5 &gt; 1 &amp; &#8364; &amp;nbsp;")
})

test("una referencia numérica a un carácter prohibido se escapa (Pango rechazaría el cuerpo entero)", () => {
  for (const mala of ["&#0;", "&#x0;", "&#xD800;", "&#xFFFE;", "&#1114112;", "&#99999999999;"]) {
    assert.equal(aMarcadoPango(`a ${mala}`), `a &amp;${mala.slice(1)}`, mala)
  }
})

// Contrato con el Pango instalado: si una actualización se vuelve más estricta, la tarjeta sale vacía.
const hayGjs = spawnSync("gjs", ["-c", "imports.gi.Pango"]).status === 0
test("Pango acepta lo que sale, por roto que entre", { skip: !hayGjs && "sin gjs o sin Pango" }, () => {
  const rotos = [
    "<b><i>x</b></i>", "<b/>x", "<<b>>", "<a href='x>y'>z", "<b title=it's>x</b>", "a & b &#0; &#xD800; &#1114112;",
    "]]><!-- x --><?xml ?>", "&amp;#0; &#009;&#31;&#127;", "control \u0001\u001b\uD800 suelto", "<BIG><Small><tt><s>x",
    "línea\r\nlínea\u2028línea&#10;fin", "<b =\"\" >x</b >", "<", ">", "&", "</", "<b", "&#", "&#x;",
  ]
  const salidas = rotos.flatMap((t) => [aMarcadoPango(t), aplanarParrafos(aMarcadoPango(t))])
  const guion = `
    const Pango = imports.gi.Pango
    for (const s of JSON.parse(ARGV[0])) {
      try { Pango.parse_markup(s, -1, "\\0") } catch (e) { print(JSON.stringify(s) + " " + e.message) }
    }`
  assert.equal(execFileSync("gjs", ["-c", guion, JSON.stringify(salidas)], { encoding: "utf8" }), "")
})

test("un cuerpo con muchas comillas sin cerrar la etiqueta no cuelga el shell", () => {
  // En un proceso aparte: el retroceso exponencial es síncrono y no habría forma de cortarlo.
  const guion = `
    const { aMarcadoPango } = await import(${JSON.stringify(MODULO)})
    for (const t of ["<a " + '"'.repeat(80), "<a " + "'".repeat(80), "<a " + '""'.repeat(60) + " x", "<" + "a".repeat(20000)]) {
      aMarcadoPango(t)
    }`
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", guion], { timeout: 10000 })
  assert.equal(r.status, 0, "no terminó en 10 s")
})

test("el texto plano quita etiquetas sin comerse comparaciones", () => {
  assert.equal(limpiarMarcado("<b>Disco</b><br>lleno"), "Disco\nlleno")
  assert.equal(limpiarMarcado("CPU <10 % y >90 %"), "CPU <10 % y >90 %")
  assert.equal(limpiarMarcado("x <= y -> z"), "x <= y -> z")
  assert.equal(limpiarMarcado("&lt;b&gt; &amp;lt; &#39;a&#x27; &#0;"), "<b> &lt; 'a' &#0;")
})

test("aplanar deja un solo párrafo, también con separadores Unicode y entidades", () => {
  assert.equal(aplanarParrafos("a \n\n b\u2029c&#13;&#10;d&#xA;\n"), "a b c d")
})
