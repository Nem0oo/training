import { useEffect, useState } from 'react'
import type { BlocPrescrit, RolePhase, ZoneCible } from '../types'
import { LIBELLES_ROLE, lireDuree } from '../lib/blocs'

// Éditeur des blocs prescrits : chaque bloc est une étape (durée) ou un groupe
// d'étapes, répété ou non. Les étapes d'un groupe reprennent le rôle du bloc
// sauf si on leur en donne un. Trois niveaux d'étapes au plus (limite de l'API).

const ZONES: ZoneCible[] = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const ROLES = Object.keys(LIBELLES_ROLE) as RolePhase[]
const NIVEAU_MAX = 3
const champ = 'bg-slate-700 border border-slate-600 rounded px-2 py-1.5 text-slate-100 text-sm focus:outline-none focus:border-orange-500'

function ChampDuree({ valeur, onChange }: { valeur?: number; onChange: (v?: number) => void }) {
  const [texte, setTexte] = useState(valeur == null ? '' : texteSaisie(valeur))
  // Les lignes sont repérées par leur position : après un déplacement, le
  // champ reprend la durée du bloc qui occupe désormais sa place.
  useEffect(() => {
    if (lireDuree(texte) !== valeur) setTexte(valeur == null ? '' : texteSaisie(valeur))
  }, [valeur]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input
      className={`${champ} w-20`}
      value={texte}
      placeholder="durée"
      title="Minutes (15, 0,5) ou min:s (0:20)"
      onChange={e => { setTexte(e.target.value); onChange(lireDuree(e.target.value)) }}
    />
  )
}

// « 15 », « 0:20 », « 1:30 » : forme ressaisissable de la durée.
function texteSaisie(min: number): string {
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
  return (
    <div className={`space-y-2 rounded-lg p-2 ${niveau === 0 ? 'bg-slate-800' : 'bg-slate-900/60 border-l-2 border-slate-600'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <select className={champ} value={bloc.role ?? ''} onChange={e => maj({ role: vide(e.target.value) as RolePhase | undefined })}>
          <option value="">{niveau === 0 ? 'Rôle ?' : 'Rôle du bloc'}</option>
          {ROLES.map(r => <option key={r} value={r}>{LIBELLES_ROLE[r]}</option>)}
        </select>
        {!bloc.etapes && <ChampDuree valeur={bloc.duree_min} onChange={v => maj({ duree_min: v })} />}
        {!bloc.etapes && (
          <select className={champ} value={bloc.zone_cible ?? ''} onChange={e => maj({ zone_cible: vide(e.target.value) as ZoneCible | undefined })}>
            <option value="">zone</option>
            {ZONES.map(z => <option key={z} value={z}>{z}</option>)}
          </select>
        )}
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
            onClick={() => maj({ etapes: [{ duree_min: bloc.duree_min, zone_cible: bloc.zone_cible, libelle: bloc.libelle }], duree_min: undefined, zone_cible: undefined, libelle: undefined })}
            className="text-xs text-slate-400 hover:text-orange-400"
          >
            Découper en étapes
          </button>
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
