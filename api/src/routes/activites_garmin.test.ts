// Tests HTTP de la liste des activités Garmin du jour d'une séance, proposées
// pour la lier quand on la marque terminée.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'training-activites-'))
const KEY = 'test-internal-key'

const ACTIVITES = [
  { activity_id: '111', name: 'Footing', start_time_local: '2026-12-06 06:10:00', duration_s: 3000, distance_km: 8.1, type: 'running' },
  { activity_id: '222', name: 'Vélo', start_time_local: '2026-12-06 17:00:00', duration_s: 1800, distance_km: 12, type: 'cycling' },
]
const gateway = { status: 200, urls: [] as string[] }
const gatewayServer = createServer((req, res) => {
  gateway.urls.push(req.url ?? '')
  res.statusCode = gateway.status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(gateway.status === 200 ? { date: '2026-12-06', activities: ACTIVITES } : { error: 'Garmin token endpoint failed (HTTP 500)' }))
}).listen(0)
await new Promise(r => gatewayServer.once('listening', r))
process.env.GARMIN_BASE_URL = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}`
process.env.GARMIN_API_KEY = 'rest-key'

const { createApp } = await import('../app.js')
const { default: db } = await import('../db.js')

let server: Server
let base: string
before(async () => {
  server = createApp({ apiPassword: 'pw', jwtSecret: 'secret', internalApiKey: KEY }).listen(0)
  await new Promise(r => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => { server.close(); gatewayServer.close() })

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Internal-Key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

function inserer(id: string, nom: string, garmin: string | null) {
  db.prepare(`INSERT INTO seances (id, nom, date, type, etat, garmin_activity_id, created_at, updated_at)
              VALUES (?, ?, '2026-12-06', 'endurance', 'terminee', ?, 'x', 'x')`).run(id, nom, garmin)
}

test('liste les activités Garmin de la date de la séance', async () => {
  inserer('s1', 'Reprise', null)
  gateway.status = 200
  gateway.urls = []
  const { status, json } = await call('GET', '/api/seances/s1/activites-garmin')
  assert.equal(status, 200)
  assert.deepEqual(gateway.urls, ['/api/v1/activities?date=2026-12-06'])
  assert.deepEqual(json.data.map((a: { activity_id: string }) => a.activity_id), ['111', '222'])
  assert.equal(json.data[0].name, 'Footing')
  assert.equal(json.data[0].seance_liee, null)
})

test('signale une activité déjà liée à une autre séance', async () => {
  inserer('s2', 'Vélo du soir', '222')
  gateway.status = 200
  const { json } = await call('GET', '/api/seances/s1/activites-garmin')
  assert.deepEqual(json.data[1].seance_liee, { id: 's2', nom: 'Vélo du soir' })
})

test('séance inconnue → 404 sans appel à la passerelle', async () => {
  gateway.urls = []
  const { status } = await call('GET', '/api/seances/inconnue/activites-garmin')
  assert.equal(status, 404)
  assert.deepEqual(gateway.urls, [])
})

test('erreur de la passerelle → 502 avec le message', async () => {
  gateway.status = 502
  const { status, json } = await call('GET', '/api/seances/s1/activites-garmin')
  assert.equal(status, 502)
  assert.match(json.error, /HTTP 502/)
})
