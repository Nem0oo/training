import { useEffect, useState } from 'react'
import type { BlocPrescrit, RolePhase, ValeurPrescrite, ZoneCible } from '../types'
import { LIBELLES_ROLE, lireAllure, lireDistance, lireDuree, lireFc, lirePlage } from '../lib/blocs'

// Éditeur des blocs prescrits : chaque bloc est une étape (durée et/ou distance,
// fixes ou en plage ; cible FC en zone ou en bpm, ou fourchette d'allure) ou un
// groupe d'étapes, répété ou non. Les étapes d'un groupe reprennent le rôle du
// bloc sauf si on leur en donne un, et sa fourchette d'allure si elles n'ont
// pas de rôle propre. Trois niveaux d'étapes au plus (limite de l'API).

const ZONES: ZoneCible[] = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const ROLES = Object.keys(LIBELLES_ROLE) as RolePhase[]
const NIVEAU_MAX = 3
const champ = 'bg-slate-700 border border-slate-600 rounded px-2 py-1.5 text-slate-100 text-sm focus:outline-none focus:border-orange-500'

type Unite = 'min' | 'km' | 'allure'
const LECTURE: Record<Unite, (t: string) => number | undefined> = { min: lireDuree, km: lireDistance, allure: lireAllure }
const ECRITURE: Record<Unite, (x: number) => string> = {
  min: x => saisieDuree(x),
  km: x => String(x).replace('.', ','),
  allure: x => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`,
}
const AIDE: Record<Unite, [string, string]> = {
  min: ['durée', 'Minutes (15, 0,5), min:s (0:20) ou plage (75-90)'],
  km: ['km', 'Kilomètres (3, 1,5) ou plage (12-14)'],
  allure: ['allure', 'Allure en min:s par km (4:55). Fourchette : min = la plus rapide, max = la plus lente. Les étapes du bloc sans rôle propre en héritent'],
}

// Saisie d'une durée, distance ou allure, fixe (« 15 ») ou en plage (« 75-90 »).
function ChampValeur({ valeur, onChange, unite, placeholder, desactive = false, erreur = false }: {
  valeur?: ValeurPrescrite; onChange: (v?: ValeurPrescrite) => void; unite: Unite; placeholder?: string; desactive?: boolean; erreur?: boolean
}) {
  const lire = (t: string) => lirePlage(t, LECTURE[unite])
  const ecrire = (v?: ValeurPrescrite) => {
    const un = ECRITURE[unite]
    return v == null ? '' : typeof v === 'number' ? un(v) : `${un(v[0])}-${un(v[1])}`
  }
  const [texte, setTexte] = useState(ecrire(valeur))
  // Les lignes sont repérées par leur position : après un déplacement, le
  // champ reprend la valeur du bloc qui occupe désormais sa place.
  useEffect(() => {
    if (JSON.stringify(lire(texte)) !== JSON.stringify(valeur)) setTexte(ecrire(valeur))
  }, [JSON.stringify(valeur)]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input
      className={`${champ} w-20 disabled:opacity-40 ${erreur ? 'border-red-500' : ''}`}
      value={texte}
      disabled={desactive}
      placeholder={placeholder ?? AIDE[unite][0]}
      title={desactive ? 'Une étape vise une FC ou une allure, pas les deux' : AIDE[unite][1]}
      onChange={e => { setTexte(e.target.value); onChange(lire(e.target.value)) }}
    />
  )
}

// Contrôle de la fourchette d'allure (mêmes règles que l'API) : les deux
// bornes ou aucune, 150 à 900 s/km (2:30 à 15:00), min ≤ max.
function controleAllure(min?: number, max?: number): string | null {
  if (min == null && max == null) return null
  if (min == null || max == null) return 'allure : saisir min et max'
  if (min < 150 || max > 900) return 'allure : entre 2:30 et 15:00 /km'
  if (min > max) return 'allure : min (la plus rapide) doit être ≤ max'
  return null
}

// FC visée en bpm : deux champs, min (0 accepté : plafond seul) et max. La
// plage n'est transmise qu'une fois complète et cohérente ; une saisie
// incomplète reste dans les champs et est signalée par `onErreur`.
function ChampsFc({ valeur, onChange, desactive, onErreur }: {
  valeur?: [number, number]; onChange: (v?: [number, number]) => void; desactive: boolean; onErreur: (e: string | null) => void
}) {
  const [bas, setBas] = useState(valeur ? String(valeur[0]) : '')
  const [haut, setHaut] = useState(valeur ? String(valeur[1]) : '')
  const controle = (b: string, h: string): { plage?: [number, number]; erreur: string | null } => {
    if (!b.trim() && !h.trim()) return { erreur: null }
    const x = lireFc(b)
    const y = lireFc(h)
    if (x == null || y == null) return { erreur: 'FC : saisir min et max en bpm entiers' }
    if (y <= 0 || y > 250) return { erreur: 'FC : max entre 1 et 250 bpm' }
    if (x > y) return { erreur: 'FC : min doit être ≤ max' }
    return { plage: [x, y], erreur: null }
  }
  // Même repérage par position que ChampValeur : resynchronise sur un autre bloc.
  useEffect(() => {
    if (JSON.stringify(controle(bas, haut).plage) !== JSON.stringify(valeur)) {
      setBas(valeur ? String(valeur[0]) : '')
      setHaut(valeur ? String(valeur[1]) : '')
    }
  }, [JSON.stringify(valeur)]) // eslint-disable-line react-hooks/exhaustive-deps
  const { erreur } = controle(bas, haut)
  useEffect(() => onErreur(erreur), [erreur]) // eslint-disable-line react-hooks/exhaustive-deps
  const saisir = (b: string, h: string) => {
    setBas(b)
    setHaut(h)
    onChange(controle(b, h).plage)
  }
  const classe = `${champ} w-20 disabled:opacity-40 ${erreur ? 'border-red-500' : ''}`
  const aide = desactive ? 'Une étape vise une FC ou une allure, pas les deux' : 'FC visée en bpm (0 en min : plafond seul)'
  return (
    <>
      <input className={classe} inputMode="numeric" disabled={desactive} title={aide} placeholder="FC min" value={bas} onChange={e => saisir(e.target.value, haut)} />
      <input className={classe} inputMode="numeric" disabled={desactive} title={aide} placeholder="FC max" value={haut} onChange={e => saisir(bas, e.target.value)} />
    </>
  )
}

// « 15 », « 0:20 », « 1:30 » : forme ressaisissable de la durée.
function saisieDuree(min: number): string {
  const s = Math.round(min * 60)
  return s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s / 60)
}

export function Fleche({ sens, onClick, disabled }: { sens: 'haut' | 'bas'; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-slate-500 hover:text-orange-400 disabled:opacity-25 disabled:hover:text-slate-500 p-1"
      aria-label={sens === 'haut' ? 'Monter' : 'Descendre'}
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={sens === 'haut' ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'} />
      </svg>
    </button>
  )
}

function LigneBloc({ bloc, niveau, premier, dernier, onChange, onRemove, onMove, onInsert }: {
  bloc: BlocPrescrit; niveau: number; premier: boolean; dernier: boolean
  onChange: (b: BlocPrescrit) => void; onRemove: () => void; onMove: (sens: -1 | 1) => void; onInsert: () => void
}) {
  const maj = (patch: Partial<BlocPrescrit>) => onChange({ ...bloc, ...patch })
  const vide = (v: string) => (v === '' ? undefined : v)
  const [erreurFc, setErreurFc] = useState<string | null>(null)
  // Une étape vise une FC ou une allure, pas les deux.
  const aAllure = bloc.allure_min_s_km != null || bloc.allure_max_s_km != null
  const aFc = bloc.zone_cible != null || bloc.fc_cible != null || erreurFc != null
  const erreurAllure = controleAllure(bloc.allure_min_s_km, bloc.allure_max_s_km)
  // Dernière récupération sautée : groupe répété dont la dernière étape a le
  // rôle récupération (même règle que l'API).
  const derniereEtape = bloc.etapes?.[bloc.etapes.length - 1]
  const sautPossible = (bloc.repetitions ?? 1) >= 2 && derniereEtape?.role === 'recuperation' && !derniereEtape.etapes
  const erreurSaut = bloc.sans_derniere_recuperation && !sautPossible
    ? 'dernière récup sautée : il faut un groupe répété dont la dernière étape a le rôle récupération'
    : null
  const erreurs = [erreurFc, erreurAllure, erreurSaut].filter(Boolean)
  return (
    <div className={`space-y-2 rounded-lg p-2 ${niveau === 0 ? 'bg-slate-800' : 'bg-slate-900/60 border-l-2 border-slate-600'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <select className={champ} value={bloc.role ?? ''} onChange={e => maj({ role: vide(e.target.value) as RolePhase | undefined })}>
          <option value="">{niveau === 0 ? 'Rôle ?' : 'Rôle du bloc'}</option>
          {ROLES.map(r => <option key={r} value={r}>{LIBELLES_ROLE[r]}</option>)}
        </select>
        {!bloc.etapes && <ChampValeur unite="min" valeur={bloc.duree_min} onChange={v => maj({ duree_min: v })} />}
        {!bloc.etapes && <ChampValeur unite="km" valeur={bloc.distance_km} onChange={v => maj({ distance_km: v })} />}
        {/* Les champs restent à leur place : la cible non choisie est grisée. */}
        {!bloc.etapes && (
          <select
            className={`${champ} disabled:opacity-40`}
            disabled={aAllure}
            title={aAllure ? 'Une étape vise une FC ou une allure : videz l\'allure pour choisir une zone' : 'Zone de FC visée'}
            value={bloc.zone_cible ?? ''}
            onChange={e => maj({ zone_cible: vide(e.target.value) as ZoneCible | undefined, fc_cible: undefined })}
          >
            <option value="">zone</option>
            {ZONES.map(z => <option key={z} value={z}>{z}</option>)}
          </select>
        )}
        {!bloc.etapes && (
          <ChampsFc valeur={bloc.fc_cible} desactive={aAllure || bloc.zone_cible != null} onErreur={setErreurFc} onChange={v => maj({ fc_cible: v })} />
        )}
        <ChampValeur unite="allure" placeholder="allure min" desactive={aFc} erreur={erreurAllure != null}
          valeur={bloc.allure_min_s_km} onChange={v => maj({ allure_min_s_km: typeof v === 'number' ? v : undefined })} />
        <ChampValeur unite="allure" placeholder="allure max" desactive={aFc} erreur={erreurAllure != null}
          valeur={bloc.allure_max_s_km} onChange={v => maj({ allure_max_s_km: typeof v === 'number' ? v : undefined })} />
        <input
          className={`${champ} w-16`}
          inputMode="numeric"
          value={bloc.repetitions ?? ''}
          placeholder="× 1"
          onChange={e => { const n = Number(e.target.value); maj({ repetitions: Number.isInteger(n) && n > 1 ? n : undefined }) }}
        />
        <span className="ml-auto flex items-center">
          <Fleche sens="haut" onClick={() => onMove(-1)} disabled={premier} />
          <Fleche sens="bas" onClick={() => onMove(1)} disabled={dernier} />
        </span>
        <button type="button" onClick={onRemove} className="text-slate-500 hover:text-red-400 p-1" aria-label="Supprimer">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      {erreurs.length > 0 && <p className="text-xs text-red-400 px-1">{erreurs.join(" ; ")}</p>}
      {!bloc.etapes && (
        <input className={`${champ} w-full`} value={bloc.libelle ?? ''} placeholder="libellé (ex : rapide)" onChange={e => maj({ libelle: vide(e.target.value) })} />
      )}
      {bloc.etapes && (
        <div className="pl-2 space-y-2">
          <ListeBlocs blocs={bloc.etapes} niveau={niveau + 1} onChange={etapes => maj({ etapes: etapes.length ? etapes : undefined })} />
        </div>
      )}
      <div className="flex gap-4">
        {!bloc.etapes && niveau < NIVEAU_MAX && (
          <button
            type="button"
            onClick={() => maj({
              etapes: [{ duree_min: bloc.duree_min, distance_km: bloc.distance_km, zone_cible: bloc.zone_cible, fc_cible: bloc.fc_cible, libelle: bloc.libelle }],
              duree_min: undefined, distance_km: undefined, zone_cible: undefined, fc_cible: undefined, libelle: undefined,
            })}
            className="text-xs text-slate-400 hover:text-orange-400"
          >
            Découper en étapes
          </button>
        )}
        {(sautPossible || bloc.sans_derniere_recuperation) && (
          <label className="text-xs text-slate-400 flex items-center gap-1" title="La montre saute la récupération finale de la dernière répétition (option « ignorer la dernière récupération » de Garmin)">
            <input type="checkbox" checked={bloc.sans_derniere_recuperation ?? false}
              onChange={e => maj({ sans_derniere_recuperation: e.target.checked || undefined })} />
            Sans la dernière récup
          </label>
        )}
        <button type="button" onClick={onInsert} className="text-xs text-slate-400 hover:text-orange-400">
          + Insérer {niveau === 0 ? 'un bloc' : 'une étape'} après
        </button>
      </div>
    </div>
  )
}

const nouveau = (niveau: number): BlocPrescrit => (niveau === 0 ? { role: 'ef', duree_min: 10 } : { duree_min: 1 })

function ListeBlocs({ blocs, niveau, onChange }: { blocs: BlocPrescrit[]; niveau: number; onChange: (b: BlocPrescrit[]) => void }) {
  function deplacer(i: number, sens: -1 | 1) {
    const j = i + sens
    if (j < 0 || j >= blocs.length) return
    const copie = [...blocs]
    ;[copie[i], copie[j]] = [copie[j], copie[i]]
    onChange(copie)
  }
  return (
    <>
      {blocs.map((b, i) => (
        <LigneBloc
          key={i}
          bloc={b}
          niveau={niveau}
          premier={i === 0}
          dernier={i === blocs.length - 1}
          onChange={nb => onChange(blocs.map((x, j) => (j === i ? nb : x)))}
          onRemove={() => onChange(blocs.filter((_, j) => j !== i))}
          onMove={sens => deplacer(i, sens)}
          onInsert={() => onChange([...blocs.slice(0, i + 1), nouveau(niveau), ...blocs.slice(i + 1)])}
        />
      ))}
    </>
  )
}

export function EditeurBlocs({ blocs, onChange }: { blocs: BlocPrescrit[]; onChange: (b: BlocPrescrit[]) => void }) {
  return (
    <div className="space-y-2">
      <ListeBlocs blocs={blocs} niveau={0} onChange={onChange} />
      <button type="button" onClick={() => onChange([...blocs, nouveau(0)])} className="text-xs text-orange-400 font-medium hover:text-orange-300">
        + Ajouter un bloc à la fin
      </button>
    </div>
  )
}
