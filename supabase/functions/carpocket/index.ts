// CarPocket : seul point qui détient la clé GitHub et les droits d'administration.
// À déployer avec « Verify JWT » désactivé : chaque action vérifie ici la connexion.

const REPO = "juancullati-web/CarPocket";
const ALLOWED_ORIGINS = ["https://carpocket.inzight.fr", "https://juancullati-web.github.io", "http://localhost:8765"];
const LOGIN_DOMAIN = "users.carpocket.example";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const GITHUB_KEY = Deno.env.get("GH_ACTIONS_TOKEN") ?? "";

function serverKey(): string {
  try {
    const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    if (key) return key;
  } catch { /* on passe à l'ancienne variable */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

function publicKey(): string {
  try {
    const key = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
    if (key) return key;
  } catch { /* on passe à l'ancienne variable */ }
  return Deno.env.get("SUPABASE_ANON_KEY")!;
}

/** Les nouvelles clés ne vont que dans « apikey » ; l'ancien format va aussi dans Authorization. */
function serverHeaders(): Record<string, string> {
  const key = serverKey();
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

async function currentUser(request: Request): Promise<{ id: string; role: string; username: string } | null> {
  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  const auth = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: publicKey(), Authorization: authorization },
  });
  if (!auth.ok) return null;
  const { id } = await auth.json();
  const rows = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${id}&select=id,role,username`, {
    headers: serverHeaders(),
  });
  if (!rows.ok) return null;
  const [profile] = await rows.json();
  return profile ?? null;
}

async function github(path: string, options: RequestInit = {}): Promise<Response> {
  return fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "CarPocket",
      Authorization: `Bearer ${GITHUB_KEY}`,
      "Content-Type": "application/json",
    },
  });
}

const SPEC_KEYS = ["engine", "power", "torque", "transmission", "layout", "top_speed", "zero_100", "weight", "length", "width", "height", "wheelbase", "body", "production", "designer", "assembly"];

/** Les corrections d'une fiche : seulement les champs connus, en texte court. */
function validChanges(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, text]) => SPEC_KEYS.includes(key) && typeof text === "string" && text.length <= 200);
}

function runRobot(workflow: string, name: string): Promise<Response> {
  return github(`/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: "main", inputs: { name } }),
  });
}

function validTitle(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200;
}

function validUsername(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9_-]{2,30}$/.test(value);
}

function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 10 && value.length <= 72;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/.test(value);
}

/** La voiture doit être dans la collection du demandeur : on ne lance pas le robot pour rien. */
async function inDeck(userId: string, title: string): Promise<boolean> {
  const url = `${SUPABASE_URL}/rest/v1/deck_items?user_id=eq.${userId}&title=eq.${encodeURIComponent(title)}&select=title`;
  const rows = await fetch(url, { headers: serverHeaders() });
  return rows.ok && (await rows.json()).length > 0;
}

const PHOTOS_URL = `${SUPABASE_URL}/storage/v1/object`;

async function removePhotos(paths: string[]): Promise<void> {
  if (!paths.length) return;
  await fetch(`${PHOTOS_URL}/user-photos`, {
    method: "DELETE",
    headers: serverHeaders(),
    body: JSON.stringify({ prefixes: paths }),
  });
}

/** Efface tout le dossier de photos d'un compte supprimé. */
async function removeUserPhotos(userId: string): Promise<void> {
  for (let page = 0; page < 20; page += 1) {
    const response = await fetch(`${PHOTOS_URL}/list/user-photos`, {
      method: "POST",
      headers: serverHeaders(),
      body: JSON.stringify({ prefix: userId, limit: 100 }),
    });
    if (!response.ok) return;
    const files: { name: string }[] = await response.json();
    if (!files.length) return;
    await removePhotos(files.map((file) => `${userId}/${file.name}`));
  }
}

/** Efface les photos personnelles liées à une fiche retirée du catalogue. */
async function removeSheetPhotos(title: string): Promise<void> {
  const url = `${SUPABASE_URL}/rest/v1/deck_items?title=eq.${encodeURIComponent(title)}&select=custom_photos`;
  const rows = await fetch(url, { headers: serverHeaders() });
  if (!rows.ok) return;
  const items: { custom_photos: string[] }[] = await rows.json();
  await removePhotos(items.flatMap((item) => item.custom_photos));
}

type Answer = { status: number; body: Record<string, unknown> };

/** Traduit le refus du service de comptes, et le garde dans les journaux. */
async function authFailure(response: Response, fallback: string): Promise<Answer> {
  const detail = await response.json().catch(() => ({}));
  const code = detail.error_code ?? detail.code ?? response.status;
  console.error("Refus du service de comptes", response.status, code);
  if (code === "email_exists" || code === "user_already_exists") {
    return { status: 400, body: { error: "Cet identifiant existe déjà." } };
  }
  if (code === "weak_password") {
    return { status: 400, body: { error: "Ce mot de passe est trop faible. Choisis-en un plus long ou moins courant." } };
  }
  return { status: 400, body: { error: `${fallback} (code : ${code})` } };
}

/** Une fiche que plus personne n'a disparaît, sauf si l'admin l'a corrigée ou si elle attend dans la réserve. */
async function releaseSheet(title: string): Promise<Answer> {
  const rows = await fetch(`${SUPABASE_URL}/rest/v1/deck_items?title=eq.${encodeURIComponent(title)}&select=title&limit=1`, { headers: serverHeaders() });
  if (!rows.ok) return { status: 502, body: { error: "La vérification a échoué." } };
  if ((await rows.json()).length) return { status: 200, body: { kept: "in-deck" } };
  const response = await fetch(`https://carpocket.inzight.fr/cars.json?t=${Date.now()}`);
  if (!response.ok) return { status: 502, body: { error: "Le catalogue est injoignable." } };
  const cars: { slug: string; name: string; wikipedia_title?: string; reserve?: boolean; specs?: Record<string, { corrected?: boolean }> }[] = await response.json();
  const car = cars.find((entry) => (entry.wikipedia_title || entry.name) === title);
  if (!car) return { status: 200, body: { kept: "unknown" } };
  if (car.reserve) return { status: 200, body: { kept: "reserve" } };
  if (Object.values(car.specs ?? {}).some((spec) => spec.corrected)) return { status: 200, body: { kept: "corrected" } };
  const robot = await runRobot("remove-car.yml", car.slug);
  return robot.ok ? { status: 200, body: { removing: true } } : { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
}

/* Les boosters : seul le serveur tire, pour qu'on ne puisse pas relancer jusqu'à obtenir mieux. */
const BOOSTER_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LOW_STOCK = 9;
type ReserveCar = { name: string; wikipedia_title?: string; reserve?: boolean; reserve_kind?: string };
type Booster = { id: string; titles: string[]; seen_again: string[]; drawn_at: string; opened_at: string | null; earned?: boolean };
const titleOfCar = (car: ReserveCar) => car.wikipedia_title || car.name;

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function rest(path: string, options: RequestInit = {}): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...options, headers: { ...serverHeaders(), ...(options.headers ?? {}) } });
}

async function reserveStock(): Promise<{ cars: ReserveCar[]; inDecks: Set<string> } | null> {
  const [catalog, decks] = await Promise.all([
    fetch(`https://carpocket.inzight.fr/cars.json?t=${Date.now()}`),
    rest("deck_items?select=title&limit=100000"),
  ]);
  if (!catalog.ok || !decks.ok) return null;
  const cars: ReserveCar[] = await catalog.json();
  const rows: { title: string }[] = await decks.json();
  return { cars: cars.filter((car) => car.reserve), inDecks: new Set(rows.map((row) => row.title)) };
}

async function growReserveIfNeeded(remaining: number): Promise<void> {
  if (remaining >= LOW_STOCK) return;
  const runs = await github("/actions/workflows/grow-reserve.yml/runs?status=in_progress&per_page=1");
  if (!runs.ok || (await runs.json()).total_count > 0) return;
  await github("/actions/workflows/grow-reserve.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
}

const BOOSTER_FIELDS = "id,titles,seen_again,drawn_at,opened_at,earned";
/* Les boosters gagnés aux jeux : 2 par jour au plus, le jour compté à l'heure de Paris. */
const EARNED_PER_DAY = 2;
const parisDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function boosterAccount(userId: string): Promise<boolean> {
  const profile = await rest(`profiles?id=eq.${userId}&select=booster_enabled,role`);
  const [account] = profile.ok ? await profile.json() : [];
  return Boolean(account?.booster_enabled) && account.role !== "admin";
}

async function earnedToday(userId: string): Promise<number | null> {
  // Places 1 et 2 : les boosters gagnés aux jeux. La place 3 est celle du booster de série.
  const response = await rest(`boosters?user_id=eq.${userId}&earned=is.true&earned_day=eq.${parisDay()}&earned_slot=lte.2&select=id`);
  return response.ok ? (await response.json()).length : null;
}

/** Tire 3 voitures de la réserve : jamais déjà vues ni dans le deck, tant qu'il en reste. */
async function drawTitles(boosters: Booster[], rare = false): Promise<{ titles: string[]; again: string[] } | "unreachable" | "empty"> {
  const stock = await reserveStock();
  if (!stock) return "unreachable";
  const seenOldestFirst = [...boosters].reverse().flatMap((booster) => booster.titles);
  const seen = new Set(seenOldestFirst);
  const fresh = shuffled(stock.cars.filter((car) => !seen.has(titleOfCar(car)) && !stock.inDecks.has(titleOfCar(car))));
  const discoveries = fresh.filter((car) => car.reserve_kind !== "remarkable");
  const remarkable = fresh.filter((car) => car.reserve_kind === "remarkable");
  // Le booster remarquable de la boutique : au moins 2 voitures remarquables, toutes inédites.
  if (rare) {
    if (remarkable.length < 2) return "empty";
    const third = discoveries[0] ?? remarkable[2];
    if (!third) return "empty";
    await growReserveIfNeeded(fresh.length - 3);
    return { titles: [titleOfCar(third), titleOfCar(remarkable[1]), titleOfCar(remarkable[0])], again: [] };
  }
  const picked = [...discoveries.slice(0, 2)];
  const finale = remarkable[0] ?? fresh.find((car) => !picked.includes(car));
  const chosen = picked.map(titleOfCar);
  if (finale) chosen.push(titleOfCar(finale));
  // Plus rien de nouveau : les voitures passées reviennent, les plus anciennes d'abord.
  // Celles d'un booster encore fermé ne reviennent pas : elles y attendent déjà.
  const waiting = new Set(boosters.filter((booster) => !booster.opened_at).flatMap((booster) => booster.titles));
  const again: string[] = [];
  const available = new Set(stock.cars.map(titleOfCar));
  for (const title of seenOldestFirst) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(title) && !again.includes(title) && !waiting.has(title) && !stock.inDecks.has(title) && available.has(title)) {
      chosen.unshift(title);
      again.push(title);
    }
  }
  await growReserveIfNeeded(fresh.length - (chosen.length - again.length));
  return chosen.length < 3 ? "empty" : { titles: chosen.slice(-3), again };
}

async function pastBoosters(userId: string): Promise<Booster[] | null> {
  const past = await rest(`boosters?user_id=eq.${userId}&select=${BOOSTER_FIELDS}&order=drawn_at.desc`);
  return past.ok ? await past.json() : null;
}

async function boosterCurrent(userId: string): Promise<Answer> {
  if (!(await boosterAccount(userId))) return { status: 200, body: { enabled: false } };
  const boosters = await pastBoosters(userId);
  if (!boosters) return { status: 502, body: { error: "Les boosters sont injoignables." } };
  const today = await earnedToday(userId);
  const extra = { earned_today: today ?? 0, earned_limit: EARNED_PER_DAY };
  // Les boosters gagnés et encore fermés attendent dans le deck, du plus ancien au plus récent.
  const earnedWaiting = boosters.filter((booster) => booster.earned && !booster.opened_at).reverse();
  const weekly = boosters.filter((booster) => !booster.earned);
  const latest = weekly[0];
  const answer = (booster: Booster | null, more: Record<string, unknown> = {}): Answer => {
    const waiting = [...(booster ? [booster] : []), ...earnedWaiting];
    return { status: 200, body: { enabled: true, booster: waiting[0] ?? null, waiting, ...extra, ...more } };
  };
  if (latest && !latest.opened_at) return answer(latest);
  if (latest && Date.now() - Date.parse(latest.opened_at as string) < BOOSTER_WEEK_MS) {
    return answer(null, { next_at: new Date(Date.parse(latest.opened_at as string) + BOOSTER_WEEK_MS).toISOString() });
  }
  const drawn = await drawTitles(boosters);
  if (drawn === "unreachable") return { status: 502, body: { error: "Le catalogue est injoignable." } };
  if (drawn === "empty") return answer(null, { empty: true });
  const created = await rest(`boosters?select=${BOOSTER_FIELDS}`, {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ user_id: userId, titles: drawn.titles, seen_again: drawn.again }),
  });
  if (created.ok) return answer((await created.json())[0]);
  // Deux tirages simultanés : l'index unique n'en garde qu'un, et c'est celui-là qu'on renvoie.
  const waiting = await rest(`boosters?user_id=eq.${userId}&opened_at=is.null&earned=is.false&select=${BOOSTER_FIELDS}`);
  const [existing] = waiting.ok ? await waiting.json() : [];
  return existing ? answer(existing) : { status: 502, body: { error: "Le tirage a échoué." } };
}

/* Les pièces des jeux, tenues ici. Le jeu tourne dans le navigateur : le serveur ne peut pas revoir
   la partie, mais il refuse l'impossible. Une seule partie ouverte à la fois, une durée minimale,
   un plafond par jeu et par jour : tricher ne fait pas gagner plus vite que jouer. */
const BOOSTER_PRICE = 300;
// Exactement 2 boosters par jour : au-delà, on joue pour le plaisir, sans faire de réserve.
const DAILY_COINS = 2 * BOOSTER_PRICE;
const GAMES: Record<string, { min: number; max: number }> = {
  drag: { min: 8, max: 120 },
  sprint: { min: 35, max: 120 },
  daily: { min: 8, max: 220 },
  battle: { min: 20, max: 60 },
  higher: { min: 2, max: 150 },
  chrono: { min: 15, max: 60 },
  // Devine la voiture : 10 photos, 6 pièces par bonne réponse.
  guess: { min: 15, max: 60 },
};

/** Minuit à Paris, en heure universelle. */
function parisMidnight(): string {
  const now = new Date();
  const paris = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Paris" }));
  return new Date(Date.parse(`${parisDay()}T00:00:00Z`) - (paris.getTime() - now.getTime())).toISOString();
}

async function walletAdd(userId: string, delta: number): Promise<number | null> {
  const response = await rest("rpc/wallet_add", { method: "POST", body: JSON.stringify({ p_user: userId, p_delta: delta }) });
  if (!response.ok) return null;
  const balance = await response.json();
  return typeof balance === "number" ? balance : null;
}

async function walletBalance(userId: string): Promise<number> {
  const response = await rest(`wallets?user_id=eq.${userId}&select=coins`);
  const [wallet] = response.ok ? await response.json() : [];
  return wallet?.coins ?? 0;
}

/** Les pièces gagnées aujourd'hui (heure de Paris), parties par parties. */
async function sessionsToday(userId: string): Promise<{ game: string; coins: number }[]> {
  const today = await rest(`game_sessions?user_id=eq.${userId}&finished_at=gte.${parisMidnight()}&select=game,coins`);
  return today.ok ? await today.json() : [];
}

/** La série de jours : son bonus du jour compte dans le plafond quotidien. */
async function streakToday(userId: string): Promise<{ length: number; bonus: number }> {
  const response = await rest(`streaks?user_id=eq.${userId}&select=last_day,length,bonus`);
  const [streak] = response.ok ? await response.json() : [];
  if (!streak?.last_day) return { length: 0, bonus: 0 };
  const today = parisDay();
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  if (streak.last_day === today) return { length: streak.length, bonus: streak.bonus };
  return { length: streak.last_day === yesterday ? streak.length : 0, bonus: 0 };
}

async function wallet(userId: string): Promise<Answer> {
  const [coins, rows, streak] = await Promise.all([walletBalance(userId), sessionsToday(userId), streakToday(userId)]);
  const today = rows.reduce((sum, row) => sum + row.coins, 0) + streak.bonus;
  return { status: 200, body: { coins, today, daily_limit: DAILY_COINS, streak: streak.length } };
}

const STREAK_BOOSTER_DAYS = 7;

/** Revenir chaque jour : le serveur note le jour et verse le bonus, une fois par jour. */
async function streakClaim(userId: string): Promise<Answer> {
  const response = await rest("rpc/streak_claim", { method: "POST", body: JSON.stringify({ p_user: userId, p_daily: DAILY_COINS }) });
  if (!response.ok) return { status: 502, body: { error: "La série n'a pas pu être notée." } };
  const result = await response.json();
  // Tous les 7 jours de série, un booster offert, une seule fois (l'index unique garde la place 3 du jour).
  let booster = false;
  if (result.claimed && result.length % STREAK_BOOSTER_DAYS === 0 && (await boosterAccount(userId))) {
    const boosters = await pastBoosters(userId);
    const drawn = boosters ? await drawTitles(boosters) : "unreachable";
    if (typeof drawn === "object") {
      const created = await rest("boosters", {
        method: "POST",
        body: JSON.stringify({ user_id: userId, titles: drawn.titles, seen_again: drawn.again, earned: true, earned_day: parisDay(), earned_slot: 3 }),
      });
      booster = created.ok;
    }
  }
  // Parrainage : à 3 jours de série du filleul, un booster offert à lui et à son parrain, une seule fois.
  let referral = false;
  if (result.claimed && result.length >= REFERRAL_STREAK) {
    const taken = await rest("rpc/referral_take", { method: "POST", body: JSON.stringify({ p_user: userId }) });
    const sponsor = taken.ok ? await taken.json() : null;
    if (typeof sponsor === "string" && validId(sponsor)) {
      referral = await giftBooster(userId);
      await giftBooster(sponsor);
    }
  }
  return { status: 200, body: { ...result, booster, referral, coins: await walletBalance(userId) } };
}

const REFERRAL_STREAK = 3;

/** Un booster offert (parrainage) : place 5 du jour, sans limite. Rien si le compte n'a pas les boosters. */
async function giftBooster(userId: string): Promise<boolean> {
  if (!(await boosterAccount(userId))) return false;
  const boosters = await pastBoosters(userId);
  const drawn = boosters ? await drawTitles(boosters) : "unreachable";
  if (typeof drawn !== "object") return false;
  const created = await rest("boosters", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, titles: drawn.titles, seen_again: drawn.again, earned: true, earned_day: parisDay(), earned_slot: 5 }),
  });
  return created.ok;
}

/* L'inscription par identifiant et mot de passe : sans connexion, donc bornée par adresse et par heure.
   Le compte est créé par le serveur, seul autorisé à le faire (garde-fou guard_new_user de la base). */
const SIGNUPS_PER_IP = 5;
const SIGNUPS_PER_HOUR = 60;

async function hashed(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`carpocket:${text}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function signUp(request: Request, input: Record<string, unknown>): Promise<Answer> {
  // Un champ invisible aux humains : un robot qui le remplit n'obtient rien.
  if (input.website) return { status: 400, body: { error: "Inscription refusée." } };
  const username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  if (!validUsername(username)) return { status: 400, body: { error: "Identifiant invalide : 2 à 30 lettres minuscules, chiffres, - ou _." } };
  if (!validPassword(input.password)) return { status: 400, body: { error: "Le mot de passe doit faire au moins 10 caractères." } };
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnue";
  const ipHash = await hashed(ip);
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  const [mine, all, taken] = await Promise.all([
    rest(`signup_attempts?ip_hash=eq.${ipHash}&created_at=gte.${since}&select=ip_hash`),
    rest(`signup_attempts?created_at=gte.${since}&select=ip_hash`),
    rest(`profiles?username=eq.${encodeURIComponent(username)}&select=id`),
  ]);
  if (!mine.ok || !all.ok || !taken.ok) return { status: 502, body: { error: "L'inscription ne répond pas. Réessaie dans un instant." } };
  if ((await mine.json()).length >= SIGNUPS_PER_IP) return { status: 429, body: { error: "Trop d'inscriptions depuis cette connexion. Réessaie dans une heure." } };
  if ((await all.json()).length >= SIGNUPS_PER_HOUR) return { status: 429, body: { error: "Beaucoup d'inscriptions en ce moment. Réessaie un peu plus tard." } };
  if ((await taken.json()).length) return { status: 400, body: { error: "Cet identifiant existe déjà." } };
  await rest("signup_attempts", { method: "POST", body: JSON.stringify({ ip_hash: ipHash }) });
  const response = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: serverHeaders(),
    body: JSON.stringify({ email: `${username}@${LOGIN_DOMAIN}`, password: input.password, email_confirm: true, app_metadata: { carpocket: "ok" } }),
  });
  return response.ok ? { status: 200, body: { created: true } } : await authFailure(response, "Ton compte n'a pas pu être créé.");
}

async function gameStart(userId: string, game: unknown): Promise<Answer> {
  if (typeof game !== "string" || !GAMES[game]) return { status: 400, body: { error: "Jeu inconnu." } };
  // Une nouvelle partie ferme la précédente, sans gain : pas de parties menées en parallèle.
  await rest(`game_sessions?user_id=eq.${userId}&finished_at=is.null`, { method: "PATCH", body: JSON.stringify({ finished_at: new Date().toISOString() }) });
  const created = await rest("game_sessions?select=id", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ user_id: userId, game }) });
  if (!created.ok) return { status: 502, body: { error: "La partie n'a pas pu être ouverte." } };
  return { status: 200, body: { session: (await created.json())[0].id } };
}

/* Les classements : l'épreuve doit correspondre à la partie ouverte, et le résultat rester possible. */
const BOARDS: Record<string, string[]> = { drag: ["drag"], sprint: ["sprint"], daily: ["drag", "sprint"], higher: ["higher"], chrono: ["chrono"], battle: ["battle"], guess: ["guess"] };

async function recordScore(userId: string, game: string, seconds: number, score: unknown): Promise<{ board: string; best: number } | null> {
  if (!score || typeof score !== "object" || seconds < GAMES[game].min) return null;
  const { board, value, car } = score as Record<string, unknown>;
  if (typeof board !== "string" || !BOARDS[game]?.includes(board)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  // Un temps ne peut pas dépasser la durée réelle de la partie, ni descendre sous un plancher.
  if (board === "drag" && (number < 5 || number > seconds)) return null;
  if (board === "sprint" && (number < 25 || number > seconds)) return null;
  if (board === "higher" && (!Number.isInteger(number) || number > Math.floor(seconds / 1.5))) return null;
  if (board === "chrono" && (!Number.isInteger(number) || number > 20)) return null;
  if (board === "battle" && number !== 1) return null;
  // 10 photos, 100 points au plus chacune.
  if (board === "guess" && (!Number.isInteger(number) || number > 1000)) return null;
  const slug = typeof car === "string" && /^[a-z0-9-]{1,120}$/.test(car) && (board === "drag" || board === "sprint") ? car : null;
  const response = await rest("rpc/game_record", { method: "POST", body: JSON.stringify({ p_user: userId, p_board: board, p_value: Math.round(number * 1000) / 1000, p_car: slug }) });
  if (!response.ok) return null;
  return { board, best: Number(await response.json()) };
}

async function gameFinish(userId: string, input: Record<string, unknown>): Promise<Answer> {
  if (!validId(input.session)) return { status: 400, body: { error: "Partie invalide." } };
  const asked = Number.isInteger(input.coins) ? Math.max(0, input.coins as number) : 0;
  const found = await rest(`game_sessions?id=eq.${input.session}&user_id=eq.${userId}&finished_at=is.null&select=game,started_at`);
  const [session] = found.ok ? await found.json() : [];
  if (!session) return { status: 409, body: { error: "Cette partie est déjà comptée.", granted: 0, coins: await walletBalance(userId) } };
  const rule = GAMES[session.game];
  const seconds = (Date.now() - Date.parse(session.started_at)) / 1000;
  let cap = seconds < rule.min ? 0 : rule.max;
  // Plus ou moins : 5 pièces par bonne réponse, et une réponse prend au moins 1,5 seconde.
  if (session.game === "higher") cap = Math.min(cap, Math.floor(seconds / 1.5) * 5);
  // Le bonus du défi du jour ne compte qu'une fois par jour.
  const [rows, streak] = await Promise.all([sessionsToday(userId), streakToday(userId)]);
  if (session.game === "daily" && rows.some((row) => row.game === "daily" && row.coins > GAMES.drag.max)) cap = Math.min(cap, GAMES.drag.max);
  const earnedToday = rows.reduce((sum, row) => sum + row.coins, 0) + streak.bonus;
  const granted = Math.max(0, Math.min(asked, cap, DAILY_COINS - earnedToday));
  const closed = await rest(`game_sessions?id=eq.${input.session}&user_id=eq.${userId}&finished_at=is.null&select=id`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ finished_at: new Date().toISOString(), coins: granted }),
  });
  // Deux clôtures simultanées : une seule passe.
  if (!closed.ok || !(await closed.json()).length) return { status: 409, body: { error: "Cette partie est déjà comptée.", granted: 0, coins: await walletBalance(userId) } };
  const [balance, record] = await Promise.all([
    granted ? walletAdd(userId, granted) : walletBalance(userId),
    recordScore(userId, session.game, seconds, input.score),
  ]);
  const reason = granted >= asked ? null : seconds < rule.min ? "too-fast" : earnedToday + granted >= DAILY_COINS ? "daily-cap" : "capped";
  return { status: 200, body: { granted, coins: balance ?? 0, reason, today: earnedToday + granted, daily_limit: DAILY_COINS, record } };
}

/* Un booster gagné aux jeux : 300 pièces prises sur le solde du serveur, 2 par jour au plus.
   La limite quotidienne est tenue ici, puis par l'index unique de la base. */
async function boosterEarn(userId: string): Promise<Answer> {
  if (!(await boosterAccount(userId))) return { status: 403, body: { error: "Les boosters ne sont pas encore ouverts sur ton compte." } };
  const today = await earnedToday(userId);
  if (today === null) return { status: 502, body: { error: "Les boosters sont injoignables." } };
  if (today >= EARNED_PER_DAY) return { status: 429, body: { error: "Tu as déjà gagné tes 2 boosters aujourd'hui. Reviens demain !", earned_today: today, earned_limit: EARNED_PER_DAY } };
  const boosters = await pastBoosters(userId);
  if (!boosters) return { status: 502, body: { error: "Les boosters sont injoignables." } };
  const paid = await walletAdd(userId, -BOOSTER_PRICE);
  if (paid === null) return { status: 402, body: { error: `Il te faut ${BOOSTER_PRICE} pièces pour un booster.`, coins: await walletBalance(userId) } };
  const refund = async () => await walletAdd(userId, BOOSTER_PRICE);
  const drawn = await drawTitles(boosters);
  if (drawn === "unreachable") { await refund(); return { status: 502, body: { error: "Le catalogue est injoignable." } }; }
  if (drawn === "empty") { await refund(); return { status: 409, body: { error: "La réserve est vide pour le moment : réessaie un peu plus tard." } }; }
  const created = await rest(`boosters?select=${BOOSTER_FIELDS}`, {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ user_id: userId, titles: drawn.titles, seen_again: drawn.again, earned: true, earned_day: parisDay(), earned_slot: today + 1 }),
  });
  // Deux demandes simultanées visent la même place : la base n'en accepte qu'une, l'autre est remboursée.
  if (!created.ok) {
    const coins = await refund();
    return { status: 409, body: { error: "Ce booster vient déjà d'être tiré. Recharge la page.", earned_today: today + 1, earned_limit: EARNED_PER_DAY, coins } };
  }
  return { status: 200, body: { booster: (await created.json())[0], earned_today: today + 1, earned_limit: EARNED_PER_DAY, coins: paid } };
}

/* La boutique : les pièces du solde contre des boosters. Le classique passe par booster-earn (2 par jour) ;
   le remarquable coûte 900 pièces, 1 par semaine (du lundi au dimanche, heure de Paris), place 4 du jour. */
const RARE_PRICE = 900;

/** Le lundi de la semaine en cours, heure de Paris. */
function parisWeek(): string {
  const today = new Date(`${parisDay()}T12:00:00Z`);
  const shift = (today.getUTCDay() + 6) % 7;
  return new Date(today.getTime() - shift * 86400000).toISOString().slice(0, 10);
}

async function rareThisWeek(userId: string): Promise<boolean | null> {
  const response = await rest(`boosters?user_id=eq.${userId}&earned_slot=eq.4&earned_week=eq.${parisWeek()}&select=id`);
  return response.ok ? (await response.json()).length > 0 : null;
}

async function shop(userId: string): Promise<Answer> {
  const [coins, today, rare, enabled] = await Promise.all([walletBalance(userId), earnedToday(userId), rareThisWeek(userId), boosterAccount(userId)]);
  const next = new Date(Date.parse(`${parisWeek()}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
  return { status: 200, body: { enabled, coins, classic: { price: BOOSTER_PRICE, today: today ?? 0, limit: EARNED_PER_DAY }, rare: { price: RARE_PRICE, bought: Boolean(rare), next_week: next } } };
}

async function buyRare(userId: string): Promise<Answer> {
  if (!(await boosterAccount(userId))) return { status: 403, body: { error: "Les boosters ne sont pas encore ouverts sur ton compte." } };
  const bought = await rareThisWeek(userId);
  if (bought === null) return { status: 502, body: { error: "La boutique est injoignable." } };
  if (bought) return { status: 429, body: { error: "Tu as déjà pris ton booster remarquable cette semaine. Il revient lundi." } };
  const boosters = await pastBoosters(userId);
  if (!boosters) return { status: 502, body: { error: "Les boosters sont injoignables." } };
  const paid = await walletAdd(userId, -RARE_PRICE);
  if (paid === null) return { status: 402, body: { error: `Il te faut ${RARE_PRICE} pièces pour ce booster.`, coins: await walletBalance(userId) } };
  const refund = async () => await walletAdd(userId, RARE_PRICE);
  const drawn = await drawTitles(boosters, true);
  if (drawn === "unreachable") { await refund(); return { status: 502, body: { error: "Le catalogue est injoignable." } }; }
  if (drawn === "empty") { await refund(); return { status: 409, body: { error: "Plus assez de voitures remarquables pour le moment : réessaie un peu plus tard." } }; }
  const created = await rest(`boosters?select=${BOOSTER_FIELDS}`, {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ user_id: userId, titles: drawn.titles, seen_again: [], earned: true, earned_day: parisDay(), earned_slot: 4, earned_week: parisWeek() }),
  });
  // Deux achats simultanés : l'index unique de la semaine n'en garde qu'un, l'autre est remboursé.
  if (!created.ok) {
    const coins = await refund();
    return { status: 409, body: { error: "Ce booster vient déjà d'être acheté. Recharge la page.", coins } };
  }
  return { status: 200, body: { booster: (await created.json())[0], coins: paid } };
}

async function memberAction(user: { id: string; role: string }, action: string, input: Record<string, unknown>): Promise<Answer | null> {
  if (action === "booster-current") return await boosterCurrent(user.id);
  if (action === "booster-earn") return await boosterEarn(user.id);
  if (action === "game-start") return await gameStart(user.id, input.game);
  if (action === "game-finish") return await gameFinish(user.id, input);
  if (action === "wallet") return await wallet(user.id);
  if (action === "shop") return await shop(user.id);
  if (action === "booster-buy") return await buyRare(user.id);
  if (action === "streak") return user.role === "admin" ? { status: 200, body: { length: 0, bonus: 0 } } : await streakClaim(user.id);
  if (action === "booster-open") {
    if (!validId(input.id)) return { status: 400, body: { error: "Booster invalide." } };
    const response = await rest(`boosters?id=eq.${input.id}&user_id=eq.${user.id}&opened_at=is.null`, {
      method: "PATCH",
      body: JSON.stringify({ opened_at: new Date().toISOString() }),
    });
    return response.ok ? { status: 200, body: { opened: true } } : { status: 502, body: { error: "L'ouverture n'a pas pu être enregistrée." } };
  }
  if (action === "release-sheet") {
    if (!validTitle(input.title)) return { status: 400, body: { error: "Nom de voiture invalide." } };
    return await releaseSheet(input.title);
  }
  if (action === "request-car") {
    if (!validTitle(input.title)) return { status: 400, body: { error: "Nom de voiture invalide." } };
    if (!(await inDeck(user.id, input.title))) return { status: 403, body: { error: "Cette voiture n'est pas dans ta collection." } };
    const response = await runRobot("add-car.yml", input.title);
    return response.ok
      ? { status: 200, body: { started: true } }
      : { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
  }
  if (action === "car-status") {
    if (!validTitle(input.title)) return { status: 400, body: { error: "Nom de voiture invalide." } };
    const response = await github("/actions/runs?event=workflow_dispatch&per_page=30");
    if (!response.ok) return { status: 502, body: { error: "GitHub ne répond pas." } };
    const { workflow_runs: runs } = await response.json();
    const run = runs.find((r: { display_title: string }) => r.display_title === `Ajout de ${input.title}`);
    return {
      status: 200,
      body: { found: Boolean(run), failed: Boolean(run && run.status === "completed" && run.conclusion === "failure") },
    };
  }
  return null;
}

async function adminAction(action: string, input: Record<string, unknown>, self: { id: string }): Promise<Answer | null> {
  const authUrl = `${SUPABASE_URL}/auth/v1/admin/users`;
  if (action === "create-user") {
    if (!validUsername(input.username)) return { status: 400, body: { error: "Identifiant invalide : 2 à 30 lettres minuscules, chiffres, - ou _." } };
    if (!validPassword(input.password)) return { status: 400, body: { error: "Le mot de passe doit faire au moins 10 caractères." } };
    const response = await fetch(authUrl, {
      method: "POST",
      headers: serverHeaders(),
      body: JSON.stringify({ email: `${input.username}@${LOGIN_DOMAIN}`, password: input.password, email_confirm: true, app_metadata: { carpocket: "ok" } }),
    });
    return response.ok
      ? { status: 200, body: { created: true } }
      : await authFailure(response, "Ce compte n'a pas pu être créé.");
  }
  if (action === "set-password") {
    if (!validId(input.user_id)) return { status: 400, body: { error: "Compte invalide." } };
    if (!validPassword(input.password)) return { status: 400, body: { error: "Le mot de passe doit faire au moins 10 caractères." } };
    const response = await fetch(`${authUrl}/${input.user_id}`, {
      method: "PUT",
      headers: serverHeaders(),
      body: JSON.stringify({ password: input.password }),
    });
    return response.ok ? { status: 200, body: { updated: true } } : await authFailure(response, "Le mot de passe n'a pas pu être changé.");
  }
  if (action === "delete-user") {
    if (!validId(input.user_id)) return { status: 400, body: { error: "Compte invalide." } };
    if (input.user_id === self.id) return { status: 400, body: { error: "Tu ne peux pas supprimer ton propre compte." } };
    const response = await fetch(`${authUrl}/${input.user_id}`, { method: "DELETE", headers: serverHeaders() });
    if (!response.ok) return await authFailure(response, "Ce compte n'a pas pu être supprimé.");
    await removeUserPhotos(input.user_id);
    return { status: 200, body: { deleted: true } };
  }
  if (action === "booster-accounts") {
    const response = await rest("profiles?select=id,username,role,booster_enabled&order=username");
    return response.ok ? { status: 200, body: { accounts: await response.json() } } : { status: 502, body: { error: "Les comptes sont injoignables." } };
  }
  if (action === "set-booster") {
    if (!validId(input.user_id) || typeof input.enabled !== "boolean") return { status: 400, body: { error: "Demande invalide." } };
    const response = await rest(`profiles?id=eq.${input.user_id}`, { method: "PATCH", body: JSON.stringify({ booster_enabled: input.enabled }) });
    return response.ok ? { status: 200, body: { updated: true } } : { status: 502, body: { error: "L'accès n'a pas pu être changé." } };
  }
  if (action === "grow-reserve") {
    const response = await github("/actions/workflows/grow-reserve.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
    return response.ok ? { status: 200, body: { started: true } } : { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
  }
  if (action === "upload-sheet-photo") {
    if (typeof input.slug !== "string" || !/^[a-z0-9-]{1,120}$/.test(input.slug)) return { status: 400, body: { error: "Fiche invalide." } };
    const folder = `${self.id}/catalogue`;
    const path = String(input.path ?? "");
    if (!new RegExp(`^${folder}/[0-9a-f-]{36}\\.jpg$`).test(path)) return { status: 400, body: { error: "Photo invalide." } };
    const author = typeof input.author === "string" ? input.author.trim() : "";
    const license = String(input.license ?? "");
    const source = typeof input.source === "string" ? input.source.trim() : "";
    if (!author || author.length > 120) return { status: 400, body: { error: "L'auteur est obligatoire." } };
    if (!["CC0", "CC BY 4.0", "CC BY-SA 4.0"].includes(license)) return { status: 400, body: { error: "Licence invalide." } };
    if (source && !/^https:\/\/[^\s<>"]{1,490}$/.test(source)) return { status: 400, body: { error: "La source doit être une adresse https." } };
    if (input.rights !== true) return { status: 400, body: { error: "Confirme que tu as le droit de publier cette photo." } };
    const signed = await fetch(`${PHOTOS_URL}/sign/user-photos/${path}`, {
      method: "POST",
      headers: serverHeaders(),
      body: JSON.stringify({ expiresIn: 3600 }),
    });
    if (!signed.ok) return { status: 502, body: { error: "La photo envoyée est introuvable." } };
    const { signedURL } = await signed.json();
    const upload = { url: `${SUPABASE_URL}/storage/v1${signedURL}`, author, license, source };
    const response = await github("/actions/workflows/edit-car.yml/dispatches", {
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: { slug: input.slug, changes: "{}", photo: "", upload: JSON.stringify(upload) } }),
    });
    if (!response.ok) return { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
    return { status: 200, body: { started: true } };
  }
  if (action === "edit-sheet") {
    if (typeof input.slug !== "string" || !/^[a-z0-9-]{1,120}$/.test(input.slug)) return { status: 400, body: { error: "Fiche invalide." } };
    const photo = typeof input.photo === "string" ? input.photo : "";
    const kind = typeof input.reserve_kind === "string" ? input.reserve_kind : "";
    if (kind && !["discovery", "remarkable"].includes(kind)) return { status: 400, body: { error: "Catégorie invalide." } };
    if (photo && !/^File:[^|#<>\[\]{}\n]{1,240}\.(jpe?g|png|webp)$/i.test(photo)) return { status: 400, body: { error: "Photo invalide." } };
    if (!photo && !kind && !validChanges(input.changes)) return { status: 400, body: { error: "Corrections invalides." } };
    if (photo && input.changes !== undefined && !validChanges(input.changes)) return { status: 400, body: { error: "Corrections invalides." } };
    const response = await github("/actions/workflows/edit-car.yml/dispatches", {
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: { slug: input.slug, changes: JSON.stringify(input.changes ?? {}), photo, reserve_kind: kind } }),
    });
    if (!response.ok) return { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
    return { status: 200, body: { started: true } };
  }
  if (action === "remove-sheet") {
    if (!validTitle(input.title)) return { status: 400, body: { error: "Nom de voiture invalide." } };
    const response = await runRobot("remove-car.yml", input.title);
    if (!response.ok) return { status: 502, body: { error: "Le robot n'a pas pu être lancé." } };
    await removeSheetPhotos(input.title);
    await fetch(`${SUPABASE_URL}/rest/v1/deck_items?title=eq.${encodeURIComponent(input.title)}`, {
      method: "DELETE",
      headers: serverHeaders(),
    });
    return { status: 200, body: { started: true } };
  }
  return null;
}

Deno.serve(async (request: Request) => {
  const cors = corsHeaders(request);
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  const reply = ({ status, body }: Answer) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (request.method !== "POST") return reply({ status: 405, body: { error: "Méthode non autorisée." } });
  try {
    const input = await request.json().catch(() => ({}));
    const action = String(input.action ?? "");
    // Seule action possible sans connexion : créer son compte.
    if (action === "sign-up") return reply(await signUp(request, input));
    const user = await currentUser(request);
    if (!user) return reply({ status: 401, body: { error: "Connexion requise." } });
    const member = await memberAction(user, action, input);
    if (member) return reply(member);
    if (user.role !== "admin") return reply({ status: 403, body: { error: "Réservé à l'administrateur." } });
    const admin = await adminAction(action, input, user);
    return reply(admin ?? { status: 400, body: { error: "Action inconnue." } });
  } catch (error) {
    console.error(error);
    return reply({ status: 500, body: { error: "Une erreur est survenue." } });
  }
});
