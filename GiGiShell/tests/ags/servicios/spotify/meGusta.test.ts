import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { createState, onCleanup } from "../../_gtk.ts"
import { desmontar } from "../../modulos/_dobles.ts"
import { simular, turno } from "../energia/_falsos.ts"
import type { LikeState } from "../../../../ags/servicios/spotify/SpotifyService.ts"

const idA = "A".repeat(22)
const idB = "B".repeat(22)
const pista = (id: string, esSpotify = true) => ({
  trackIdCrudo: `spotify:track:${id}`, esSpotify, esAnuncio: false,
})

const [spotifyVinculado, vincular] = createState(false)
const lecturas: { id: string, resolver: (estado: LikeState) => void }[] = []
const escrituras: { id: string, marcado: boolean, resolver: (ok: boolean) => void }[] = []
simular({
  ags: { createState, onCleanup },
  "./vinculacion": { spotifyVinculado },
  "./SpotifyService": {
    isLiked: (id: string) => new Promise<LikeState>((resolver) => lecturas.push({ id, resolver })),
    setLiked: (id: string, marcado: boolean) => new Promise<boolean>((resolver) => {
      escrituras.push({ id, marcado, resolver })
    }),
  },
})
const { usarMeGustaSpotify } = await import("../../../../ags/servicios/spotify/meGusta.ts")
afterEach(() => {
  desmontar()
  vincular(false)
  lecturas.length = 0
  escrituras.length = 0
})

test("solo una pista de Spotify con cuenta vinculada consulta la biblioteca", async () => {
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  assert.equal(meGusta.visible.get(), false)
  assert.equal(lecturas.length, 0)
  meGusta.actualizar(pista(idA, false))
  vincular(true)
  assert.equal(meGusta.visible.get(), false)
  assert.equal(lecturas.length, 0)
  meGusta.actualizar({ ...pista(idA), esAnuncio: true })
  assert.equal(lecturas.length, 0)
  meGusta.actualizar(pista(idA))
  meGusta.actualizar(pista(idA))
  assert.deepEqual(lecturas.map((l) => l.id), [idA])
  lecturas[0].resolver("denied")
  await turno()
  assert.equal(meGusta.visible.get(), false)
  meGusta.actualizar(pista(idB))
  assert.equal(lecturas.length, 1)
  vincular(false)
  vincular(true)
  assert.equal(meGusta.visible.get(), true)
  assert.equal(lecturas[1].id, idB)
})

test("una lectura o escritura pendiente queda asociada a la selección que la inició", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  const intento = meGusta.alternar()
  assert.equal(escrituras[0].id, idA)
  assert.equal(escrituras[0].marcado, true)
  meGusta.actualizar(pista(idB))
  lecturas[1].resolver("liked")
  await turno()
  lecturas[0].resolver("denied")
  escrituras[0].resolver(false)
  await intento
  assert.equal(meGusta.visible.get(), true)
  assert.equal(meGusta.marcado.get(), true)

  const quitar = meGusta.alternar()
  assert.equal(meGusta.marcado.get(), false)
  escrituras[1].resolver(false)
  await quitar
  assert.equal(meGusta.marcado.get(), true)
})

test("si falla el guardado, el corazón vuelve a lo que respondió Spotify durante el guardado", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  const intento = meGusta.alternar()
  lecturas[0].resolver("liked")
  await turno()
  escrituras[0].resolver(false)
  await intento
  assert.equal(meGusta.marcado.get(), true)
})

test("si falla el guardado antes de que responda la consulta, el corazón muestra su respuesta", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  const intento = meGusta.alternar()
  escrituras[0].resolver(false)
  await intento
  assert.equal(meGusta.marcado.get(), false)
  lecturas[0].resolver("liked")
  await turno()
  assert.equal(meGusta.marcado.get(), true)
})

test("una consulta atrasada no pisa un guardado ya confirmado", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  const intento = meGusta.alternar()
  escrituras[0].resolver(true)
  await intento
  lecturas[0].resolver("unliked")
  await turno()
  assert.equal(meGusta.marcado.get(), true)

  const quitar = meGusta.alternar()
  escrituras[1].resolver(false)
  await quitar
  assert.equal(meGusta.marcado.get(), true)
})

for (const antes of ["la consulta", "el guardado"]) {
  test(`si fallan la consulta y el guardado, el corazón se oculta hasta la siguiente pista (falla antes ${antes})`, async () => {
    vincular(true)
    const meGusta = usarMeGustaSpotify()
    meGusta.actualizar(pista(idA))
    const intento = meGusta.alternar()
    const fallos = [() => lecturas[0].resolver("unavailable"), () => escrituras[0].resolver(false)]
    if (antes === "el guardado") fallos.reverse()
    fallos[0]()
    await turno()
    assert.equal(meGusta.visible.get(), true)
    fallos[1]()
    await intento
    await turno()
    assert.equal(meGusta.visible.get(), false)

    meGusta.actualizar(pista(idB))
    assert.equal(meGusta.visible.get(), true)
  })
}

test("si la consulta falla pero el guardado se confirma, el corazón sigue visible", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  const intento = meGusta.alternar()
  lecturas[0].resolver("unavailable")
  await turno()
  escrituras[0].resolver(true)
  await intento
  assert.equal(meGusta.visible.get(), true)
  assert.equal(meGusta.marcado.get(), true)
})

test("si la consulta falla sin haber pulsado, el corazón se oculta hasta la siguiente pista", async () => {
  vincular(true)
  const meGusta = usarMeGustaSpotify()
  meGusta.actualizar(pista(idA))
  lecturas[0].resolver("unavailable")
  await turno()
  assert.equal(meGusta.visible.get(), false)
  meGusta.actualizar(pista(idB))
  assert.equal(meGusta.visible.get(), true)
})
