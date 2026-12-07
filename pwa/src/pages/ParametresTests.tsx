import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { ParametresTests, ParametreTest } from '../types'

const inputCls = 'w-24 bg-slate-700 border border-slate-600 rounded-lg px-2 py-1.5 text-slate-100 text-sm text-right focus:outline-none focus:border-orange-500'

// Une allure en s/km s'affiche en mm:ss.
function formatValeur(p: ParametreTest, v: number | null): string {
  if (v === null) return 'à fixer par séance'
  if (p.unite === 's/km') return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} /km`
  return `${String(v).replace('.', ',')} ${p.unite}`
}

function LigneParametre({ groupe, p, onChange }: { groupe: string; p: ParametreTest; onChange: (data: ParametresTests) => void }) {
  const [brouillon, setBrouillon] = useState(p.valeur === null ? '' : String(p.valeur))
  const [erreur, setErreur] = useState<string | null>(null)
  useEffect(() => setBrouillon(p.valeur === null ? '' : String(p.valeur)), [p.valeur])

  async function enregistrer() {
    const texte = brouillon.trim().replace(',', '.')
    const valeur = texte === '' ? null : Number(texte)
    if (valeur === p.valeur) return
    try {
      onChange(await api.parametresTests.set(groupe, p.cle, valeur))
      setErreur(null)
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  async function defaut() {
    try {
      onChange(await api.parametresTests.defaut(groupe, p.cle))
      setErreur(null)
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  const modifie = p.valeur !== p.defaut
  return (
    <div className="px-4 py-3 space-y-1">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-sm text-slate-100">{p.libelle}{p.coach && <span className="ml-1.5 text-xs text-orange-400">coach</span>}</div>
          <div className="text-xs text-slate-500">Défaut : {formatValeur(p, p.defaut)}</div>
        </div>
        <input
          className={inputCls}
          inputMode="decimal"
          value={brouillon}
          placeholder="—"
          aria-label={`${p.libelle} (${p.unite})`}
          onChange={e => setBrouillon(e.target.value)}
          onBlur={enregistrer}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        />
        <span className="w-12 text-xs text-slate-400 font-mono">{p.unite}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-slate-500">{p.unite === 's/km' && p.valeur !== null ? formatValeur(p, p.valeur) : ''}</span>
        {modifie && (
          <button onClick={defaut} className="text-xs text-orange-400 hover:text-orange-300">Revenir au défaut</button>
        )}
      </div>
      {erreur && <p className="text-xs text-red-400">{erreur}</p>}
    </div>
  )
}

export function ParametresTestsPage() {
  const [data, setData] = useState<ParametresTests | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    api.parametresTests.get().then(setData).catch(err => setErreur((err as Error).message))
  }, [])

  return (
    <div className="min-h-screen bg-slate-950 pb-20">
      <header className="sticky top-0 bg-slate-900 border-b border-slate-700 px-4 py-3 z-10">
        <div className="flex items-center gap-2 max-w-lg mx-auto">
          <Link to="/parametres" className="text-slate-400 hover:text-slate-200 transition-colors p-1 -ml-1" aria-label="Retour aux réglages">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <h1 className="text-lg font-semibold text-slate-100">Paramètres des tests</h1>
        </div>
      </header>

      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        <p className="text-xs text-slate-400">
          Un changement ne modifie aucun résultat déjà calculé : il s'applique aux prochains calculs et aux recalculs demandés.
          Les valeurs marquées « coach » sont les valeurs par défaut que le coach peut changer pour une séance.
        </p>
        {erreur && <p className="text-sm text-red-400">{erreur}</p>}
        {data && (
          <>
            <section className="bg-slate-800 rounded-xl overflow-hidden">
              <h2 className="px-4 pt-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Commun</h2>
              <div className="divide-y divide-slate-700/50">
                {data.communs.map(p => <LigneParametre key={p.cle} groupe="commun" p={p} onChange={setData} />)}
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-sm text-slate-100">Méthode de pente</span>
                  <span className="text-sm text-slate-400">{data.methode_pente === 'theil_sen' ? 'Theil-Sen' : data.methode_pente}</span>
                </div>
              </div>
            </section>
            {data.tests.map(t => (
              <section key={t.id} className="bg-slate-800 rounded-xl overflow-hidden">
                <h2 className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide">
                  {t.id} · {t.nom}
                  {t.implemente ? <span className="ml-1.5 normal-case font-normal text-slate-500">v{t.version}</span> : <span className="ml-1.5 normal-case font-normal text-slate-500">non implémenté</span>}
                </h2>
                {t.parametres.length > 0
                  ? <div className="divide-y divide-slate-700/50">{t.parametres.map(p => <LigneParametre key={p.cle} groupe={t.id} p={p} onChange={setData} />)}</div>
                  : <p className="px-4 pb-3 text-xs text-slate-500">Aucun paramètre.</p>}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
