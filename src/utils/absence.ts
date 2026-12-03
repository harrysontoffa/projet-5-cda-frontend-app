// Colonnes de la table absence_type
export interface AbsenceType {
  id_absence_type: number
  label: string
  description: string | null
  is_active: boolean
  deducts_balance: boolean
}

// Extrait la liste d'une réponse de GET /api/absence_types.
// L'API peut renvoyer un tableau simple ou une collection API Platform
// (clé « member » ou « hydra:member »), avec des noms en snake_case ou en camelCase.
export function normalizeAbsenceTypes(data: unknown): AbsenceType[] {
  const record = (data ?? {}) as Record<string, unknown>
  const list = Array.isArray(data) ? data : (record['member'] ?? record['hydra:member'])
  if (!Array.isArray(list)) return []

  return list.flatMap((item: Record<string, unknown>) => {
    const id = Number(item.id_absence_type ?? item.idAbsenceType ?? item.id)
    if (!Number.isInteger(id) || id <= 0 || typeof item.label !== 'string') return []

    return [
      {
        id_absence_type: id,
        label: item.label,
        description: typeof item.description === 'string' ? item.description : null,
        // Un champ absent est considéré actif ; seul « false » exclut le type
        is_active: Boolean(item.is_active ?? item.isActive ?? true),
        deducts_balance: Boolean(item.deducts_balance ?? item.deductsBalance ?? false),
      },
    ]
  })
}

// Demande déjà enregistrée pour l'utilisateur connecté
export interface ExistingAbsence {
  id_absence: number
  start_date: string
  end_date: string
  status: string
}

// Miroir du DTO PHP App\Dto\CreateAbsenceRequest (mêmes noms de propriétés).
// RG-DEM-05, 07 et 08 : working_days, id_user, status et created_at sont fixés
// par le serveur, jamais par le navigateur.
export interface CreateAbsenceRequest {
  absenceTypeId: number // entier > 0 (Assert\Positive)
  startDate: string // 'AAAA-MM-JJ' (Assert\Date)
  endDate: string // 'AAAA-MM-JJ', >= startDate
  comment: string | null // 255 caractères au maximum, null si vide
}

// RG-DEM-06 : première demande PENDING ou APPROVED qui chevauche la période
export function findOverlap(absences: ExistingAbsence[], start: string, end: string) {
  return absences.find(
    (absence) =>
      (absence.status === 'PENDING' || absence.status === 'APPROVED') &&
      start <= absence.end_date &&
      end >= absence.start_date,
  )
}

// Libellé d'une demande bloquante
export const statusLabel = (absence: ExistingAbsence) =>
  absence.status === 'APPROVED' ? 'approuvée' : 'en attente'
