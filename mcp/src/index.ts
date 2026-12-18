import { FastMCP, UserError } from 'fastmcp'
import { z } from 'zod'
import {
  listSeances,
  getSeance,
  getFormeDuJour,
  createSeance,
  updateSeance,
  deleteSeance,
  getStats,
  listFcZones,
  listTags,
  getVolume,
  getResultatsTests,
} from './tools.js'
import { authenticateRequest } from './auth.js'

const PORT = Number(process.env.PORT ?? 3002)
const API_KEY = process.env.MCP_API_KEY

if (!API_KEY) {
  console.error('MCP_API_KEY environment variable is required')
  process.exit(1)
}

const seanceType = z.enum(['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre'])
const seanceEtat = z.enum(['planifiee', 'en_cours', 'terminee', 'annulee'])
const seanceCategorie = z.enum(['cardio', 'renforcement', 'competition', 'autre'])
const natureEffort = z.enum(['continu', 'repetition_courte', 'non_applicable'])
const zoneCible = z.enum(['Z1', 'Z2', 'Z3', 'Z4', 'Z5'])
const rolePhase = z.enum(['echauffement', 'ef', 'bloc', 'recuperation', 'retour_calme'])
// Étape de montre : rôle (sinon celui du bloc parent), libellé, cible FC (zone ou
// plage de bpm) ou fourchette d'allure, durée et/ou
// distance (valeur fixe ou plage [bas, haut]) ; `repetitions` la répète.
// Trois niveaux d'imbrication au plus (limite de l'API).
const valeur = z.union([
  z.number().positive(),
  z.tuple([z.number().positive(), z.number().positive()]).refine(([a, b]) => a <= b, 'plage [bas, haut] avec bas ≤ haut'),
])
const etapeFeuille = z.object({
  role: rolePhase.optional(),
  libelle: z.string().optional(),
  zone_cible: zoneCible.describe("Cible FC en zone (bornes de la table des zones de FC). T2 juge la FC de toute phase qui a une cible FC ; une phase EF ou Bloc sans cible FC ni allure est non évaluable").optional(),
  fc_cible: z.tuple([z.number().min(0), z.number().positive()]).refine(([a, b]) => a <= b, 'plage [bas, haut] avec bas ≤ haut')
    .describe("Cible FC en bpm, plage [bas, haut], à la place de zone_cible (pas les deux). Ex : [165, 175], ou [0, 163] pour un plafond seul").optional(),
  allure_min_s_km: z.number().min(150).max(900).describe("Fourchette d'allure visée, borne la plus rapide, en secondes par km (295 = 4'55/km). Avec allure_max_s_km, les deux ou aucun. Une étape vise une allure ou une FC (zone_cible, fc_cible), pas les deux. Héritée par les étapes du bloc qui n'ont pas leur propre rôle. Jugée par T7").optional(),
  allure_max_s_km: z.number().min(150).max(900).describe("Fourchette d'allure visée, borne la plus lente, en secondes par km (305 = 5'05/km). Le delta est compris dans la fourchette").optional(),
  duree_min: valeur.describe("Durée en minutes, fixe (15) ou plage [75, 90]").optional(),
  distance_km: valeur.describe("Distance en km, fixe (3) ou plage [12, 14]. Si l'étape a aussi une durée, la distance fait foi pour T1").optional(),
  repetitions: z.number().int().min(1).max(50).describe("Nombre de passages. Les étapes de rôle « bloc » d'un même nœud répété forment une série, jugée par T10 (dernière répétition contre première) ; les étapes de rôle « recuperation » d'un même nœud forment une série de récupérations, jugée par T11 (FC de fin de la dernière contre la première). Dans un bloc répété, donner role: 'recuperation' à l'étape de récupération : sans rôle propre, elle hérite du rôle « bloc » et forme une série à son tour").optional(),
})
const avecEtapes = <T extends z.ZodTypeAny>(etape: T) => etapeFeuille.extend({
  etapes: z.array(etape).min(1).optional(),
  sans_derniere_recuperation: z.boolean().describe("La montre saute la récupération finale de la dernière répétition (option « ignorer la dernière récupération » de Garmin) : l'activité a une phase de moins. Seulement sur un bloc répété (repetitions ≥ 2) dont la dernière étape a role: 'recuperation'. Ex. 3 × (4' bloc, 2' récup) puis retour au calme : { role: 'bloc', repetitions: 3, sans_derniere_recuperation: true, etapes: [{ duree_min: 4 }, { role: 'recuperation', duree_min: 2 }] }").optional(),
})
const blocPrescrit = avecEtapes(avecEtapes(avecEtapes(etapeFeuille)))
  .describe("Bloc de la séance, dans l'ordre, tel que poussé sur la montre : une étape (duree_min et/ou distance_km) ou un groupe d'étapes (etapes), répété `repetitions` fois. Ex. échauffement 15' EF + 3 × (20\" rapide, 40\" lent) : { role: 'echauffement', etapes: [{ duree_min: 15, zone_cible: 'Z1' }, { repetitions: 3, etapes: [{ duree_min: 0.33, libelle: 'rapide' }, { duree_min: 0.67, libelle: 'lent' }] }] }")
const conditionSignalee = z.boolean().describe("Environnement défavorable (fatigue, vent, chaleur, tout ce que Garmin ne mesure pas) : la séance est marquée « peut être non représentative » à l'affichage, sans effet sur les calculs. Distinct du commentaire_coach.")
const garminActivityId = z.string().describe("ID de l'activité Garmin liée ; une nouvelle valeur récupère l'activité (distance réalisée) et calcule les tests de la séance")

// Valeurs du coach pour les tests de séance (voir get_resultats_tests).
const valeursCoach = {
  duree_prescrite_min: z.number().positive().nullable().describe("Durée prescrite en minutes. Calculée depuis blocs_prescrits quand toutes les étapes ont une durée (plage comptée à son milieu). T1 l'utilise seulement quand il ne peut pas juger bloc par bloc (phases saisies à la main) ; sinon chaque bloc est jugé sur sa propre durée ou distance, toute étape qui en a une (EF et Bloc ensemble, chaque autre rôle à part)").optional(),
  nutrition_prevue_g_h: z.number().min(0).nullable().describe('Nutrition prévue en g de glucides par heure (T6)').optional(),
  nutrition_respectee: z.boolean().nullable().describe('Saisie après la séance : nutrition prévue respectée').optional(),
  nutrition_realisee_g_h: z.number().min(0).nullable().describe('Saisie après la séance si non respectée : g/h réellement pris').optional(),
  phases_prescrites: z.array(rolePhase).nullable()
    .describe("Phases de la séance dans l'ordre, une par étape de la séance programmée sur la montre. Calculées par l'API depuis blocs_prescrits quand chaque étape a un rôle : ne les donner que pour corriger ce calcul (ex : 3 phases ['echauffement', 'bloc', 'retour_calme'] si la sortie n'est pas programmée et que le bouton tour n'est pressé qu'entre les phases). Sans phases, les tests ne sont calculables que si l'activité n'est pas découpée.").optional(),
  parametres_coach: z.record(z.string(), z.record(z.string(), z.number().nullable())).nullable()
    .describe("Valeurs du coach par test, qui remplacent les valeurs par défaut pour cette séance. Clés acceptées : T1 delta_min_pct, delta_max_pct ; T3 limite_derive_pct_h ; T5 limite_derive_contact_pct_h (dérive du temps de contact au sol sur la partie EF, en %/h) ; T6 duree_min_application_min, tolerance_g_h ; T10 limite_ecart_rendement_pct (mode rendement, en %), limite_ecart_allure_s_km (mode allure, en s/km) ; T11 limite_ecart_fc_fin_bpm (FC de fin de la dernière récupération moins la première, en bpm) ; limites T5, T10 et T11 vides par défaut (à fixer par séance) : sans limite, réussi reste nul. Les cibles FC se fixent dans chaque bloc (zone_cible ou fc_cible). Ex : { \"T3\": { \"limite_derive_pct_h\": 5 } }").optional(),
}

// tools.ts est un client HTTP (fetch) vers l'API — toutes ses fonctions sont
// async. `run` doit donc awaiter fn(), sinon JSON.stringify sérialise la
// Promise elle-même (aucune propriété énumérable) en "{}", silencieusement.
async function run<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    throw new UserError((err as Error).message)
  }
}

const server = new FastMCP({
  name: 'coach-running',
  version: '1.0.0',
  health: { enabled: true, path: '/health' },
  authenticate: async (request) => authenticateRequest(request, API_KEY),
})

server.addTool({
  name: 'list_seances',
  description: "Liste les séances d'entraînement avec filtres optionnels. Sans le filtre 'etat', retourne les séances de tous les états (planifiées, en cours, terminées, annulées).",
  parameters: z.object({
    from: z.string().describe('Date de début ISO (YYYY-MM-DD)').optional(),
    to: z.string().describe('Date de fin ISO (YYYY-MM-DD)').optional(),
    type: seanceType.optional(),
    etat: seanceEtat.describe("Filtre optionnel par état. Omettre ce champ pour récupérer les séances de tous les états.").optional(),
    limit: z.number().describe('Nombre max de résultats (défaut 50)').optional(),
    order: z.enum(['asc', 'desc']).describe("Tri par date : 'desc' (défaut, plus récentes d'abord) ou 'asc'").optional(),
  }),
  execute: async (args) => JSON.stringify(await run(() => listSeances(args)), null, 2),
})

server.addTool({
  name: 'get_seance',
  description: "Récupère le détail d'une séance par son id",
  parameters: z.object({ id: z.string() }),
  execute: async (args) => JSON.stringify(await run(() => getSeance(args.id)), null, 2),
})

server.addTool({
  name: 'get_forme_du_jour',
  description: "Forme du jour d'une séance, lue sur Garmin pour la date de la séance : hrv (VFC moyenne de la nuit qui finit ce jour-là en ms, moyenne 7 j, statut BALANCED/UNBALANCED/LOW/POOR, plage équilibrée), sleep (sommeil de cette nuit : score, durée et phases profond/léger/paradoxal/éveil en s), resting_hr (FC au repos du jour et moyenne 7 j), body_battery (au réveil, plus haut, plus bas, et impact de chaque activité par activity_id, à rapprocher de garmin_activity_id de la séance), stress (moyenne de la journée, séance comprise) ; section null si Garmin n'a pas de donnée ; recupere_le = date de lecture (valeurs définitives une fois la journée finie). Pas de préparation à l'entraînement (training readiness).",
  parameters: z.object({ id: z.string().describe('Id (UUID) de la séance') }),
  execute: async (args) => JSON.stringify(await run(() => getFormeDuJour(args.id)), null, 2),
})

server.addTool({
  name: 'create_seance',
  description: "Crée une nouvelle séance d'entraînement",
  parameters: z.object({
    nom: z.string(),
    date: z.string().describe('YYYY-MM-DD'),
    contenu: z.string().describe('Description détaillée en texte libre (allures, séries…)').optional(),
    type: seanceType,
    etat: seanceEtat.optional(),
    commentaire_coach: z.string().describe('Commentaire du coach sur la séance').optional(),
    condition_signalee: conditionSignalee.optional(),
    garmin_activity_id: garminActivityId.optional(),
    categorie: seanceCategorie.optional(),
    nature_effort: natureEffort.optional(),
    blocs_prescrits: z.array(blocPrescrit).describe('Structure de la séance ; en déduit phases_prescrites et duree_prescrite_min si non fournies').optional(),
    tags: z.array(z.string()).describe('Tags libres (ex: "trail", "reprise") — filtrables sur le graphe de volume cumulé').optional(),
    ...valeursCoach,
  }),
  execute: async (args) => JSON.stringify(await run(() => createSeance(args)), null, 2),
})

server.addTool({
  name: 'update_seance',
  description: 'Met à jour une séance existante (champs partiels acceptés)',
  parameters: z.object({
    id: z.string(),
    nom: z.string().optional(),
    date: z.string().optional(),
    contenu: z.string().optional(),
    type: seanceType.optional(),
    etat: seanceEtat.optional(),
    commentaire_coach: z.string().describe('Commentaire du coach sur la séance').optional(),
    condition_signalee: conditionSignalee.optional(),
    garmin_activity_id: garminActivityId.optional(),
    categorie: seanceCategorie.optional(),
    nature_effort: natureEffort.optional(),
    blocs_prescrits: z.array(blocPrescrit).optional(),
    tags: z.array(z.string()).optional(),
    ...valeursCoach,
  }),
  execute: async ({ id, ...data }) => JSON.stringify(await run(() => updateSeance(id, data)), null, 2),
})

server.addTool({
  name: 'delete_seance',
  description: 'Supprime une séance',
  parameters: z.object({ id: z.string() }),
  execute: async (args) => JSON.stringify(await run(() => deleteSeance(args.id)), null, 2),
})

server.addTool({
  name: 'get_stats',
  description: "Statistiques d'entraînement sur N semaines",
  parameters: z.object({
    weeks: z.number().describe('Nombre de semaines à analyser (défaut 4)').optional(),
  }),
  execute: async (args) => JSON.stringify(await run(() => getStats(args.weeks)), null, 2),
})

server.addTool({
  name: 'list_fc_zones',
  description: "Liste les zones de fréquence cardiaque définies par l'utilisateur (lecture seule)",
  execute: async () => JSON.stringify(await run(() => listFcZones()), null, 2),
})

server.addTool({
  name: 'list_tags',
  description: "Liste les tags distincts déjà utilisés sur des séances (lecture seule, pas de référentiel géré — tags libres).",
  execute: async () => JSON.stringify(await run(() => listTags()), null, 2),
})

server.addTool({
  name: 'get_volume',
  description: "Volume réalisé cumulé en km depuis le début du plan, bucketé par semaine (lundi) : distance_realisee_km des séances liées à une activité Garmin. Filtrable par tag.",
  parameters: z.object({
    tag: z.string().describe('Filtre sur un tag précis (voir list_tags)').optional(),
  }),
  execute: async (args) => JSON.stringify(await run(() => getVolume(args.tag)), null, 2),
})

server.addTool({
  name: 'get_resultats_tests',
  description: "Résultats des tests de séance (calcul courant validé), pour une séance ou une période : par test, identifiant, nom, version, statut (evalue, non_evaluable avec raison, non_applicable), mesures (valeur, score, réussi ; « brut » et « ajuste » pour T3, T4, T7 et T10, « contact » pour T5), annotation « représentatif » avec sa raison, paramètres utilisés et date de calcul ; les tests jugés phase par phase donnent un résultat par phase avec phase_index, le rang de la phase dans l’activité (1 à N), et son intervalle : T2 (FC dans la plage) sur chaque phase à cible FC (et chaque phase EF ou Bloc sans cible, non évaluable), T7 (allure tenue) sur chaque phase à cible allure, T3 (dérive du rendement) sur chaque bloc en plus de la partie EF ; T5 (dérive du temps de contact au sol, séances endurance, partie EF) : même fenêtre que T3 en allure brute (dès l'entrée en Z2, jusqu'au début du décrochage), contact au sol lissé à 120 s, pente Theil-Sen ; mesure « contact » = pente en %/h de la valeur au début, positif = le contact s'allonge, sans normalisation par l'allure ; details : fenetre (début, fin utilisés), fin_fenetre_t3_s, decrochage_debut_s, duree_utilisee_s, points_valides, contact_moyen_ms, et pour contact (ms), allure (s/km, positif = ralentissement) et fc (bpm) : pente_pct_h, debut (valeur de la tendance au début), variation_pct sur la fenêtre ; à lire avec les dérives d'allure et de FC, jamais seule ; non évaluable sans capteur de contact au sol ; T10 (régularité entre répétitions, role chaque_groupe) donne un résultat par série de répétitions de bloc, phase_index = rang de la première répétition, details : serie (numéro), mode (« rendement » si les deux répétitions comparées durent au moins seuil_s, sinon « allure »), rangs_compares, repetitions (chaque phase : rang, début, fin, durée, allure moyenne brute et ajustée, FC moyenne, rendement en battements par km, température, exploitable), ecarts (allure s/km, FC bpm, rendement %, température °C, dernière contre première) ; mesures « brut » et « ajuste » = écart de rendement en % ou écart d'allure en s/km, positif = série plus coûteuse ou plus lente à la fin ; T11 (récupération entre répétitions, role chaque_groupe) donne un résultat par série de récupérations (phases recuperation d'un même nœud), phase_index = rang de la première récupération, annoté « peut être non représentatif » si la première ou la dernière dure moins de seuil_s (6 × lissage du signal), details : serie, seuil_s, rangs_compares, repetitions (chaque récupération : rang, début, fin, durée, FC pic lissée bornée à la phase, FC de fin = moyenne des dernières secondes de la largeur du lissage, chute = pic − fin, allure moyenne brute et ajustée, température, exploitable), ecarts (allure s/km brute et ajustée, température °C, FC pic et chute en bpm, dernière moins première) ; mesure « principal » = FC de fin dernière moins première en bpm, positif = la récupération s'use ; phase_index est null pour un résultat unique ; T8 est retiré (fusionné dans T2), ses anciens résultats restent lisibles ; plus les valeurs de contexte de la séance (durée, distance, FC et allure moyennes, dénivelé positif et négatif, température, dérive globale, points : total et exclus du signal — allure plus lente que 15:00/km, vitesse ou FC absente — pour information, sans effet sur les tests). Aucun score global ni décision : c'est au conseil de classe de juger. Sans filtre : toutes les séances calculées.",
  parameters: z.object({
    seance_id: z.string().describe('Id (UUID) de la séance').optional(),
    from: z.string().describe('Date de début ISO (YYYY-MM-DD)').optional(),
    to: z.string().describe('Date de fin ISO (YYYY-MM-DD)').optional(),
  }),
  execute: async (args) => JSON.stringify(await run(() => getResultatsTests(args)), null, 2),
})

// FastMCP always also mounts a fixed, separate legacy-SSE compatibility
// route at /sse regardless of `endpoint` — so the Streamable HTTP endpoint
// (the one Claude actually speaks) must live elsewhere, or the two collide.
await server.start({
  transportType: 'httpStream',
  httpStream: {
    port: PORT,
    // Without this, the server binds to the loopback address only (observed
    // listening on ::1), unreachable from other containers on the Docker
    // network — nginx would get connection refused / 502.
    host: '0.0.0.0',
    endpoint: '/mcp',
    cors: true,
    // No cross-request state to preserve (auth is re-checked per request,
    // tools are stateless DB calls) — statelessness also means a redeploy
    // can never strand a client on a session ID the new process forgot.
    stateless: true,
  },
})

console.log(`MCP server listening on http://0.0.0.0:${PORT}`)
console.log(`  Endpoint : /mcp (Streamable HTTP)  +  /sse (legacy SSE, built in)`)
console.log(`  Auth     : X-Api-Key / Authorization: Bearer`)
