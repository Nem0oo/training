import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { Calcul, FormeDuJour, ResultatTest, ResultatsSeance } from '../types'
import { GraphiqueTemps, type Axe, type Bande, type Repere, type Segment } from './GraphiqueTemps'

const COULEURS = {
  fc: '#ef4444',
  allure: '#38bdf8',
  brut: '#f97316',
  ajuste: '#a78bfa',
  altitude: '#94a3b8',
  horsFenetre: 'rgba(148,163,184,0.10)',
  decrochageBrut: 'rgba(249,115,22,0.16)',
  decrochageAjuste: 'rgba(167,139,250,0.16)',
}

const LIBELLES_PHASE: Record<string, string> = {
  echauffement: 'Échauffement', ef: 'EF', bloc: 'Bloc', recuperation: 'Récup.', retour_calme: 'Retour au calme',
}

const nb = (v: number | null | undefined, d = 1) =>
  v == null ? '—' : v.toLocaleString('fr', { maximumFractionDigits: d, minimumFractionDigits: 0 })
const signe = (v: number | null | undefined, d = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${nb(Math.abs(v), d)}`)
// Allure en s/km affichée « 4:47 ».
const allureMinKm = (s: number) => { const r = Math.round(s); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}` }
const allure = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const duree = (s: number) => {
  const m = Math.round(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`
}
const date = (iso: string) => new Date(iso).toLocaleString('fr', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function etendue(series: (number | null)[][], marge = 0.06): [number, number] {
  let lo = Infinity, hi = -Infinity
  for (const s of series) for (const v of s) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
  if (!Number.isFinite(lo)) return [0, 1]
  const d = hi - lo || 1
  return [lo - d * marge, hi + d * marge]
}

// Allure : bornes robustes (1er et 99e centiles), les arrêts donnent des valeurs extrêmes.
function etendueRobuste(s: (number | null)[]): [number, number] {
  const v = s.filter((x): x is number => x != null).sort((a, b) => a - b)
  if (!v.length) return [240, 480]
  const lo = v[Math.floor(v.length * 0.01)], hi = v[Math.min(v.length - 1, Math.floor(v.length * 0.99))]
  const d = hi - lo || 30
  return [lo - d * 0.1, hi + d * 0.1]
}

type Zone = { debut_s: number; duree_s: number } | null
type Droite = { pente: number; ordonnee: number } | null

function Graphiques({ calcul }: { calcul: Calcul }) {
  const { detail, contexte, resultats, decoupage } = calcul
  const total = contexte.duree_s
  const [vue, setVueBrute] = useState<[number, number]>([0, total])
  useEffect(() => setVueBrute([0, total]), [calcul.id, total])
  const setVue = useCallback((a: number, b: number) => {
    const w = Math.max(120, Math.min(total, b - a))
    const debut = Math.max(0, Math.min(total - w, a))
    setVueBrute([debut, debut + w])
  }, [total])
  const zoom = (k: number) => setVue((vue[0] + vue[1]) / 2 - ((vue[1] - vue[0]) * k) / 2, (vue[0] + vue[1]) / 2 + ((vue[1] - vue[0]) * k) / 2)
  const decale = (k: number) => setVue(vue[0] + (vue[1] - vue[0]) * k, vue[1] + (vue[1] - vue[0]) * k)

  const t4 = resultats.find(r => r.test_id === 'T4' && r.statut === 'evalue')
  const t3 = resultats.find(r => r.test_id === 'T3' && r.phase_index == null && r.statut === 'evalue')
  const t2 = resultats.find(r => r.test_id === 'T2')
  const fenetre = ((t4 ?? t3)?.details.fenetre as { debut_s: number; fin_s: number } | undefined) ?? null
  const zones = (t4?.details.decrochage ?? {}) as { brut?: Zone; ajuste?: Zone }
  const tendances = (t4?.details.tendance ?? {}) as { brut?: Droite; ajuste?: Droite }

  const horsFenetre: Bande[] = fenetre
    ? [{ a: 0, b: fenetre.debut_s, couleur: COULEURS.horsFenetre }, { a: fenetre.fin_s, b: total, couleur: COULEURS.horsFenetre }]
    : []
  const reperes: Repere[] = decoupage.phases.length > 1
    ? decoupage.phases.map(p => ({ x: p.debut_s, fin: p.fin_s, label: p.role ? LIBELLES_PHASE[p.role] : undefined }))
    : []

  const [fcLo, fcHi] = etendue([detail.fc], 0.05)
  const axeFc: Axe = { lo: fcLo, hi: fcHi, couleur: COULEURS.fc, format: v => String(Math.round(v)) }
  const [alLo, alHi] = etendueRobuste(detail.allure_s_km)
  const axeAllure: Axe = { lo: alLo, hi: alHi, inverse: true, couleur: COULEURS.allure, format: allure }
  // Cibles FC de T2 : bornes de chaque phase jugée sur son temps jugé (un
  // résultat par phase) ; anciens résultats : bornes de chaque bloc du détail
  // (version 2), ou FC max sur toute la séance (version 1).
  const phasesT2 = resultats.filter(r => r.test_id === 'T2' && r.phase_index != null && r.statut === 'evalue')
  const blocsT2 = (t2?.details.blocs as BlocFcT2[] | undefined) ?? []
  const fcMax = t2?.parametres.test.fc_max
  const bornesFc: { x0: number; x1: number; y: number }[] = phasesT2.length
    ? phasesT2.flatMap(r => (r.details.cible as CibleFc).fc.map(y => ({ x0: r.phase.debut_s, x1: r.phase.fin_s, y })))
    : blocsT2.length
      ? blocsT2.flatMap(b => b.statut === 'evalue' && b.cibles
        ? b.cibles.flatMap(c => c.fc.map(y => ({ x0: b.debut_s!, x1: b.fin_s!, y }))) : [])
      : fcMax != null ? [{ x0: 0, x1: total, y: fcMax }] : []
  const segFc: Segment[] = bornesFc
    .filter(s => s.y > fcLo && s.y < fcHi)
    .map(s => ({ x0: s.x0, x1: s.x1, y0: s.y, y1: s.y, axe: 'G', couleur: COULEURS.fc, tirets: '6 4' }))

  const [rLo, rHi] = etendue([detail.rendement_brut, detail.rendement_ajuste], 0.08)
  const axeR: Axe = { lo: rLo, hi: rHi, format: v => String(Math.round(v)) }
  const segR: Segment[] = []
  if (fenetre) {
    for (const [v, couleur] of [['brut', COULEURS.brut], ['ajuste', COULEURS.ajuste]] as const) {
      const d = tendances[v]
      if (d) segR.push({ x0: fenetre.debut_s, x1: fenetre.fin_s, y0: d.ordonnee + d.pente * fenetre.debut_s, y1: d.ordonnee + d.pente * fenetre.fin_s, axe: 'G', couleur, tirets: '8 4' })
    }
  }
  const bandesR: Bande[] = [...horsFenetre]
  if (zones.brut) bandesR.push({ a: zones.brut.debut_s, b: zones.brut.debut_s + zones.brut.duree_s, couleur: COULEURS.decrochageBrut })
  if (zones.ajuste) bandesR.push({ a: zones.ajuste.debut_s, b: zones.ajuste.debut_s + zones.ajuste.duree_s, couleur: COULEURS.decrochageAjuste })

  const [aLo, aHi] = etendue([detail.altitude], 0.1)
  const axeAlt: Axe = { lo: aLo, hi: aHi, format: v => String(Math.round(v)) }

  const legende = (items: [string, string, boolean?][]) => (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400 px-1">
      {items.map(([c, l, tirets]) => (
        <span key={l} className="flex items-center gap-1">
          <span className="inline-block w-4 border-t-2" style={{ borderColor: c, borderStyle: tirets ? 'dashed' : 'solid' }} />{l}
        </span>
      ))}
    </div>
  )
  const btn = 'px-2.5 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs'

  return (
    <div className="bg-slate-800 rounded-xl p-3 space-y-3">
      <div>
        <p className="text-xs font-medium text-slate-400 mb-1 px-1">FC (bpm) et allure (min/km)</p>
        <GraphiqueTemps t={detail.t} vue={vue} setVue={setVue} hauteur={200} axeG={axeFc} axeD={axeAllure}
          bandes={horsFenetre} segments={segFc} reperes={reperes}
          series={[{ y: detail.allure_s_km, axe: 'D', couleur: COULEURS.allure, epaisseur: 1.2 }, { y: detail.fc, axe: 'G', couleur: COULEURS.fc }]} />
        {legende([[COULEURS.fc, 'FC'], [COULEURS.allure, 'Allure'], ...(segFc.length ? [[COULEURS.fc, phasesT2.length || blocsT2.length ? 'Cible FC des phases (T2)' : 'FC max (T2)', true] as [string, string, boolean]] : [])])}
      </div>
      <div>
        <p className="text-xs font-medium text-slate-400 mb-1 px-1">Rendement : battements par km (plus bas = mieux)</p>
        <GraphiqueTemps t={detail.t} vue={vue} setVue={setVue} hauteur={180} axeG={axeR}
          bandes={bandesR} segments={segR} reperes={reperes}
          series={[{ y: detail.rendement_ajuste, axe: 'G', couleur: COULEURS.ajuste, tirets: '5 3' }, { y: detail.rendement_brut, axe: 'G', couleur: COULEURS.brut, epaisseur: 1.6 }]} />
        {legende([[COULEURS.brut, 'Allure brute'], [COULEURS.ajuste, 'Allure ajustée à la pente', true]])}
        {(zones.brut || zones.ajuste) && <p className="text-[11px] text-slate-500 px-1">Zone colorée : décrochage (orange : brute, violet : ajustée).</p>}
        {fenetre && <p className="text-[11px] text-slate-500 px-1">Zone grisée : hors fenêtre analysée. Pointillés longs : tendance.</p>}
      </div>
      <div>
        <p className="text-xs font-medium text-slate-400 mb-1 px-1">Altitude (m)</p>
        <GraphiqueTemps t={detail.t} vue={vue} setVue={setVue} hauteur={110} axeG={axeAlt} reperes={reperes}
          series={[{ y: detail.altitude, axe: 'G', couleur: COULEURS.altitude, aire: true, epaisseur: 1.2 }]} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        <span className="text-xs text-slate-500 mr-1">Zoom</span>
        <button className={btn} onClick={() => zoom(0.5)} aria-label="Zoom avant">+</button>
        <button className={btn} onClick={() => zoom(2)} aria-label="Zoom arrière">−</button>
        <button className={btn} onClick={() => decale(-0.3)} aria-label="Décaler à gauche">←</button>
        <button className={btn} onClick={() => decale(0.3)} aria-label="Décaler à droite">→</button>
        <button className={btn} onClick={() => setVue(0, total)}>Tout voir</button>
        {vue[1] - vue[0] < total && <span className="text-xs text-slate-500">{duree(vue[0])} → {duree(vue[1])}</span>}
      </div>
    </div>
  )
}

// T1 bloc par bloc (détail renvoyé par l'API).
interface BlocJugeT1 {
  bloc: number
  role: string | null
  compte: boolean
  reussi: boolean | null
  mesures: { roles?: string[]; unite: 'min' | 'km'; realise: number; prescrit: [number, number]; valeur: number }[]
}
// Rôle affiché devant une mesure d'un autre rôle que celui du bloc (récupération d'un fractionné).
const roleMesure = (b: BlocJugeT1, m: BlocJugeT1['mesures'][number]) =>
  m.roles?.length && !m.roles.includes(b.role ?? '') ? `${m.roles.map(r => LIBELLES_PHASE[r] ?? r).join('/')} ` : ''
const prescrit = (m: BlocJugeT1['mesures'][number]) => {
  const [lo, hi] = m.prescrit
  const u = m.unite === 'km' ? ' km' : "'"
  return lo === hi ? `${nb(lo, 2)}${u}` : `${nb(lo, 2)}–${nb(hi, 2)}${u}`
}

// T2 bloc par bloc (détail renvoyé par l'API).
interface BlocFcT2 {
  bloc: number
  role: string | null
  compte: boolean
  statut: 'evalue' | 'non_evaluable' | null
  raison?: string
  cibles?: CibleFc[]
  debut_s?: number
  fin_s?: number
  dans_pct?: number
  au_dessus_pct?: number
  en_dessous_pct?: number
}
interface CibleFc { zone?: string; fc: [number, number] }
const cible = (c: CibleFc) => `${c.zone ? `${c.zone} : ` : ''}${c.fc[0]}–${c.fc[1]}`

// T10 par série de répétitions (détail renvoyé par l'API).
interface RepetitionT10 {
  phase_index: number
  duree_s: number
  exploitable: boolean
  raison?: string
  allure_moyenne_s_km: { brut: number | null; ajuste: number | null }
  fc_moyenne: number | null
  rendement_bpk: { brut: number | null; ajuste: number | null }
  temperature_moyenne_c: number | null
}
interface DetailsT10 {
  serie: number
  mode: 'rendement' | 'allure'
  repetitions: RepetitionT10[]
  ecarts: { fc_bpm: number | null; temperature_c: number | null } | null
  raison_ajuste?: string
}

// T5 sur la partie EF (détail renvoyé par l'API) : tendances du contact (ms),
// de l'allure (s/km) et de la FC (bpm) sur la même fenêtre.
interface TendanceT5 { pente_pct_h: number | null; debut: number | null; variation_pct: number | null }
interface DetailsT5 {
  duree_utilisee_s: number
  points_valides: number
  contact_moyen_ms: number
  decrochage_debut_s: number | null
  contact: TendanceT5
  allure: TendanceT5
  fc: TendanceT5
}

// T11 par série de récupérations (détail renvoyé par l'API).
interface RecuperationT11 {
  phase_index: number
  duree_s: number
  exploitable: boolean
  raison?: string
  fc_pic: number | null
  fc_fin: number | null
  chute_bpm: number | null
  allure_moyenne_s_km: { brut: number | null; ajuste: number | null }
  temperature_moyenne_c: number | null
}
interface DetailsT11 {
  serie: number
  repetitions: RecuperationT11[]
  ecarts: { allure_s_km: { brut: number | null; ajuste: number | null }; temperature_c: number | null; chute_bpm: number | null } | null
}

// Une seule plage sur la phase (T2 phase par phase, T2 version 1, T8 retiré).
function plageUnique(r: ResultatTest) {
  const d = r.details as { au_dessus_pct?: number; en_dessous_pct?: number }
  const p = r.mesures.principal
  return [{ texte: `${nb(p.valeur, 0)}% ok (${nb(d.au_dessus_pct, 0)}% au dessus, ${nb(d.en_dessous_pct, 0)}% en dessous)`, reussi: p.reussi }]
}

// Texte de la valeur d'un test évalué, selon le test.
function valeurs(r: ResultatTest): { label?: string; texte: string; reussi: boolean | null }[] {
  const m = r.mesures
  const p = m.principal
  switch (r.test_id) {
    case 'T1': {
      const blocs = r.details.blocs as BlocJugeT1[] | undefined
      if (!blocs) return [{ texte: `${nb(p.valeur, 0)} % de la durée prescrite`, reussi: p.reussi }]
      return blocs.map(b => ({
        label: `${b.bloc + 1}. ${b.role ? LIBELLES_PHASE[b.role] : 'Bloc'}`,
        texte: b.compte
          ? b.mesures.map(m => `${roleMesure(b, m)}${m.unite === 'km' ? `${nb(m.realise, 2)} km` : `${nb(m.realise, 1)} min`} pour ${prescrit(m)} (${nb(m.valeur, 0)} %)`).join(' ; ')
          : 'non compté',
        reussi: b.reussi,
      }))
    }
    case 'T2': {
      // Un résultat par phase : la cible de la phase et la part du temps jugé.
      const c = r.details.cible as CibleFc | undefined
      if (c) return plageUnique(r).map(v => ({ ...v, texte: `${cible(c)} bpm : ${v.texte}` }))
      const blocs = r.details.blocs as BlocFcT2[] | undefined
      if (blocs) return blocs.map(b => ({
        label: `${b.bloc + 1}. ${b.role ? LIBELLES_PHASE[b.role] : 'Bloc'}${b.cibles?.length ? ` (${b.cibles.map(cible).join(', ')})` : ''}`,
        texte: !b.compte ? 'non compté'
          : b.statut !== 'evalue' ? `non évaluable : ${b.raison}`
          : `${nb(b.dans_pct, 0)}% ok (${nb(b.au_dessus_pct, 0)}% au dessus, ${nb(b.en_dessous_pct, 0)}% en dessous)`,
        reussi: null,
      }))
      return plageUnique(r)
    }
    case 'T8': return plageUnique(r)
    case 'T3': {
      // Relief de la fenêtre : la dérive ajustée se lit avec lui.
      const rel = r.details.relief as { denivele_positif_m: number; denivele_negatif_m: number; pente_min_pct: number | null; pente_max_pct: number | null } | undefined
      // Dérive sur toute la fenêtre de la partie EF, décrochage compris ; affichée
      // seulement si elle diffère de Brute ou Ajustée (un décrochage a été trouvé).
      const g = r.details.detection_decrochage
        ? r.details.derive_globale_pct_h as { brut: number | null; ajuste: number | null } | undefined
        : undefined
      const globale = g && (g.brut !== (m.brut?.valeur ?? null) || g.ajuste !== (m.ajuste?.valeur ?? null)) ? g : undefined
      return [
        ...(['brut', 'ajuste'] as const).map(v => ({
          label: v === 'brut' ? 'Brute' : 'Ajustée', texte: `${signe(m[v]?.valeur)} %/h`, reussi: m[v]?.reussi ?? null,
        })),
        ...(globale ? [{
          label: 'Dérive globale',
          texte: `brute ${signe(globale.brut)} %/h, ajustée ${signe(globale.ajuste)} %/h`,
          reussi: null,
        }] : []),
        ...(rel ? [{
          label: 'Relief',
          texte: `D+ ${nb(rel.denivele_positif_m, 0)} m / D− ${nb(rel.denivele_negatif_m, 0)} m, pente de ${signe(rel.pente_min_pct)} à ${signe(rel.pente_max_pct)} %`,
          reussi: null,
        }] : []),
      ]
    }
    case 'T5': {
      // Dérive du contact, lue avec les dérives d'allure et de FC de la même fenêtre.
      const d = r.details as unknown as DetailsT5
      return [
        { texte: `contact ${signe(m.contact?.valeur)} %/h`, reussi: m.contact?.reussi ?? null },
        { label: 'Dérives', texte: `allure ${signe(d.allure?.pente_pct_h)} %/h, FC ${signe(d.fc?.pente_pct_h)} %/h`, reussi: null },
        {
          label: 'Contact',
          texte: `moyen ${nb(d.contact_moyen_ms, 0)} ms, ${nb(d.contact?.debut, 0)} ms au début, ${signe(d.contact?.variation_pct)} % sur ${nb(d.duree_utilisee_s / 60, 0)} min`
            + ` (${d.points_valides} points)${d.decrochage_debut_s != null ? ', arrêté au décrochage' : ''}`,
          reussi: null,
        },
      ]
    }
    case 'T4': {
      // Amplitude : écart du rendement au-dessus de la tendance pendant le décrochage.
      const zones = r.details.decrochage as Record<'brut' | 'ajuste', { ecart_moyen_pct: number; ecart_max_pct: number } | null> | undefined
      // Aucun décrochage ni en brut ni en ajusté : une seule ligne.
      if (m.brut?.valeur === 0 && m.ajuste?.valeur === 0) {
        const [b, a] = [m.brut.reussi, m.ajuste.reussi]
        return [{ texte: 'aucun décrochage', reussi: a == null ? b : b == null ? a : b === a ? b : null }]
      }
      return (['brut', 'ajuste'] as const).map(v => {
        const z = zones?.[v]
        const amplitude = z ? `, ${signe(z.ecart_moyen_pct)} % en moyenne, ${signe(z.ecart_max_pct)} % au plus` : ''
        return {
          label: v === 'brut' ? 'Brute' : 'Ajustée',
          texte: !m[v] || m[v].valeur == null ? '—' : m[v].valeur === 0 ? 'aucun décrochage' : `${nb(m[v].valeur)} min (${nb(m[v].score, 0)} % de la course)${amplitude}`,
          reussi: m[v]?.reussi ?? null,
        }
      })
    }
    case 'T6': return [{ texte: `${signe(p.valeur, 0)} g/h par rapport au prévu`, reussi: p.reussi }]
    case 'T7': {
      // Une ligne par version ; mode « part du temps » ou « allure moyenne ».
      const d = r.details as { mode?: string; raison_ajuste?: string; allure_moyenne_s_km?: Record<string, number | null>; ecart_s_km?: Record<string, number | null> }
      return (['brut', 'ajuste'] as const).map(v => {
        const x = m[v]
        const label = v === 'brut' ? 'Brute' : 'Ajustée'
        if (!x || x.valeur == null) return { label, texte: v === 'ajuste' && d.raison_ajuste ? d.raison_ajuste : '—', reussi: null }
        if (d.mode === 'part_du_temps') return { label, texte: `${nb(x.valeur, 0)} % dans la cible`, reussi: x.reussi }
        const e = d.ecart_s_km?.[v] ?? x.score
        const ecartTxt = !e ? 'dans la cible' : `${e > 0 ? '+' : '−'}${Math.round(Math.abs(e))} s/km (${e > 0 ? 'trop lent' : 'trop rapide'})`
        return { label, texte: `${allureMinKm(d.allure_moyenne_s_km?.[v] ?? x.valeur)} /km ${ecartTxt}`, reussi: x.reussi }
      })
    }
    case 'T10': {
      // Dernière répétition contre première : score du mode, puis FC et
      // température, puis le détail de chaque répétition.
      const d = r.details as unknown as DetailsT10
      const u = d.mode === 'rendement' ? ' %' : ' s/km'
      const dec = d.mode === 'rendement' ? 1 : 0
      const [b, a] = [m.brut?.reussi ?? null, m.ajuste?.reussi ?? null]
      return [
        {
          texte: `${d.mode} ${signe(m.brut?.valeur, dec)}${u} (brut), ${m.ajuste?.valeur == null ? (d.raison_ajuste ?? '—') : `${signe(m.ajuste.valeur, dec)}${u} (ajusté)`}`,
          reussi: a == null ? b : b == null ? a : b === a ? b : null,
        },
        { label: 'Écarts', texte: `FC ${signe(d.ecarts?.fc_bpm)} bpm, température ${signe(d.ecarts?.temperature_c)} °C`, reussi: null },
        ...d.repetitions.map((x, i) => ({
          label: `Rép. ${i + 1}`,
          texte: !x.exploitable ? `phase ${x.phase_index} : non exploitable${x.raison ? ` (${x.raison})` : ''}`
            : `phase ${x.phase_index}, ${nb(x.duree_s / 60)} min : ${allureMinKm(x.allure_moyenne_s_km.brut!)} /km`
              + `${x.allure_moyenne_s_km.ajuste != null ? ` (ajustée ${allureMinKm(x.allure_moyenne_s_km.ajuste)})` : ''}`
              + `, FC ${nb(x.fc_moyenne, 0)}, rendement ${nb(x.rendement_bpk.brut, 0)} batt./km`
              + `${x.temperature_moyenne_c != null ? `, ${nb(x.temperature_moyenne_c)} °C` : ''}`,
          reussi: null,
        })),
      ]
    }
    case 'T11': {
      // FC de fin, dernière récupération contre première ; puis chute, allure
      // et température, et le détail de chaque récupération.
      const d = r.details as unknown as DetailsT11
      const e = d.ecarts
      return [
        { texte: `FC de fin ${signe(m.principal?.valeur, 0)} bpm`, reussi: m.principal?.reussi ?? null },
        {
          label: 'Écarts',
          texte: `chute ${signe(e?.chute_bpm, 0)} bpm, allure ${signe(e?.allure_s_km.brut, 0)} s/km`
            + `${e?.allure_s_km.ajuste != null ? ` (ajustée ${signe(e.allure_s_km.ajuste, 0)})` : ''}, température ${signe(e?.temperature_c)} °C`,
          reussi: null,
        },
        ...d.repetitions.map((x, i) => ({
          label: `Récup. ${i + 1}`,
          texte: !x.exploitable ? `phase ${x.phase_index} : non exploitable${x.raison ? ` (${x.raison})` : ''}`
            : `phase ${x.phase_index}, ${nb(x.duree_s / 60)} min : FC pic ${nb(x.fc_pic, 0)}, fin ${nb(x.fc_fin, 0)}, chute ${nb(x.chute_bpm, 0)} bpm`
              + `${x.allure_moyenne_s_km.brut != null ? `, ${allureMinKm(x.allure_moyenne_s_km.brut)} /km` : ''}`
              + `${x.allure_moyenne_s_km.ajuste != null ? ` (ajustée ${allureMinKm(x.allure_moyenne_s_km.ajuste)})` : ''}`
              + `${x.temperature_moyenne_c != null ? `, ${nb(x.temperature_moyenne_c)} °C` : ''}`,
          reussi: null,
        })),
      ]
    }
    default: return Object.entries(m).map(([k, x]) => ({ label: k === 'principal' ? undefined : k, texte: `${nb(x.valeur)} (score ${nb(x.score)})`, reussi: x.reussi }))
  }
}

// Résultat par groupe : « série n (k répétitions) » ; par phase : « phase n »
// (rang dans l'activité) et le rôle de la phase.
// Dans la carte de sa phase, un résultat par phase n'a pas besoin de la rappeler.
function titrePhase(r: ResultatTest, phases: { role: string | null }[], dansPhase = false): string {
  if (r.phase_index == null) return ''
  if (dansPhase && r.role !== 'chaque_groupe') return ''
  if (r.role === 'chaque_groupe') {
    const d = r.details as Partial<DetailsT10>
    const quoi = r.test_id === 'T11' ? 'récupérations' : 'répétitions'
    return `, série ${d.serie ?? '?'}${d.repetitions ? ` (${d.repetitions.length} ${quoi})` : ''}`
  }
  const role = phases[r.phase_index - 1]?.role
  return `, phase ${r.phase_index}${role ? ` (${LIBELLES_PHASE[role]})` : ''}`
}

function LigneTest({ r, phases, dansPhase = false }: { r: ResultatTest; phases: { role: string | null }[]; dansPhase?: boolean }) {
  return (
    <div className="px-4 py-3 space-y-1">
      <div className="text-sm text-slate-100">
        <span className="font-mono text-xs text-slate-500 mr-1.5">{r.test_id}</span>{r.nom}{titrePhase(r, phases, dansPhase)}
      </div>
      {r.statut === 'evalue' ? (
        valeurs(r).map((v, i) => (
          <div key={i} className="flex items-baseline gap-2 text-sm">
            {v.label && <span className="w-16 text-xs text-slate-500">{v.label}</span>}
            <span className="text-slate-200">{v.texte}</span>
            {v.reussi === true && <span className="text-xs text-green-400">réussi</span>}
            {v.reussi === false && <span className="text-xs text-red-400">manqué</span>}
          </div>
        ))
      ) : (
        <p className="text-sm text-slate-400">
          {r.statut === 'non_applicable' ? 'Non applicable' : 'Non évaluable'}{r.raison ? ` — ${r.raison}` : ''}
        </p>
      )}
      {r.representatif === 'peut_etre_non' && (
        <p className="text-xs text-amber-400">Peut être non représentatif{r.raison_representatif ? ` — ${r.raison_representatif}` : ''}</p>
      )}
      {r.representatif === 'non' && (
        <p className="text-xs text-amber-400">Non représentatif{r.raison_representatif ? ` — ${r.raison_representatif}` : ''}</p>
      )}
    </div>
  )
}

// Durée d'une phase : secondes sous 2 min (lignes droites, récupérations courtes).
const dureePhase = (s: number) => (s < 120 ? `${Math.round(s)} s` : duree(s))

// Résultats dans l'ordre de la séance : ceux de la séance entière (sans rang
// de phase), puis ceux de chaque phase. Une série (T10, T11) suit la dernière
// phase qu'elle compare.
function rangerParPhase(resultats: ResultatTest[], nbPhases: number) {
  const seance: ResultatTest[] = []
  const parPhase: ResultatTest[][] = Array.from({ length: nbPhases }, () => [])
  for (const r of resultats) {
    let i = r.phase_index
    if (i != null && r.role === 'chaque_groupe') {
      const reps = r.details.repetitions as { phase_index?: number }[] | undefined
      i = reps?.[reps.length - 1]?.phase_index ?? i
    }
    if (i == null || i < 1 || i > nbPhases) seance.push(r)
    else parPhase[i - 1].push(r)
  }
  return { seance, parPhase }
}

function ResultatsParPhase({ calcul }: { calcul: Calcul }) {
  const { resultats, decoupage } = calcul
  const phases = decoupage.phases
  if (resultats.length === 0) {
    return <div className="bg-slate-800 rounded-xl px-4 py-3 text-sm text-slate-500">Aucun test pour ce type de séance.</div>
  }
  const { seance, parPhase } = rangerParPhase(resultats, phases.length)
  const cle = (r: ResultatTest) => `${r.test_id}-${r.role}-${r.phase_index ?? 0}`
  return (
    <div className="space-y-3">
      {seance.length > 0 && (
        <div className="bg-slate-800 rounded-xl overflow-hidden">
          <h3 className="px-4 pt-3 text-xs font-medium text-slate-400 uppercase tracking-wide">Séance</h3>
          <div className="divide-y divide-slate-700/50">
            {seance.map(r => <LigneTest key={cle(r)} r={r} phases={phases} />)}
          </div>
        </div>
      )}
      {phases.map((p, i) => {
        const tests = parPhase[i]
        const titre = (
          <div className="flex items-baseline gap-2 text-xs">
            <span className="font-mono text-slate-500">{i + 1}</span>
            <span className={tests.length ? 'font-medium text-slate-300 uppercase tracking-wide' : 'text-slate-500'}>
              {p.role ? LIBELLES_PHASE[p.role] : 'Phase'}
            </span>
            <span className="text-slate-500">{dureePhase(p.fin_s - p.debut_s)}</span>
          </div>
        )
        if (!tests.length) return <div key={i} className="px-4">{titre}</div>
        return (
          <div key={i} className="bg-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 pt-3">{titre}</div>
            <div className="divide-y divide-slate-700/50">
              {tests.map(r => <LigneTest key={cle(r)} r={r} phases={phases} dansPhase />)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const STATUTS_VFC: Record<string, string> = {
  BALANCED: 'équilibrée', UNBALANCED: 'déséquilibrée', LOW: 'basse', POOR: 'faible',
}
const pct = (part: number | null, total: number) => (part == null || !total ? '—' : `${nb((part / total) * 100, 0)} %`)

// Forme du jour de la séance : une ligne par marqueur, absente si Garmin n'a rien.
function CarteForme({ seanceId, garminActivityId }: { seanceId: string; garminActivityId: string }) {
  const [forme, setForme] = useState<FormeDuJour | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    setForme(null)
    setErreur(null)
    api.seances.forme(seanceId).then(setForme).catch(e => setErreur((e as Error).message))
  }, [seanceId])

  if (erreur) return <p className="text-xs text-slate-500">Forme du jour indisponible : {erreur}</p>
  if (!forme) return null
  const { hrv, sleep, resting_hr: fc, body_battery: bb, stress } = forme
  const impact = bb?.activities.find(a => a.activity_id === garminActivityId)?.impact
  const lignes = [
    hrv && {
      label: 'VFC',
      texte: `${nb(hrv.last_night_avg_ms, 0)} ms la nuit${hrv.status ? `, ${STATUTS_VFC[hrv.status] ?? hrv.status.toLowerCase()}` : ''}`
        + (hrv.balanced_low_ms != null && hrv.balanced_upper_ms != null ? ` (plage ${nb(hrv.balanced_low_ms, 0)}–${nb(hrv.balanced_upper_ms, 0)})` : '')
        + (hrv.weekly_avg_ms != null ? `, moyenne 7 j ${nb(hrv.weekly_avg_ms, 0)}` : ''),
    },
    sleep && {
      label: 'Sommeil',
      texte: `${duree(sleep.duration_s)}${sleep.score != null ? `, score ${nb(sleep.score, 0)}` : ''}`
        + ` (profond ${pct(sleep.deep_s, sleep.duration_s)}, paradoxal ${pct(sleep.rem_s, sleep.duration_s)})`,
    },
    fc && {
      label: 'FC repos',
      texte: `${nb(fc.bpm, 0)} bpm${fc.last_7_days_avg_bpm != null ? `, moyenne 7 j ${nb(fc.last_7_days_avg_bpm, 0)}` : ''}`,
    },
    bb && (bb.at_wake != null || impact != null) && {
      label: 'Body Battery',
      texte: [bb.at_wake != null && `${nb(bb.at_wake, 0)} au réveil`, impact != null && `${signe(impact, 0)} pendant la séance`]
        .filter(Boolean).join(', '),
    },
    stress && { label: 'Stress', texte: `${nb(stress.average, 0)} en moyenne sur la journée` },
  ].filter((l): l is { label: string; texte: string } => Boolean(l))
  if (!lignes.length) return <p className="text-xs text-slate-500">Forme du jour : aucune donnée Garmin pour ce jour.</p>

  return (
    <div className="bg-slate-800 rounded-xl px-4 py-3 space-y-1">
      <h3 className="text-xs font-medium text-slate-400 uppercase tracking-wide">Forme du jour</h3>
      {lignes.map(l => (
        <div key={l.label} className="flex items-baseline gap-2 text-sm">
          <span className="w-24 shrink-0 text-xs text-slate-500">{l.label}</span>
          <span className="text-slate-200">{l.texte}</span>
        </div>
      ))}
    </div>
  )
}

export function SeanceAnalyse({ seanceId, garminActivityId }: { seanceId: string; garminActivityId: string | null }) {
  const [data, setData] = useState<ResultatsSeance | null>(null)
  const [affiche, setAffiche] = useState<'courant' | 'en_attente'>('courant')
  const [occupe, setOccupe] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    api.seances.resultats(seanceId).then(setData).catch(e => setErreur((e as Error).message))
  }, [seanceId, garminActivityId])

  async function action(f: () => Promise<ResultatsSeance>, ensuite: 'courant' | 'en_attente') {
    setOccupe(true)
    setErreur(null)
    try { setData(await f()); setAffiche(ensuite) } catch (e) { setErreur((e as Error).message) } finally { setOccupe(false) }
  }

  if (!garminActivityId) return null
  const calcul = affiche === 'en_attente' && data?.en_attente ? data.en_attente : data?.courant ?? data?.en_attente ?? null
  const c = calcul?.contexte

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-orange-400 uppercase tracking-wide">Analyse de la séance</h2>
        <button
          onClick={() => action(() => api.seances.recalculer(seanceId), 'en_attente')}
          disabled={occupe}
          className="text-xs text-slate-400 hover:text-orange-400 px-2 py-1 rounded hover:bg-slate-800 disabled:opacity-50"
        >
          {occupe ? 'Calcul…' : 'Recalculer'}
        </button>
      </div>
      {erreur && <p className="text-sm text-red-400">{erreur}</p>}
      <CarteForme seanceId={seanceId} garminActivityId={garminActivityId} />
      {data && !calcul && <p className="text-sm text-slate-500">Pas encore de calcul pour cette activité : lance un recalcul.</p>}

      {data?.en_attente && data.courant && (
        <div className="bg-amber-900/30 border border-amber-800/60 rounded-xl px-4 py-3 space-y-2">
          <p className="text-xs text-amber-300">
            Recalcul du {date(data.en_attente.calcule_le)} en attente de validation : le calcul du {date(data.courant.calcule_le)} reste affiché par défaut.
          </p>
          <div className="flex gap-2">
            <button onClick={() => setAffiche(affiche === 'courant' ? 'en_attente' : 'courant')} className="text-xs px-3 py-1.5 rounded-lg bg-slate-700 text-slate-200">
              {affiche === 'courant' ? 'Voir le recalcul' : 'Voir le calcul validé'}
            </button>
            <button onClick={() => action(() => api.seances.validerCalcul(data.en_attente!.id), 'courant')} disabled={occupe}
              className="text-xs px-3 py-1.5 rounded-lg bg-orange-500 text-white disabled:opacity-50">
              Valider le recalcul
            </button>
          </div>
        </div>
      )}

      {calcul && c && (
        <>
          <p className="text-xs text-slate-500">
            {calcul.valide_le ? 'Calculé' : 'Recalculé (non validé)'} le {date(calcul.calcule_le)} · {duree(c.duree_s)}
            {c.distance_km != null && ` · ${nb(c.distance_km, 2)} km`}
            {c.allure_moyenne_s_km != null && ` · ${allure(c.allure_moyenne_s_km)} /km`}
            {c.fc_moyenne != null && ` · FC ${nb(c.fc_moyenne, 0)}`}
            {` · D+ ${nb(c.denivele_positif_m, 0)} m / D− ${nb(c.denivele_negatif_m, 0)} m`}
            {c.temperature_moyenne_c != null && ` · ${nb(c.temperature_moyenne_c, 0)} °C`}
            {c.points && (
              <span title="Points écartés des calculs (allure plus lente que l'allure maximale retenue, vitesse ou FC absente), pour information">
                {` · ${c.points.exclus} points exclus sur ${c.points.total} (${nb((c.points.exclus / Math.max(c.points.total, 1)) * 100)} %)`}
              </span>
            )}
          </p>
          {!calcul.decoupage.conforme && calcul.decoupage.raison && (
            <p className="text-xs text-amber-400">Phases : {calcul.decoupage.raison}.</p>
          )}
          <Graphiques calcul={calcul} />
          <ResultatsParPhase calcul={calcul} />
        </>
      )}
    </div>
  )
}
