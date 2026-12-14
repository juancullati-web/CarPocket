/* Données des jeux : le catalogue CarPocket et le deck de la personne connectée.
   Aucune valeur technique n'est inventée : une valeur absente reste absente, et la voiture
   ne joue pas sur ce critère. Une fourchette compte pour sa valeur basse, comme sur le site. */
const SUPABASE_URL = "https://rrdexsaqgzwsqphmrtgk.supabase.co";
const SUPABASE_KEY = "sb_publishable_zhNyHSEJORbLdKBK8hLlng_3SHFwxO5";
export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/** La fonction serveur : seule à pouvoir tirer un booster. */
export async function server(action, input = {}) {
  const { data } = await db.auth.getSession();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/carpocket`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ action, ...input }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || "Le serveur ne répond pas."), { body });
  return body;
}

const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const titleOf = (car) => car.wikipedia_title || car.name;
function readNumber(text) {
  const raw = text.replace(/[\s  ]/g, "");
  return Number(/^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, "") : raw.replace(",", "."));
}
function measure(text, pattern) {
  const number = "\\d[\\d\\s\\u00a0\\u202f.,]*?";
  const match = String(text).match(new RegExp(`(${number})(?:\\s*[-–—]\\s*(${number}))?\\s*(${pattern})(?![a-zé])`, "i"));
  return match ? { value: readNumber(match[1]), unit: match[3].toLowerCase() } : null;
}
const within = (n, lo, hi) => (Number.isFinite(n) && n >= lo && n <= hi ? n : null);
/* Les mêmes conversions que la fiche : une conversion d'unité, jamais une estimation. */
const PARSE = {
  ch(text) { const f = measure(text, "ch|cv|ps|bhp|hp|kw"); return f && within(Math.round(f.value * (f.unit === "kw" ? 1.35962 : /hp/.test(f.unit) ? 1.01387 : 1)), 5, 4000); },
  vmax(text) { const f = measure(text, "km/h|mph"); return f && within(Math.round(f.value * (f.unit === "mph" ? 1.60934 : 1)), 40, 600); },
  kg(text) { const f = measure(text, "kg|lbs?|tonnes?|t"); return f && within(Math.round(f.value * (f.unit.startsWith("lb") ? .453592 : f.unit.startsWith("t") ? 1000 : 1)), 40, 20000); },
  cc(text) {
    const f = measure(text, "cm3|cm³|cc|l|litres?|liters?");
    if (!f) return null;
    return within(Math.round(/^(l|lit)/.test(f.unit) ? f.value * 1000 : f.value), 50, 30000);
  },
  year(text) { const m = String(text).match(/\b(18[89]\d|19\d\d|20\d\d)\b/); return m ? Number(m[1]) : null; },
  mm(text) { const f = measure(text, "mm|cm|m|in"); return f && within(Math.round(f.value * { mm: 1, cm: 10, m: 1000, in: 25.4 }[f.unit]), 1500, 8000); },
};

/* Silhouette de jeu, d'après la carrosserie et l'époque (pour la 3D et les illustrations). */
function shapeOf(body, year, ch) {
  const b = String(body || "");
  if (year && year < 1955) return "classic";
  if (/suv|4x4|tout-terrain|crossover|off-road|pick-?up/i.test(b)) return "suv";
  if (/coup|cabriolet|roadster|spider|spyder|convertible|targa|barchetta|berlinetta|speedster/i.test(b)) return ch >= 450 ? "super" : year && year < 1975 ? "gt" : "sport";
  if (/hatch|bicorps|3 portes|liftback|citadine/i.test(b)) return "hatch";
  if (/monospace|minivan|mpv|fourgon|break|estate|wagon/i.test(b)) return "suv";
  if (/berline|sedan|saloon|limousine/i.test(b)) return "sedan";
  // Carrosserie non renseignée : la puissance départage, sans rien inscrire sur la carte.
  return ch >= 450 ? "super" : ch >= 250 ? "sport" : "sedan";
}

/* Indices de jeu (et non valeurs techniques) tirés de la puissance et du poids réels. */
function racing(card) {
  if (!card.ch || !card.kg) return null;
  const pw = card.ch / card.kg * 1000;
  const acc = Math.max(4, Math.min(100, Math.round(100 * Math.log(pw / 10) / Math.log(60))));
  // Vitesse de pointe réelle si elle est connue ; sinon, une vitesse de jeu tirée de la puissance.
  const top = card.vmax || 190 * Math.cbrt(card.ch / 173);
  const vm = Math.max(18, Math.min(110, top / 3.6));
  let grip = 74 + (card.year >= 2000 ? 8 : card.year >= 1980 ? 4 : card.year && card.year < 1960 ? -8 : 0)
    + (card.kg < 1100 ? 5 : card.kg > 2000 ? -7 : 0) + ({ sport: 6, super: 10, gt: 3, suv: -5, classic: -4 }[card.shape] || 0);
  grip = Math.max(55, Math.min(95, grip));
  return { acc, vm, grip, speed: Math.max(4, Math.min(100, Math.round((top - 60) / 3))) };
}

function cardOf(car, custom = {}, deck = false) {
  const spec = (key) => custom[key] || car.specs?.[key]?.value || car.overrides?.[key]?.value || "";
  const photo = car.photos?.[0];
  const brand = car.brand || "";
  const model = car.name.toLowerCase().startsWith(brand.toLowerCase()) ? car.name.slice(brand.length).trim() || car.name : car.name;
  const card = {
    id: car.slug, title: titleOf(car), maker: esc(brand), model: esc(model), name: esc(car.name), deck,
    year: PARSE.year(spec("production")), ch: PARSE.ch(spec("power")), vmax: PARSE.vmax(spec("top_speed")),
    kg: PARSE.kg(spec("weight")), cc: PARSE.cc(spec("engine")),
    len: PARSE.mm(spec("length")), width: PARSE.mm(spec("width")),
    photo: photo ? "../" + (photo.thumb || photo.file) : null, photoLarge: photo ? "../" + photo.file : null,
    credit: photo ? esc(`${photo.author}, ${photo.license}`) : "",
  };
  card.shape = shapeOf(spec("body"), card.year, card.ch || 0);
  const race = racing(card);
  if (race) Object.assign(card, race);
  card.known = ["ch", "vmax", "kg", "cc", "year"].filter((key) => card[key] != null).length;
  return card;
}

async function load() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) { location.replace("../"); await new Promise(() => {}); }
  const [catalog, items, profile] = await Promise.all([
    fetch(`../cars.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("catalogue"); return r.json(); }),
    db.from("deck_items").select("title, custom_specs").eq("user_id", session.user.id).then(({ data }) => data || []),
    db.from("profiles").select("username, avatar").eq("id", session.user.id).maybeSingle().then(({ data }) => data || {}),
  ]);
  const custom = new Map(items.map((item) => [item.title, item.custom_specs || {}]));
  const withPhoto = catalog.filter((car) => car.photos?.length);
  const deck = withPhoto.filter((car) => custom.has(titleOf(car))).map((car) => cardOf(car, custom.get(titleOf(car)), true));
  const others = withPhoto.filter((car) => !custom.has(titleOf(car)) && !car.reserve).map((car) => cardOf(car));
  return {
    userId: session.user.id,
    // Nom de chaque fiche du catalogue, pour afficher la voiture d'un record.
    names: new Map(catalog.map((car) => [car.slug, car.name])),
    profile,
    deck,
    /* Les courses : les voitures du deck dont la puissance et le poids sont connus. */
    racers: deck.filter((card) => card.acc),
    rivals: [...deck, ...others].filter((card) => card.acc),
    /* Les cartes et les quiz : tout le catalogue, le deck en premier. */
    cards: [...deck, ...others],
  };
}

export const DATA = await load();
window.CPDATA = DATA;

/* Avatar comme sur le site : personnage, objet, logo, ou à défaut l'initiale. */
const AVATAR_ALIASES = { "marque:aston": "marque:astonmartin" };
export function avatarHtml(value, username = "") {
  const [kind, id] = String(AVATAR_ALIASES[value] || value || "").split(":");
  const safe = /^[a-z0-9-]+$/i.test(id || "");
  const initial = `<span class="avatar avatar-initial" aria-hidden="true">${esc(username.charAt(0).toUpperCase())}</span>`;
  const image = (cls, src) => `<span class="avatar ${cls}" aria-hidden="true"><img src="${src}" alt="" onerror="this.parentNode.outerHTML='${initial.replace(/"/g, "&quot;").replace(/'/g, "\\'")}'"></span>`;
  if (safe && kind === "perso") return image("avatar-picture", `../avatars/perso/${id}.png`);
  if (safe && kind === "emoji") return image("avatar-picture", `../avatars/emoji/${id}.png`);
  if (safe && kind === "marque") return image("avatar-logo", `../avatars/marques/${id}.svg`);
  return initial;
}
export const displayName = (name) => (name ? name.charAt(0).toUpperCase() + name.slice(1) : "");

/* Classements entre amis : la base ne renvoie que les comptes partagés, et le sien. */
export async function loadRanking() {
  const [records, sizes, profiles] = await Promise.all([
    db.from("game_records").select("user_id, board, best, car"),
    db.from("collection_sizes").select("user_id, cars"),
    db.from("profiles").select("id, username, avatar"),
  ]);
  if (records.error || sizes.error || profiles.error) throw new Error("classement");
  return { records: records.data, sizes: sizes.data, people: new Map(profiles.data.map((row) => [row.id, row])) };
}
