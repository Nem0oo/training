// Contrat REST v1 de garmin-gateway (GET /api/v1/activities/{id}/series), vérifié
// sur la sortie du vrai décodeur FIT du gateway (copie de son
// tests/fixtures/series_expected.json) : 60 enregistrements, pause de 5 s entre
// les enregistrements 29 et 30, deux tours.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SERIES_NAMES, type GarminActivity } from './client.js'

const activity = JSON.parse(readFileSync(new URL('./fixtures/gateway-series-real.json', import.meta.url), 'utf8')) as GarminActivity

test('toutes les séries typées sont présentes et alignées sur les horodatages', () => {
  const { timestamps } = activity.series
  assert.equal(timestamps.length, 60)
  for (const name of SERIES_NAMES) {
    const values = activity.series[name]
    assert.ok(Array.isArray(values), `${name} présent`)
    assert.equal(values.length, timestamps.length, `longueur de ${name}`)
  }
  for (const t of timestamps) assert.match(t, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
})

test('le résumé est cohérent avec les horodatages', () => {
  const { summary, series } = activity
  assert.equal(summary.start_time, series.timestamps[0])
  assert.equal(summary.end_time, series.timestamps.at(-1))
  assert.equal(summary.duration_seconds, (Date.parse(summary.end_time) - Date.parse(summary.start_time)) / 1000)
})

test('les tours ont la forme attendue', () => {
  assert.deepEqual(activity.laps, [
    { start_time: '2026-11-02T07:01:12Z', duration_s: 30, trigger: 'manual', intensity: 'warmup', wkt_step_index: 0 },
    { start_time: '2026-11-02T07:01:42Z', duration_s: 33, trigger: 'session_end', intensity: 'active', wkt_step_index: 1 },
  ])
})
