// Mirrors the backend JSON contract (backend/src/main/java/com/behlul/liftlog/dto).

export interface Exercise {
  id: number
  name: string
  muscleGroup: string | null
  custom: boolean
  /** Calisthenics: the logged weight is the added load, and body weight counts in stats */
  bodyweight: boolean
  /** BARBELL, DUMBBELL, MACHINE, CABLE, BODYWEIGHT or CARDIO for built-ins; null (or missing from older servers) for custom ones */
  equipment?: 'BARBELL' | 'DUMBBELL' | 'MACHINE' | 'CABLE' | 'BODYWEIGHT' | 'CARDIO' | null
  /** Muscles the exercise works; missing from servers before the muscle map */
  muscles?: ExerciseMuscle[]
  /** Starred by the user, so it is listed first in the picker */
  favorite?: boolean
  /** How many workouts had it, and the date of the last one */
  timesUsed?: number
  lastUsed?: string | null
}

export interface ExerciseMuscle {
  muscle: string
  role: 'PRIMARY' | 'SECONDARY'
}

/** Sets per muscle: 1 per set for a primary muscle, 0.5 for a secondary one */
export interface MuscleSets {
  /** CHEST, FRONT_DELTS, ... (ADDUCTORS / ABDUCTORS are folded into QUADS / GLUTES on the map) */
  muscle: string
  sets: number
}

export interface MuscleStat extends MuscleSets {
  exercises: { name: string; sets: number }[]
}

/** GET /stats/muscles: muscles with sets > 0 over the last `days` days (from..to inclusive) */
export interface MuscleStats {
  days: number
  from: string
  to: string
  muscles: MuscleStat[]
}

export interface WorkoutSummary {
  id: number
  workoutDate: string // ISO date, e.g. "2026-10-17"
  notes: string | null
  setCount: number
  exerciseCount: number
  totalVolumeKg: number
  /** The routine it was started from; missing from older servers */
  routineId?: number | null
}

export interface WorkoutSet {
  id: number
  exerciseId: number
  exerciseName: string
  setOrder: number
  reps: number
  weightKg: number
  rpe: number | null
  newPersonalRecord: boolean
  /** weightKg is the added load (0 = bodyweight only) when true */
  bodyweight: boolean
  /** A cardio set: time (and maybe distance and calories) instead of weight × reps; missing from older servers */
  cardio?: boolean
  durationSec?: number | null
  distanceM?: number | null
  calories?: number | null
}

export interface WorkoutDetail {
  id: number
  workoutDate: string
  notes: string | null
  /** Includes body weight for bodyweight exercises, so the client cannot simply sum reps × weight */
  totalVolumeKg: number
  sets: WorkoutSet[]
  /** Set when the workout was started from a routine (workout mode); older servers leave it out */
  routineId?: number | null
}

export interface RoutineExercise {
  exerciseId: number
  name: string
  bodyweight: boolean
  sets: number
  targetReps: number
}

/** A saved plan: exercises in order, each with a number of sets and the reps to aim for. */
export interface Routine {
  id: number
  name: string
  exercises: RoutineExercise[]
}

export interface RoutineInput {
  name: string
  exercises: { exerciseId: number; sets: number; targetReps: number }[]
}

/** One exercise of a workout's plan, with what was done the last time to start from. */
export interface PlanItem {
  exerciseId: number
  name: string
  bodyweight: boolean
  plannedSets: number
  /** null when the exercise was added without a target */
  targetReps: number | null
  /** The sets of the last workout with this exercise, in order; empty the first time */
  lastSets: { weightKg: number; reps: number }[]
  lastDate: string | null
}

/** What PUT /workouts/{id}/plan takes */
export interface PlanEntryInput {
  exerciseId: number
  sets: number
  targetReps: number | null
}

export interface Page<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
  last: boolean
}

export interface SetInput {
  exerciseId: number
  reps: number
  weightKg: number
  rpe: number | null
  /** Cardio only: the server stores reps 1 and weight 0 beside them */
  durationSec?: number | null
  distanceM?: number | null
  calories?: number | null
}

export interface AuthResponse {
  token: string
  expiresAt: string
  user: { id: number; email: string; displayName: string | null }
}

/** A passkey on this account; the private key never leaves the phone's keychain. */
export interface Passkey {
  id: number
  createdAt: string // ISO instant
  lastUsedAt: string | null
}

/** A started WebAuthn ceremony: its id goes back with the answer, publicKey goes to navigator.credentials. */
export interface PasskeyCeremony<Options> {
  ceremonyId: string
  publicKey: Options
  /** When the server forgets this ceremony (ISO instant); older servers leave it out */
  expiresAt?: string
}

/** A record set in one workout, judged against everything before it */
export interface RecapRecord {
  exerciseName: string
  /** Effective load: body weight included for bodyweight exercises */
  weightKg: number
  reps: number
  /** WEIGHT: heaviest ever; ESTIMATED_1RM: best estimated one-rep max (e.g. more reps) */
  kind: 'WEIGHT' | 'ESTIMATED_1RM'
}

/** End-of-workout summary (GET /workouts/{id}/summary) */
export interface WorkoutRecap {
  workoutId: number
  workoutDate: string
  totalVolumeKg: number
  sets: number
  exercises: number
  personalRecords: RecapRecord[]
  /** The previous session of the same routine, else with the same exercises; null when there is none */
  previousVolumeKg: number | null
  previousWorkoutId: number | null
  previousWorkoutDate: string | null
  weekStreak: number
  /** Sets per muscle in this workout; missing from servers before the muscle map */
  muscles?: MuscleSets[]
}

/** Consecutive ISO weeks (Monday start) with at least one workout */
export interface Streak {
  weeks: number
  thisWeekWorkouts: number
  longestWeeks: number
}

export interface PersonalRecord {
  exerciseId: number
  exerciseName: string
  heaviestWeightKg: number
  heaviestReps: number
  heaviestDate: string
  bestEstimated1RmKg: number
  bestEstimated1RmDate: string
  totalSets: number
  /** For bodyweight exercises heaviestWeightKg includes body weight; this is the extra load alone */
  heaviestAddedKg: number
  bodyweight: boolean
}

export interface ProgressPoint {
  date: string
  topWeightKg: number
  estimated1RmKg: number
  volumeKg: number
}

/** One cardio move's sessions, oldest first, one per day */
export interface CardioHistory {
  exerciseId: number
  exerciseName: string
  sessions: { date: string; durationSec: number; distanceM: number | null }[]
}

export interface WeeklyVolume {
  weekStart: string
  volumeKg: number
  setCount: number
  /** Time on cardio that week; missing from older servers */
  cardioSeconds?: number
}

export interface Profile {
  id: number
  displayName: string | null
  heightCm: number | null
  bodyWeightKg: number | null
  avatarVersion: number | null
  /** Whether the user's group may see their training summary */
  shareTraining: boolean
}

/** One weigh-in; a user has at most one per date. */
export interface WeightEntry {
  date: string
  weightKg: number
}

/** Trend numbers are measured from `latest`, not from today; each is null when there is too little data. */
export interface WeightHistory {
  /** Oldest first, only the requested window */
  entries: WeightEntry[]
  latest: WeightEntry | null
  change7d: number | null
  change30d: number | null
  average7d: number | null
}

/** carbsG and fatG are null for entries logged without them. */
export interface FoodEntry {
  id: number
  entryDate: string
  name: string
  caloriesKcal: number
  proteinG: number
  carbsG: number | null
  fatG: number | null
  /** Portion in grams; the backend leaves it out for hand-typed entries and ones logged before it was stored. */
  grams?: number | null
}

export interface FoodInput {
  entryDate: string
  name: string
  caloriesKcal: number
  proteinG: number
  carbsG: number | null
  fatG: number | null
  /** Only when the user picked an amount (catalog or scanned food), to one decimal. */
  grams?: number
}

export interface NutritionGoals {
  calorieGoalKcal: number | null
  proteinGoalG: number | null
}

export interface NutritionDay {
  date: string
  entries: FoodEntry[]
  totalCaloriesKcal: number
  totalProteinG: number
  totalCarbsG: number
  totalFatG: number
  goals: NutritionGoals
}

export interface LiftGoal {
  exerciseId: number
  exerciseName: string
  bodyweight: boolean
  startKg: number
  targetKg: number
  /** Best set so far; for a bodyweight exercise the added load alone */
  currentKg: number
}

/** The training block and its goals; everything is null or empty until set. */
export interface Program {
  blockStart: string | null
  blockWeeks: number | null
  /** 1 in the block's first week; past blockWeeks once the block is over */
  currentWeek: number | null
  goals: LiftGoal[]
  weightGoal: { startKg: number | null; targetKg: number; currentKg: number | null } | null
}

/** One day's water; goalMl is null until the user sets a daily goal. */
export interface WaterDay {
  date: string
  waterMl: number
  goalMl: number | null
  glassMl: number
}

/** Built-in food list row; nutrition is per 100 g plus one typical serving. */
export interface CatalogFood {
  id: number
  category: string
  nameTr: string
  nameEn: string
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  servingG: number
  servingTr: string
  servingEn: string
}

export interface FrequentFood {
  name: string
  caloriesKcal: number
  proteinG: number
  carbsG: number | null
  fatG: number | null
  timesEaten: number
}

/** Solo/duo rank; null while unranked. */
export interface LolRank {
  tier: string
  division: string
  lp: number
  wins: number
  losses: number
}

export interface LolPlayer {
  puuid: string
  gameName: string
  tagLine: string
  platform: string
  profileIconId: number | null
  summonerLevel: number | null
  rank: LolRank | null
  recentGames: number
  recentWins: number
  /** When Riot was last asked; older data is shown when Riot is unavailable */
  refreshedAt: string | null
  /** Averages over the stored recent matches; missing from older servers */
  summary?: LolPlayerSummary | null
  /** Ranked flex; null while unranked there, missing from older servers */
  flexRank?: LolRank | null
}

/** Each value is null when no stored match has it (older matches lack the detailed numbers). */
export interface LolPlayerSummary {
  kda?: number | null
  /** 0..1 */
  killParticipation?: number | null
  csPerMinute?: number | null
  damagePerMinute?: number | null
  visionPerMinute?: number | null
}

export interface LolMatch {
  matchId: string
  queueId: number
  endedAt: string
  durationS: number
  champion: string
  position: string | null
  kills: number
  deaths: number
  assists: number
  cs: number
  damage: number
  win: boolean
  // The detailed numbers below are null for matches stored before they were collected, and missing entirely
  // from older servers
  gold?: number | null
  vision?: number | null
  champLevel?: number | null
  damageTaken?: number | null
  /** 0..1; absent in some modes */
  killParticipation?: number | null
  /** Share of the team's champion damage, 0..1 */
  damageShare?: number | null
  largestMultiKill?: number | null
  wardsPlaced?: number | null
  /** Seven Data Dragon item ids, 0 for an empty slot */
  items?: number[] | null
  /** Two numeric summoner spell keys */
  summonerSpells?: number[] | null
  gameMode?: string | null
  /** 100 blue, 200 red; missing from servers before the full matches were stored */
  teamId?: number | null
  /** LP won or lost, estimated from rank snapshots; null when unknown */
  lpChange?: number | null
}

export interface LolChampionStats {
  champion: string
  games: number
  wins: number
  kda: number
  csPerMinute?: number | null
  damagePerMinute?: number | null
}

export interface LolStreak {
  win: boolean
  count: number
}

export interface LolRoleStats {
  /** Riot's teamPosition: TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY */
  position: string | null
  games: number
  wins: number
}

export interface LolQueueStats {
  queueId: number
  games: number
  wins: number
}

export interface LolRecord {
  matchId: string
  value: number
}

export interface LolRecords {
  mostKills?: LolRecord | null
  bestKda?: LolRecord | null
  mostDamage?: LolRecord | null
  mostCs?: LolRecord | null
  /** value in seconds */
  longestGame?: LolRecord | null
  largestMultiKill?: LolRecord | null
}

export type LolRankQueue = 'SOLO' | 'FLEX'

/** One rank snapshot of a queue, stored whenever tier, division or LP changed. */
export interface LolRankPoint {
  recordedAt: string
  tier: string
  division: string
  lp: number
  /** SOLO or FLEX; missing from older servers, which only had solo */
  queue?: LolRankQueue
}

export interface LolSummary {
  games: number
  wins: number
  avgKills: number
  avgDeaths: number
  avgAssists: number
  kda: number
  csPerMinute: number
  /** Every champion in the stored games; older servers sent only the top three */
  champions: LolChampionStats[]
  /** Newest first, true for a win */
  form: boolean[]
  // Averages over the matches that have the value; null when none does, missing from older servers
  /** 0..1 */
  killParticipation?: number | null
  damagePerMinute?: number | null
  goldPerMinute?: number | null
  visionPerMinute?: number | null
  /** 0..1 */
  damageShare?: number | null
  streak?: LolStreak | null
  roles?: LolRoleStats[] | null
  queues?: LolQueueStats[] | null
  records?: LolRecords | null
}

export interface LolPlayerDetail {
  player: LolPlayer
  summary: LolSummary
  matches: LolMatch[]
  /** Highest solo/duo rank seen this season; null without one, missing from older servers */
  seasonPeak?: LolRankPoint | null
  flexSeasonPeak?: LolRankPoint | null
}

export interface LolGroupMember {
  userId: number
  displayName: string | null
  you: boolean
  owner: boolean
  joinedAt: string
  /** The member's own Riot account; null until they link one */
  player: LolPlayer | null
}

export interface LolGroup {
  name: string
  /** 10 symbols without the dash; formatInviteCode adds it for display */
  inviteCode: string
  maxMembers: number
  /** Join order, so the first member is the owner */
  members: LolGroupMember[]
}

// ---------- League deep stats (GET /lol/players/{puuid}/stats), match detail and timeline ----------

export type LolStatsQueue = 'ALL' | 'SOLO' | 'FLEX' | 'ARAM' | 'OTHER'
export type LolStatsWindow = 20 | 50 | 100

export interface LolWinCount {
  games: number
  wins: number
}

/** Averages over the filtered games; a number no game had is null. */
export interface LolDeepOverview {
  kda: number | null
  avgKills: number | null
  avgDeaths: number | null
  avgAssists: number | null
  /** 0..1 */
  killParticipation: number | null
  /** 0..1 */
  damageShare: number | null
  csPerMinute: number | null
  goldPerMinute: number | null
  damagePerMinute: number | null
  damageTakenPerMinute: number | null
  visionPerMinute: number | null
  avgWardsPlaced: number | null
  avgWardsKilled: number | null
  avgControlWards: number | null
  avgSoloKills: number | null
  /** Seconds */
  avgCcTime: number | null
  /** Time dead as a share of game time, 0..1 */
  deadShare: number | null
  damagePerGold: number | null
  objectiveDamagePerMinute: number | null
  /** 0..1 */
  firstBloodRate: number | null
  multiKills: { double: number; triple: number; quadra: number; penta: number }
  avgGameMinutes: number | null
}

export interface LolDeepChampion {
  champion: string
  games: number
  wins: number
  /** Averages per game */
  kills: number
  deaths: number
  assists: number
  kda: number
  csPerMinute: number | null
  damagePerMinute: number | null
  goldPerMinute: number | null
  visionPerMinute: number | null
  killParticipation: number | null
  damageShare: number | null
  pentas: number
  lastPlayed: string
}

export interface LolDeepRole {
  position: string | null
  games: number
  wins: number
  kda: number | null
  csPerMinute: number | null
  damagePerMinute: number | null
  visionPerMinute: number | null
}

/** A teammate seen in at least two of the games. */
export interface LolDuo {
  puuid: string
  riotName: string | null
  riotTag: string | null
  games: number
  wins: number
  /** Theirs in the games together */
  kda: number
  /** Mine in those same games */
  myKda: number
  /** Their top three */
  champions: string[]
  /** Already on the caller's follow list */
  tracked: boolean
}

export interface LolMatchup {
  /** The lane opponent's champion */
  champion: string
  games: number
  wins: number
  kda: number
  /** End of game, mine − theirs */
  avgGoldDiff: number | null
  avgCsDiff: number | null
}

export interface LolChampionCount extends LolWinCount {
  champion: string
}

export interface LolDeepStats {
  queue: LolStatsQueue
  /** The requested window */
  games: number
  gamesFound: number
  /** Games stored with both teams; duos, matchups, sides, objectives, keystones and patches count only these */
  gamesWithFullData: number
  wins: number
  overview: LolDeepOverview
  champions: LolDeepChampion[]
  roles: LolDeepRole[]
  duos: LolDuo[]
  matchups: LolMatchup[]
  enemyChampions: LolChampionCount[]
  allyChampions: LolChampionCount[]
  sides: (LolWinCount & { teamId: number })[]
  durations: (LolWinCount & { label: string })[]
  hours: (LolWinCount & { label: string })[]
  /** 1..7, Monday first */
  weekdays: (LolWinCount & { day: number })[]
  objectives: {
    avgTeamDragons: number | null
    avgTeamBarons: number | null
    avgTeamTowers: number | null
    avgTeamGrubs: number | null
    avgTeamHeralds: number | null
    firstBlood: LolWinCount
    firstTower: LolWinCount
    firstDragon: LolWinCount
    firstBaron: LolWinCount
  }
  items: (LolWinCount & { itemId: number })[]
  keystones: (LolWinCount & { keystone: number; primaryStyle: number })[]
  /** "4,14": two numeric summoner spell keys */
  spells: (LolWinCount & { spells: string })[]
  /** "14.20" */
  patches: (LolWinCount & { patch: string })[]
  /** Oldest first */
  trend: LolTrendPoint[]
}

export interface LolTrendPoint {
  matchId: string
  endedAt: string
  win: boolean
  kda: number
  csPerMinute: number | null
  damagePerMinute: number | null
  goldPerMinute: number | null
  visionPerMinute: number | null
  killParticipation: number | null
}

export interface LolMatchTeam {
  /** 100 blue, 200 red */
  teamId: number
  win: boolean
  kills: number
  towers: number
  inhibitors: number
  dragons: number
  barons: number
  heralds: number
  grubs: number
  atakhan: number
  firstBlood: boolean
  firstTower: boolean
  firstDragon: boolean
  firstBaron: boolean
  /** Numeric champion keys (champion.json "key"); -1 is no ban */
  bans: number[]
}

export interface LolMatchParticipant {
  /** 1..10; the timeline uses the same ids */
  participantId: number
  puuid: string
  riotName: string | null
  riotTag: string | null
  teamId: number
  champion: string
  champLevel: number
  position: string | null
  kills: number
  deaths: number
  assists: number
  cs: number
  gold: number
  damage: number
  damageTaken: number
  damageObjectives: number
  damageBuildings: number
  healing: number
  shielding: number
  /** Seconds */
  ccTime: number
  /** Seconds */
  timeDead: number
  visionScore: number
  wardsPlaced: number
  wardsKilled: number
  controlWards: number
  doubleKills: number
  tripleKills: number
  quadraKills: number
  pentaKills: number
  firstBlood: boolean
  soloKills: number | null
  killParticipation: number | null
  damageShare: number | null
  /** Seven ids, 0 empty, the last one the trinket */
  items: number[]
  spells: number[]
  keystone: number | null
  primaryStyle: number | null
  secondaryStyle: number | null
  win: boolean
  tracked: boolean
  /** LP this game moved for a followed player, when it could be estimated; missing from older servers */
  lpChange?: number | null
}

export interface LolMatchDetail {
  matchId: string
  queueId: number
  gameMode: string | null
  /** "14.20.123.4567" */
  gameVersion: string | null
  endedAt: string
  durationS: number
  teams: LolMatchTeam[]
  participants: LolMatchParticipant[]
  timelineAvailable: boolean
}

export interface LolTimelineSnapshot {
  gold: number
  cs: number
  xp: number
  level: number
}

export interface LolTimeline {
  matchId: string
  /** Team gold per minute */
  minutes: { minute: number; blueGold: number; redGold: number }[]
  participants: {
    participantId: number
    at10: LolTimelineSnapshot | null
    at15: LolTimelineSnapshot | null
    /** Per minute */
    gold: number[]
  }[]
}

// ---------- Mastery and live games ----------

export interface LolChampionMastery {
  /** Data Dragon's numeric champion key */
  championId: number
  level: number
  points: number
  lastPlayed: string | null
}

export interface LolMastery {
  /** Sum of every champion's mastery level; null until a refresh fetched mastery */
  score: number | null
  totalPoints: number | null
  refreshedAt: string | null
  /** Top champions by points */
  champions: LolChampionMastery[]
}

export interface LolLiveParticipant {
  puuid: string | null
  riotName: string | null
  riotTag: string | null
  teamId: number
  championId: number
  spells: number[]
  keystone: number | null
  primaryStyle: number | null
  secondaryStyle: number | null
  /** Solo/duo rank when the server already knew the player; null for the others */
  rank: LolRank | null
  /** The viewer can open this player's page */
  tracked: boolean
  bot: boolean
}

export interface LolLiveGame {
  gameId: number
  gameMode: string | null
  queueId: number | null
  /** Epoch milliseconds; 0 while the game is loading */
  gameStartTime: number
  /** Seconds since the start when Riot was asked */
  gameLengthS: number
  /** Epoch milliseconds when Riot was asked */
  fetchedAt: number
  participants: LolLiveParticipant[]
  /** championId -1 is a skipped ban */
  bans: { championId: number; teamId: number }[]
}

export interface LolGroupLiveMember {
  userId: number
  puuid: string
  /** null: not asked this time (the shared Riot budget ran low) */
  inGame: boolean | null
  queueId: number | null
  gameMode: string | null
  gameStartTime: number | null
  gameLengthS: number | null
  fetchedAt: number | null
  championId: number | null
}

export interface LolGroupLive {
  members: LolGroupLiveMember[]
}

/** Two group members who played in the same match on the same team. */
export interface LolGroupDuo {
  a: { userId: number; displayName: string | null }
  b: { userId: number; displayName: string | null }
  games: number
  wins: number
}

export type BigLift ='Bench Press' | 'Squat' | 'Deadlift' | 'Overhead Press'

export interface LiftBest {
  exercise: BigLift
  /** All-time best estimated 1RM; null when the member never logged the lift */
  estimated1rmKg: number | null
}

/**
 * One member of the group's training comparison. A member who did not opt in arrives as only
 * { displayName, shares: false }; the numbers are left out of the JSON, not zeroed. The caller always gets
 * their own numbers, with shares saying whether the others can see them.
 */
export interface GroupTrainingMember {
  userId?: number
  displayName?: string | null
  you?: boolean
  shares: boolean
  workouts?: number
  totalVolumeKg?: number
  sets?: number
  weekStreak?: number
  best?: LiftBest[]
}

/** Workouts dated from..to (both inclusive); members in join order. */
export interface GroupTraining {
  days: 7 | 30
  from: string
  to: string
  members: GroupTrainingMember[]
}

export interface ApiErrorBody {
  status: number
  message?: string
  fieldErrors?: Record<string, string>
}
