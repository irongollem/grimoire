export type PlanId = 'free' | 'tester' | 'pro'

/**
 * Stripe's own subscription statuses, spelled as Stripe spells them — the
 * webhook writes `sub.status` verbatim and `"canceled"` on deletion, and the
 * column has no check constraint. This once read `'cancelled'`, which no row can
 * hold, so every check against it was dead code ("Your Pro subscription has
 * ended" never showed).
 */
export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'unpaid'
  | 'paused'

/** Mirrors Stripe's price `tax_behavior`. `inclusive` = tax baked into the
 * displayed amount (EU/UK VAT convention); `exclusive` = tax added on top at
 * checkout (US convention). */
export type TaxBehavior = 'inclusive' | 'exclusive' | 'unspecified'

/** A single Stripe per-currency price option (subset we cache for display). */
export interface CurrencyOption {
  unit_amount: number
  tax_behavior?: TaxBehavior | null
}

export type PlanPrice = {
  monthly: number
  yearly: number
};

export type Plan = {
  id: PlanId
  name: string
  stripe_price_id: string | null
  stripe_annual_price_id: string | null
  stripe_monthly_unit_amount: number | null
  stripe_annual_unit_amount: number | null
  stripe_currency: string | null
  stripe_monthly_currency_options: Record<string, CurrencyOption> | null
  stripe_annual_currency_options: Record<string, CurrencyOption> | null
  prices: Record<string, PlanPrice>
  /** The listed resources, plus keys the admin form never shows (storage_mb, #1182): a save must preserve them. */
  quotas: Partial<Record<QuotaResource, number>> & Record<string, number | undefined>
  /** Monthly included AI credits granted each billing period (use-it-or-lose-it). 0 = none. */
  monthly_credits: number
};

// Keys are Postgres table names (check_quota counts rows by table name), except `paint_canvases`, which
// check_quota counts as the paint steps in the user's books (#1181: canvases have no table).
export type QuotaResource =
  | 'campaigns'
  | 'npcs'
  | 'monsters'
  | 'encounters'
  | 'scriptorium_documents'
  | 'notes'
  | 'sounds'
  | 'soundboard_pages'
  | 'soundboard_playlists'
  | 'quests'
  | 'factions'
  | 'locations'
  | 'deities'
  | 'pantheons'
  | 'puzzle_rooms'
  | 'paint_canvases'

export const QUOTA_RESOURCE_LABELS: Record<QuotaResource, string> = {
  campaigns:             'Campaigns',
  npcs:                  'NPCs',
  monsters:              'Custom monsters',
  encounters:            'Encounters',
  scriptorium_documents: 'Scriptorium documents',
  notes:                 'Notes',
  sounds:                'Sounds',
  soundboard_pages:      'Soundboard pages',
  soundboard_playlists:  'Playlists',
  quests:                'Quests',
  factions:              'Factions',
  locations:             'Locations',
  deities:               'Deities',
  pantheons:             'Pantheons',
  puzzle_rooms:          'Puzzles',
  paint_canvases:        'Painting canvases',
} as const

/** Every quota-capped resource (Postgres table names), in canonical display
 * order. Single source for the admin editor and the downgrade-impact view so
 * the two never drift. Keep in sync with check_quota's resource_type allowlist. */
export const QUOTA_RESOURCES: readonly QuotaResource[] = [
  'campaigns',
  'npcs',
  'monsters',
  'encounters',
  'scriptorium_documents',
  'notes',
  'quests',
  'factions',
  'locations',
  'deities',
  'pantheons',
  'puzzle_rooms',
  'sounds',
  'soundboard_pages',
  'soundboard_playlists',
  'paint_canvases',
] as const

export interface UserSubscription {
  user_id: string
  plan_id: PlanId
  status: SubscriptionStatus
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  cancel_at: string | null
  suspended_at: string | null
  suspension_reason: string | null
  /** Unseen credit gifts, a computed field read with the row (`unseen_credit_gifts`, 20261126005354). */
  unseen_credit_gifts: number
  /** The Terms/Privacy version this account last accepted — null for a row
   *  that predates the column, which is what the Terms gate re-prompts for. */
  terms_version: string | null
  terms_accepted_at: string | null
  created_at: string
  updated_at: string
}

export interface QuotaResult {
  allowed: boolean
  current: number
  limit: number       // -1 = unlimited
  unlimited: boolean
}

export type AiGenerationType =
  | 'portrait'
  | 'npc_text'
  | 'monster_stat_block'
  // Lyria 3.5 is one model, priced flat per song regardless of length — see
  // supabase/migrations/20260924201957_upgrade_music_generation_to_lyria_3_5.sql.
  // Replaces the old 'music_clip' / 'music_full_song' split.
  | 'music_track'
  // #873: one exchange with the Quest Designer (quest-designer-turn edge
  // function) — the per-turn conversational alternative to the one-shot
  // quest_generation hook generator.
  | 'quest_design_turn'
  // #1176: one AI picture action in the Scriptorium's Illuminator (illuminate-picture edge function).
  | 'illuminate_picture'
  // #278: refine one entity picture, keeping its composition (refine-picture edge function).
  | 'entity_refine'
  // #1181: four brush tips from one generated sheet in the Illuminator's paint tools (paint-brush-tips edge function).
  | 'paint_brush_tips'

export const CREDIT_COST: Record<AiGenerationType, number> = {
  portrait:           2,
  npc_text:           1,
  monster_stat_block: 1,
  music_track:        20,
  quest_design_turn:  1,
  illuminate_picture: 50,
  entity_refine:      50,
  paint_brush_tips:   50,
} as const

/** Split credit balance: subscription bucket (resets monthly) + purchased (permanent). */
export interface CreditBuckets {
  subscription_balance: number
  purchased_balance: number
}
