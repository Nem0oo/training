// Vérifie le chemin réellement appelé côté API par les outils MCP, via un
// faux serveur HTTP qui enregistre chaque requête reçue.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

const requests: { method: string; url: string }[] = []
let server: Server

before(async () => {
  server = createServer((req, res) => {
    requests.push({ method: req.method!, url: req.url! })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ data: {} }))
  }).listen(0)
  await new Promise(r => server.once('listening', r))
  process.env.API_INTERNAL_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.INTERNAL_API_KEY = 'test-key'
})
after(() => { server.close() })

const tools = () => import('./tools.js')
const VALID_ID = '3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23'

for (const [name, call] of [
  ['delete_seance', (t: typeof import('./tools.js'), id: string) => t.deleteSeance(id)],
  ['update_seance', (t: typeof import('./tools.js'), id: string) => t.updateSeance(id, { nom: 'x' })],
  ['get_seance', (t: typeof import('./tools.js'), id: string) => t.getSeance(id)],
] as const) {
  test(`${name} refuse un id de type path traversal sans appeler l'API`, async () => {
    const t = await tools()
    requests.length = 0
    for (const id of ['../power-zones/abc', '%2e%2e/vma', '..', 'abc/def']) {
      await assert.rejects(() => call(t, id), /id invalide/)
    }
    assert.deepEqual(requests, [])
  })
}

test('get_seance avec un UUID valide appelle /api/seances/<id>', async () => {
  const t = await tools()
  requests.length = 0
  await t.getSeance(VALID_ID)
  assert.deepEqual(requests, [{ method: 'GET', url: `/api/seances/${VALID_ID}` }])
})

test("les outils de l'ancien moteur (zones de puissance, radars) n'existent plus", async () => {
  const t = await tools() as Record<string, unknown>
  for (const name of ['listPowerZones', 'getSeanceRadar', 'getRadarCumule']) assert.equal(t[name], undefined, name)
})

test('get_resultats_tests lit les résultats par séance ou par période', async () => {
  const t = await tools()
  requests.length = 0
  await t.getResultatsTests({ seance_id: VALID_ID })
  await t.getResultatsTests({ from: '2026-08-01', to: '2026-08-31' })
  assert.deepEqual(requests, [
    { method: 'GET', url: `/api/resultats?seance_id=${VALID_ID}` },
    { method: 'GET', url: '/api/resultats?from=2026-08-01&to=2026-08-31' },
  ])
  await assert.rejects(() => t.getResultatsTests({ seance_id: '../calculs' }), /id invalide/)
})

test('get_forme_du_jour lit la forme du jour de la séance', async () => {
  const t = await tools()
  requests.length = 0
  await t.getFormeDuJour(VALID_ID)
  assert.deepEqual(requests, [{ method: 'GET', url: `/api/seances/${VALID_ID}/forme` }])
  await assert.rejects(() => t.getFormeDuJour('../calculs'), /id invalide/)
})
