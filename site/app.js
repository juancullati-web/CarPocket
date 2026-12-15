"use strict";

const SPEC_GROUPS = [
  ["Moteur", [["engine", "Moteur"], ["power", "Puissance"], ["torque", "Couple"], ["transmission", "Boîte"], ["layout", "Architecture"]]],
  ["Performances", [["top_speed", "Vitesse maximale"], ["zero_100", "Accélération"]]],
  ["Gabarit", [["weight", "Poids"], ["length", "Longueur"], ["width", "Largeur"], ["height", "Hauteur"], ["wheelbase", "Empattement"], ["body", "Carrosserie"]]],
  ["Histoire", [["production", "Production"], ["designer", "Design"], ["assembly", "Assemblage"]]],
];
const MAX_COMPARE = 3;
const POLL_MS = 15000;
const RELAUNCH_MS = 90000;
const TIMEOUT_MS = 20 * 60 * 1000;

const el = (id) => document.getElementById(id);
const state = { catalog: [], cars: [], items: [], user: null, viewing: null, brand: "", compare: [], failed: new Set(), starting: new Set(), relaunched: new Set(), accounts: [], people: [], ownTitles: new Set(), compareInfo: {}, signed: {}, robotStarted: new Set(), folders: [], folder: "" };

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Seuls les liens http(s) des données sont rendus cliquables. */
const safeUrl = (url) => (/^https?:\/\//i.test(url || "") ? url : "");
const ratioOf = (car) =>
  car.power_ch && car.weight_kg ? Math.round((car.power_ch / car.weight_kg) * 1000) : null;
/** Les identifiants sont stockés en minuscules : on les affiche comme des prénoms. */
const displayName = (username = "") => username.replace(/(^|[-_])([a-z])/g, (_, separator, letter) => separator + letter.toUpperCase());
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const STAR = `<abbr class="mark" title="Extrait du texte de l'article : à vérifier">*</abbr>`;
const specMark = (spec) => (spec?.edited ? `<span class="edited-mark" data-tip="Valeur changée dans cette collection. Le catalogue n'a pas changé.">Modifié</span>` : spec?.from_text ? STAR : "");
const carBySlug = (slug) => state.cars.find((c) => c.slug === slug);
const catalogCar = (slug) => state.catalog.find((c) => c.slug === slug);
const inOwnDeck = (car) => state.ownTitles.has(titleOf(car));
const titleOf = (car) => car.wikipedia_title || car.name;
/** Une génération précise s'écrit « Page#Génération » dans les données. */
const displayTitle = (title) => title.replace("#", " · ");

function tagline(car) {
  return [car.year, car.power_ch && `${car.power_ch} ch`, car.weight_kg && `${car.weight_kg} kg`]
    .filter(Boolean)
    .join(" · ");
}

/* Mémoire de cet appareil : tout est facultatif, le site fonctionne sans. */
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(`carpocket.${key}`);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(`carpocket.${key}`);
    else localStorage.setItem(`carpocket.${key}`, JSON.stringify(value));
  } catch { /* navigation privée : rien n'est mémorisé */ }
}

/* Comptes et données */
const SUPABASE_URL = "https://rrdexsaqgzwsqphmrtgk.supabase.co";
const SUPABASE_KEY = "sb_publishable_zhNyHSEJORbLdKBK8hLlng_3SHFwxO5";
const LOGIN_DOMAIN = "users.carpocket.example";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const isAdmin = () => state.user?.role === "admin";
const owner = () => state.viewing || state.user;
const canEdit = () => Boolean(state.user) && !state.viewing;

/** Appelle la fonction serveur, seule à détenir la clé GitHub et les droits d'administration. */
async function server(action, input = {}) {
  const { data } = await db.auth.getSession();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/carpocket`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${data.session?.access_token}`,
    },
    body: JSON.stringify({ action, ...input }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Le serveur ne répond pas. Réessaie dans un instant.");
  return body;
}

const ITEM_FIELDS = "title, thumb, main_photo, added_at, custom_photos, hidden_photos, notes, custom_specs, custom_sources, custom_summary, status, free_photos, folder_id, custom_updated_at";
const PHOTO_BUCKET = "user-photos";
const SIGNED_SECONDS = 6 * 60 * 60;

/** Les valeurs changées par la personne priment dans sa collection, sans toucher au catalogue. */
function withEditedSpecs(car, custom, sources = {}) {
  const specs = { ...car.specs };
  const known = new Set(SPEC_GROUPS.flatMap(([, rows]) => rows.map(([key]) => key)));
  const edited = Object.entries(custom || {}).filter(([key, value]) => known.has(key) && typeof value === "string");
  if (!edited.length) return car;
  edited.forEach(([key, value]) => { specs[key] = { value, from_text: false, edited: true, link: sources?.[key] || null }; });
  const result = { ...car, specs, customSpecs: Object.fromEntries(edited) };
  if (result.customSpecs.power) result.power_ch = Math.round(numberIn(result.customSpecs.power)) || null;
  if (result.customSpecs.weight) result.weight_kg = Math.round(numberIn(result.customSpecs.weight)) || null;
  if (result.customSpecs.production) {
    result.year = Number(result.customSpecs.production.match(/\b(?:18|19|20)\d{2}\b/)?.[0]) || null;
  }
  return result;
}

/** Les photos personnelles sont privées : on demande une adresse temporaire pour les afficher. */
async function signPhotos(paths) {
  const missing = [...new Set(paths)].filter((path) => !state.signed[path]);
  if (!missing.length) return;
  const { data } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(missing, SIGNED_SECONDS);
  (data || []).forEach((entry) => {
    if (entry.signedUrl) state.signed[entry.path] = entry.signedUrl;
  });
}

/** Les photos d'une voiture dans une collection : les siennes, puis le catalogue sans celles masquées. */
function itemPhotos(item, car) {
  const owner = state.viewing ? displayName(state.viewing.username) : null;
  const custom = (item.custom_photos || []).filter((path) => state.signed[path]).map((path) => ({
    key: path,
    file: state.signed[path],
    custom: true,
    author: owner || "toi",
  }));
  const hidden = new Set(item.hidden_photos || []);
  const shared = car.photos.filter((photo) => !hidden.has(photo.file)).map((photo) => ({ ...photo, key: photo.file }));
  const free = (item.free_photos || []).map((photo) => ({ ...photo, key: photo.file, free: true }));
  const photos = [...custom, ...free, ...shared];
  const chosen = photos.find((photo) => photo.key === item.main_photo);
  return chosen ? [chosen, ...photos.filter((photo) => photo !== chosen)] : photos;
}

/** La collection affichée : la fiche partagée, plus les choix de la personne. */
function rebuildDeck() {
  const own = !state.viewing;
  if (own) state.ownTitles = new Set(state.items.map((item) => item.title));
  const byTitle = new Map(state.catalog.map((car) => [titleOf(car), car]));
  state.cars = state.items.flatMap((item) => {
    const car = byTitle.get(item.title);
    if (!car) return [];
    return [{ ...withEditedSpecs(car, item.custom_specs, item.custom_sources), notes: item.notes || "", summary: item.custom_summary || car.summary, summaryEdited: Boolean(item.custom_summary), status: item.status || null, folderId: item.folder_id || null, added: item.added_at, customUpdated: item.custom_updated_at || null, hiddenCount: car.photos.filter((photo) => (item.hidden_photos || []).includes(photo.file)).length, photos: itemPhotos(item, car) }];
  });
  // Les succès du profil se calculent sur sa propre collection, même pendant la visite d'un ami.
  if (own) { state.ownCars = state.cars; state.ownFolders = state.folders.length; }
}

function pendingItems() {
  if (state.viewing) return [];
  const known = new Set(state.catalog.map(titleOf));
  return state.items.filter((item) => !known.has(item.title)).map((item) => {
    const failed = state.failed.has(item.title);
    const slow = Date.now() - Date.parse(item.added_at) > TIMEOUT_MS;
    return { name: item.title, thumb: item.thumb, status: failed ? "failed" : slow ? "slow" : "running" };
  });
}

async function loadItems() {
  const { data, error } = await db.from("deck_items")
    .select(ITEM_FIELDS)
    .eq("user_id", owner().id);
  if (error) throw error;
  // Un retrait encore annulable reste caché, même si la liste est rechargée.
  state.items = data.filter((item) => item.title !== pendingRemoval?.item.title);
  const folders = await db.from("deck_folders").select("id, name, created_at").eq("user_id", owner().id).order("name");
  state.folders = folders.data || [];
  if (state.folder && !state.folders.some((folder) => folder.id === state.folder)) state.folder = "";
  await signPhotos(data.flatMap((item) => item.custom_photos || []));
  rebuildDeck();
}

/* Cartes */
/* L'administrateur n'a pas de deck : l'administration est son accueil. */
const homeLabel = () => (isAdmin() ? "‹ Administration" : "‹ Mon deck");
const backLabel = () => (state.viewing ? `‹ Collection de ${esc(displayName(state.viewing.username))}` : homeLabel());

/** Sur la collection d'un ami : ajouter la voiture à la sienne, sans attente. */
const CAR_STATUS = { owned: "Possédée", driven: "Essayée", dream: "Rêvée" };
const statusTag = (car) => (CAR_STATUS[car.status] ? `<span class="status-tag">${CAR_STATUS[car.status]}</span>` : "");

const CARD_ICONS = {
  sheet: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
  compare: '<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 12v8h14v-8"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
};

/* Complétude d'une fiche : ce qui est rempli, pas ce qui est vérifié. */
const SPEC_KEYS = SPEC_GROUPS.flatMap(([, rows]) => rows.map(([key]) => key));

const frenchDay = (value) => {
  const date = new Date(value || NaN);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
};

/** Deux dates distinctes : la fiche commune à tous, et ce que cette collection y a changé. */
function sheetDates(car) {
  const shared = frenchDay(car.updated);
  const custom = frenchDay(car.customUpdated);
  const who = state.viewing ? `Modifications de ${esc(displayName(state.viewing.username))}` : "Tes modifications";
  const lines = [
    shared && `<span data-tip="Dernier changement des valeurs communes à tous. Cela ne veut pas dire qu'elles ont été revérifiées.">Fiche mise à jour le ${shared}</span>`,
    custom && `<span data-tip="Notes, présentation, valeurs ou photos changées dans cette collection. Le catalogue n'a pas changé.">${who} : le ${custom}</span>`,
  ].filter(Boolean);
  return `<p class="legend sheet-dates" id="sheet-dates"${lines.length ? "" : " hidden"}>${lines.join("")}</p>`;
}

function completeness(car) {
  const filled = SPEC_KEYS.filter((key) => car.specs[key]).length;
  return { filled, total: SPEC_KEYS.length, percent: Math.round((filled / SPEC_KEYS.length) * 100) };
}

function completionRing(car, { place }) {
  const { filled, total, percent } = completeness(car);
  const level = percent < 40 ? "low" : percent <= 80 ? "mid" : "high";
  const label = `Fiche complète à ${percent} % : ${filled} informations sur ${total}. Rempli ne veut pas dire vérifié.`;
  const art = `<svg viewBox="0 0 36 36" aria-hidden="true">
      <circle class="ring-track" cx="18" cy="18" r="15.5" pathLength="100"/>
      <circle class="ring-fill" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${percent} 100"/>
      <text x="18" y="21.3" text-anchor="middle">${percent}<tspan class="ring-unit">%</tspan></text>
    </svg>`;
  const shared = `class="completion-ring ring-${level} ring-${place}" aria-label="${label}" data-tip="${label}"`;
  // Sur ses propres fiches, l'anneau mène directement à ce qui manque.
  if (canEdit() && inOwnDeck(car) && filled < total) {
    return place === "card"
      ? `<a ${shared} href="#${esc(car.slug)}" data-open-missing="${esc(car.slug)}">${art}</a>`
      : `<button type="button" ${shared} data-open-missing="${esc(car.slug)}">${art}</button>`;
  }
  return `<span ${shared} role="img">${art}</span>`;
}

function revealMissing() {
  const missing = el("detail").querySelector(".missing-specs");
  if (!missing) return;
  missing.open = true;
  missing.scrollIntoView({ block: "center", behavior: calmMotion() ? "auto" : "smooth" });
}

function cardActions(car, { sheet = true } = {}) {
  const name = esc(car.name);
  const title = titleOf(car);
  const selected = state.compare.includes(car.slug);
  const compareLabel = selected ? "Retirer cette voiture de la comparaison" : "Ajouter cette voiture à la comparaison";
  const actions = [
    sheet ? `<a class="add-icon" href="#${esc(car.slug)}" aria-label="Voir la fiche de ${name}" data-tip="Voir la fiche">${photoIcon(CARD_ICONS.sheet)}</a>` : "",
    sheet ? completionRing(car, { place: "card" }) : "",
    `<button type="button" class="${sheet ? "theme-toggle" : "add-icon"}" data-compare="${esc(car.slug)}" aria-pressed="${selected}" aria-label="${compareLabel} : ${name}" data-tip="${compareLabel}">${photoIcon(!sheet && selected ? CARD_ICONS.check : CARD_ICONS.compare)}</button>`,
    sheet ? "" : completionRing(car, { place: "sheet" }),
    `<button type="button" class="theme-toggle" data-share="${esc(car.slug)}" aria-label="Partager ${name} avec un ami" data-tip="Partager avec un ami">${photoIcon(CARD_ICONS.share)}</button>`,
  ];
  // Sur la carte du deck, seules la fiche, la complétude et la comparaison restent visibles.
  // Chez un ami, « Ajouter à mon deck » passe devant : la comparaison rejoint alors le menu.
  const more = sheet ? actions.splice(canEdit() && inOwnDeck(car) ? 3 : 2) : null;
  const extra = more || actions;
  if (canEdit() && inOwnDeck(car)) {
    extra.push(`<button type="button" class="theme-toggle" data-move-car="${esc(car.slug)}" aria-label="Ranger ${name} dans un dossier" data-tip="Ranger dans un dossier">${photoIcon('<path d="M3 6h6l2 3h10v10H3z"/>')}</button>`);
  }
  if (!sheet && canEdit() && inOwnDeck(car)) {
    extra.push(`<button type="button" class="theme-toggle" data-pick-version aria-label="Choisir une version précise" data-tip="Choisir une version précise, en gardant mes photos et mes notes">${photoIcon('<path d="M4 6h16M4 12h10M4 18h6M17 14l3 3-3 3"/>')}</button>`);
  }
  if (canEdit() && inOwnDeck(car)) {
    extra.push(`<button type="button" class="theme-toggle card-remove" data-delete="${esc(car.slug)}" aria-label="Retirer ${name} de ma collection" data-tip="Retirer de ma collection">${photoIcon(CARD_ICONS.trash)}</button>`);
  } else if (state.ownTitles.has(title)) {
    actions.push(`<span class="theme-toggle card-owned" role="img" aria-label="Déjà dans mon deck" data-tip="Déjà dans mon deck">${photoIcon(CARD_ICONS.check)}</span>`);
  } else if (state.user && !isAdmin()) {
    actions.push(`<button type="button" class="theme-toggle" data-add-title="${esc(title)}" aria-label="Ajouter ${name} à mon deck" data-tip="Ajouter à mon deck">${photoIcon(CARD_ICONS.add)}</button>`);
  }
  if (more && more.length) {
    actions.push(`<button type="button" class="theme-toggle card-more" data-more aria-expanded="false" aria-label="Plus d'actions pour ${name}" data-tip="Plus d'actions"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button><span class="card-more-menu" hidden>${more.join("")}</span>`);
  }
  return actions.join("");
}

/** Partage le lien de la fiche : le menu du téléphone, sinon une copie du lien. */
async function shareCar(car, button) {
  const url = `${location.origin}${location.pathname}#${encodeURIComponent(car.slug)}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: car.name, text: `${car.name} sur CarPocket`, url });
    } catch (error) {
      if (error.name !== "AbortError") flashTip(button, "Le partage n'a pas abouti. Réessaie.");
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    flashTip(button, "Lien copié : colle-le à ton ami");
  } catch {
    flashTip(button, "Le lien n'a pas pu être copié.");
  }
}

function cardHtml(car) {
  const photo = car.photos[0];
  return `<div class="model-card"${canEdit() && inOwnDeck(car) ? ` draggable="true" data-drag-car="${esc(car.slug)}"` : ""}>
    <a class="model-photo" href="#${esc(car.slug)}" tabindex="-1" aria-hidden="true">
      ${photo ? `<img src="${esc(photo.thumb || photo.file)}" alt="" loading="lazy">` : `<div class="no-photo">Pas encore de photo</div>`}
      ${car.example ? `<span class="badge">Exemple</span>` : ""}
    </a>
    <div class="model-body">
      <h3><a href="#${esc(car.slug)}">${esc(car.name)}</a></h3>
      ${statusTag(car)}
      <p>${esc(tagline(car))}</p>
      <div class="model-actions">${cardActions(car)}</div>
    </div>
  </div>`;
}

function pendingCardHtml(item) {
  const failed = item.status === "failed";
  const slow = item.status === "slow";
  const text = failed
    ? "L'ajout n'a pas abouti."
    : slow ? "Plus long que prévu, GitHub est peut-être ralenti." : "Tu peux continuer à naviguer, je te préviens quand elle est prête.";
  const started = state.robotStarted.has(item.name);
  const steps = failed || slow ? "" : `<ol class="pending-steps" aria-label="Avancement de l'ajout">
      <li class="done">Demande envoyée</li>
      <li class="${started ? "done" : ""}">Fiche en préparation</li>
      <li>Voiture prête</li>
    </ol>`;
  return `<div class="model-card">
    <div class="model-photo pending-photo">
      ${safeUrl(item.thumb) ? `<img src="${esc(item.thumb)}" alt="">` : `<div class="no-photo">Fiche en préparation</div>`}
    </div>
    <div class="model-body">
      <h3>${esc(displayTitle(item.name))}</h3>
      <p class="pending-state${failed ? " failed" : ""}">${text}</p>
      ${steps}
      ${failed || slow ? `<div class="pending-actions">
        ${failed ? `<button type="button" class="text-link" data-retry="${esc(item.name)}">Réessayer</button>` : ""}
        <button type="button" class="text-link quiet" data-dismiss="${esc(item.name)}">Retirer</button>
      </div>` : ""}
    </div>
  </div>`;
}

const SORTERS = {
  added: (a, b) => (b.added || "").localeCompare(a.added || "") || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name, "fr"),
  power: (a, b) => (b.power_ch ?? -1) - (a.power_ch ?? -1),
  ratio: (a, b) => (ratioOf(b) ?? -1) - (ratioOf(a) ?? -1),
  year: (a, b) => (b.year ?? -1) - (a.year ?? -1),
  emptiest: (a, b) => completeness(a).filled - completeness(b).filled || a.name.localeCompare(b.name, "fr"),
  fullest: (a, b) => completeness(b).filled - completeness(a).filled || a.name.localeCompare(b.name, "fr"),
};

const deck = () => state.cars;

/* Le showroom d'accueil : les voitures du deck défilent, dans un ordre différent à chaque visite. */
const SHOWROOM_MAX = 8;
const showroom = { key: "", cars: [], index: 0, paused: false, touchX: null };
const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function showroomStats(car) {
  const stats = [];
  if (car.power_ch) stats.push({ value: car.power_ch, unit: "ch", star: car.specs.power });
  const speed = car.specs.top_speed;
  const kmh = speed && parseInt(speed.value, 10);
  if (kmh) stats.push({ value: kmh, unit: "km/h", star: speed });
  if (car.weight_kg) stats.push({ value: car.weight_kg, unit: "kg", star: car.specs.weight });
  return stats;
}

function showroomCopy(car) {
  const eyebrow = [car.brand, car.year].filter(Boolean).join(" · ");
  const status = CAR_STATUS[car.status] ? `<span class="feature-status">${CAR_STATUS[car.status]}</span>` : "";
  const box = String(showroom.index + 1).padStart(2, "0");
  return `<p class="feature-eyebrow"><span class="feature-box">Box ${box}</span>${esc(eyebrow)}${status}</p>
    <h1 class="feature-name">${esc(car.name)}</h1>
    <div class="feature-foot">
      <ul class="feature-chips">${showroomStats(car).map((stat) => `<li><span data-count="${stat.value}">${stat.value}</span> ${stat.unit}${specMark(stat.star)}</li>`).join("")}</ul>
      <span class="feature-go" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
    </div>`;
}

/** Les chiffres montent comme un compteur à l'arrivée de chaque voiture. */
function countUp(root) {
  if (calmMotion()) return;
  const started = performance.now();
  const targets = [...root.querySelectorAll("[data-count]")].map((node) => ({ node, end: Number(node.dataset.count) }));
  const tick = (now) => {
    const progress = Math.min((now - started) / 900, 1);
    const eased = 1 - (1 - progress) ** 3;
    targets.forEach(({ node, end }) => { node.textContent = Math.round(end * eased); });
    if (progress < 1 && root.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function showSlide(index) {
  const { cars } = showroom;
  if (!cars.length) return;
  showroom.index = (index + cars.length) % cars.length;
  const car = cars[showroom.index];
  el("hero").querySelectorAll(".showroom-photo").forEach((photo, i) => {
    const active = i === showroom.index;
    photo.classList.toggle("is-active", active);
    photo.alt = active ? car.name : "";
  });
  const link = el("feature-link");
  link.href = `#${car.slug}`;
  link.setAttribute("aria-label", `Voir la fiche : ${car.name}`);
  const copy = el("showroom-copy");
  copy.innerHTML = showroomCopy(car);
  copy.classList.remove("is-entering");
  void copy.offsetWidth;
  copy.classList.add("is-entering");
  countUp(copy);
  el("hero").querySelectorAll(".showroom-segment").forEach((segment, i) => {
    segment.classList.toggle("is-done", i < showroom.index);
    segment.setAttribute("aria-current", String(i === showroom.index));
    const fill = segment.firstElementChild;
    fill.remove();
    segment.append(fill);
  });
}

function setShowroomPaused(paused) {
  showroom.paused = paused;
  el("hero").classList.toggle("is-paused", paused);
  const button = el("showroom-pause");
  if (button) {
    button.innerHTML = paused
      ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
    button.setAttribute("aria-label", paused ? "Reprendre le défilement" : "Mettre le défilement en pause");
  }
}

function renderHero() {
  const available = deck().filter((c) => c.photos.length);
  const hero = el("hero");
  hero.hidden = !available.length;
  const key = available.map((c) => `${c.slug}:${c.photos[0].file}`).sort().join(",");
  if (key === showroom.key && showroom.owner === owner()?.id) return;
  showroom.owner = owner()?.id;
  showroom.key = key;
  if (!available.length) return;
  showroom.cars = shuffled(available).slice(0, SHOWROOM_MAX);
  const several = showroom.cars.length > 1;
  // Une carte « À la une » : toucher ouvre la fiche, glisser passe à la suivante.
  hero.innerHTML = `<div class="wrap"><div class="feature">
      ${showroom.cars.map((car) => `<img class="showroom-photo" src="${esc(car.photos[0].file)}" alt="">`).join("")}
      <div class="showroom-scrim"></div>
      <span class="feature-spot" aria-hidden="true"></span>
      <span class="feature-neon" aria-hidden="true"></span>
      <a class="feature-link" id="feature-link" href="#"></a>
      <div class="feature-top">
        <span class="feature-kicker">Le garage de ${esc(displayName(owner().username))}</span>
        ${several ? `<div class="showroom-segments">${showroom.cars.map((car, i) => `<button type="button" class="showroom-segment" data-slide="${i}" aria-label="Voir ${esc(car.name)}"><span class="showroom-fill"></span></button>`).join("")}</div>
        <button type="button" class="feature-pause" id="showroom-pause"></button>` : ""}
      </div>
      <div class="showroom-copy" id="showroom-copy"></div>
    </div></div>`;
  setShowroomPaused(calmMotion());
  showSlide(0);
}

el("hero").addEventListener("animationend", (event) => {
  if (event.target.classList.contains("showroom-fill")) showSlide(showroom.index + 1);
});
el("hero").addEventListener("click", (event) => {
  const segment = event.target.closest("[data-slide]");
  if (segment) showSlide(Number(segment.dataset.slide));
  const step = event.target.closest("[data-step]");
  if (step) showSlide(showroom.index + Number(step.dataset.step));
  if (event.target.closest("#showroom-pause")) setShowroomPaused(!showroom.paused);
});
el("hero").addEventListener("touchstart", (event) => {
  showroom.touchX = event.touches[0].clientX;
}, { passive: true });
el("hero").addEventListener("touchend", (event) => {
  if (showroom.touchX === null) return;
  const moved = event.changedTouches[0].clientX - showroom.touchX;
  showroom.touchX = null;
  if (Math.abs(moved) > 50) showSlide(showroom.index + (moved < 0 ? 1 : -1));
}, { passive: true });

let brandsOpen = false;

function renderBrands() {
  const brands = [...new Set(deck().map((car) => car.brand))].sort((a, b) => a.localeCompare(b, "fr"));
  if (!brands.includes(state.brand)) state.brand = "";
  const chip = (value, label) =>
    `<button type="button" class="chip" data-brand="${esc(value)}" aria-pressed="${state.brand === value}">${esc(label)}</button>`;
  const toggle = (label) => `<button type="button" class="chip chip-toggle" data-brands-toggle aria-expanded="${brandsOpen}">${label}</button>`;
  if (brands.length <= 4 || brandsOpen) {
    el("brands").innerHTML = chip("", "Toutes les marques") + brands.map((b) => chip(b, b)).join("")
      + (brands.length > 4 ? toggle("Réduire") : "");
    return;
  }
  // Repliées, seule la marque choisie reste visible : le deck remonte d'autant.
  const active = state.brand ? chip(state.brand, state.brand) : "";
  el("brands").innerHTML = chip("", "Toutes les marques") + active + toggle(`Filtrer par marque (${brands.length})`);
}

const deckView = () => load("deckView", "compact");

/* Dossiers du deck */
function folderCars(id) {
  return deck().filter((car) => car.folderId === id);
}

/** À la racine : de vrais dossiers, avec un aperçu de leur contenu. Dans un dossier : son en-tête. */
function renderFolders() {
  const box = el("folders");
  const editable = canEdit();
  const open = state.folders.find((folder) => folder.id === state.folder);
  if (open) {
    const count = folderCars(open.id).length;
    box.hidden = false;
    box.innerHTML = `<button type="button" class="text-link folder-back" data-folder="" data-drop-folder="">‹ ${state.viewing ? "Toute la collection" : "Mon deck"}</button>
      <div class="folder-head">
        <span class="folder-icon">${photoIcon('<path d="M3 6h6l2 3h10v10H3z"/>')}</span>
        <div class="folder-title"><h3>${esc(open.name)}</h3><p>${plural(count, "voiture")}</p></div>
        ${editable ? `<button type="button" class="theme-toggle" data-rename-folder aria-label="Renommer ce dossier" data-tip="Renommer ce dossier">${photoIcon('<path d="M4 20l1-5L16 4l4 4L9 19z"/>')}</button>
        <button type="button" class="theme-toggle card-remove" data-delete-folder aria-label="Supprimer ce dossier" data-tip="Supprimer ce dossier, ses voitures restent dans le deck">${photoIcon(CARD_ICONS.trash)}</button>` : ""}
      </div>`;
    return;
  }
  // Chez un ami, un dossier vide n'apporte rien.
  const shown = state.folders.filter((folder) => editable || folderCars(folder.id).length);
  if (!shown.length && !editable) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  // Une ligne de pastilles : nom et nombre de voitures, puis « Nouveau dossier ».
  const tile = (folder) => `<button type="button" class="folder-pill" data-folder="${esc(folder.id)}" data-drop-folder="${esc(folder.id)}">
      ${photoIcon('<path d="M3 6h6l2 3h10v10H3z"/>')}<strong>${esc(folder.name)}</strong><small>${folderCars(folder.id).length}</small>
    </button>`;
  box.innerHTML = `<div class="folder-row" role="group" aria-label="${state.viewing ? "Ses dossiers" : "Mes dossiers"}">
      ${shown.map(tile).join("")}
      ${editable ? `<button type="button" class="folder-pill folder-new-pill" data-new-folder>${photoIcon(CARD_ICONS.add)}<strong>${shown.length ? "Dossier" : "Nouveau dossier"}</strong></button>` : ""}
    </div>`;
}

const folderError = (error) => (error?.code === "23505"
  ? "Tu as déjà un dossier à ce nom."
  : "Ce dossier n'a pas pu être enregistré. Vérifie son nom (40 caractères maximum, 50 dossiers au plus).");

async function createFolder(name) {
  const { data, error } = await db.from("deck_folders").insert({ name }).select("id, name, created_at").single();
  if (error) return { error: folderError(error) };
  state.folders = [...state.folders, data].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return { folder: data };
}

/* Fenêtre pour nommer un dossier, en création comme en renommage. */
const folderForm = { rename: null, moveCar: null };

function openFolderForm({ rename = null, moveCar = null } = {}) {
  folderForm.rename = rename;
  folderForm.moveCar = moveCar;
  el("folder-form-title").textContent = rename ? "Renommer le dossier" : "Nouveau dossier";
  el("folder-name").value = rename?.name || "";
  el("folder-form-error").hidden = true;
  el("folder-form-dialog").showModal();
  el("folder-name").focus();
}

el("folder-form-cancel").addEventListener("click", () => el("folder-form-dialog").close());
el("folder-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = el("folder-name").value.trim();
  const error = el("folder-form-error");
  if (!name) return;
  if (folderForm.rename) {
    const id = folderForm.rename.id;
    const result = await db.from("deck_folders").update({ name }).eq("id", id).eq("user_id", state.user.id);
    if (result.error) {
      error.textContent = folderError(result.error);
      error.hidden = false;
      return;
    }
    state.folders = state.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  } else {
    const created = await createFolder(name);
    if (created.error) {
      error.textContent = created.error;
      error.hidden = false;
      return;
    }
    if (folderForm.moveCar) await moveCarToFolder(folderForm.moveCar, created.folder.id);
  }
  el("folder-form-dialog").close();
  renderAll();
});

/* Ranger une voiture dans un dossier. */
async function moveCarToFolder(car, folderId) {
  const saved = await updateItem(car, { folder_id: folderId });
  if (!saved) {
    showToast("Cette voiture n'a pas pu être rangée. Réessaie.");
    return false;
  }
  const folder = state.folders.find((entry) => entry.id === folderId);
  showToast(folder ? `<strong>${esc(car.name)}</strong> est rangée dans « ${esc(folder.name)} ».` : `<strong>${esc(car.name)}</strong> n'est plus dans un dossier.`);
  return true;
}

function openMoveDialog(car) {
  const current = itemOf(car)?.folder_id || "";
  el("move-title").textContent = `Ranger ${car.name}`;
  const row = (value, label) => `<button type="button" class="move-choice" data-move-to="${esc(value)}" aria-pressed="${current === value}">${esc(label)}${current === value ? " ✓" : ""}</button>`;
  el("move-list").innerHTML = row("", "Aucun dossier") + state.folders.map((folder) => row(folder.id, folder.name)).join("");
  el("move-dialog").dataset.slug = car.slug;
  el("move-dialog").showModal();
}

el("move-cancel").addEventListener("click", () => el("move-dialog").close());
el("move-new").addEventListener("click", () => {
  const car = carBySlug(el("move-dialog").dataset.slug);
  el("move-dialog").close();
  openFolderForm({ moveCar: car });
});
el("move-list").addEventListener("click", async (event) => {
  const choice = event.target.closest("[data-move-to]");
  if (!choice) return;
  const car = carBySlug(el("move-dialog").dataset.slug);
  el("move-dialog").close();
  if (car) await moveCarToFolder(car, choice.dataset.moveTo || null);
});

/* Sur ordinateur, une carte se glisse sur un dossier. */
el("grid").addEventListener("dragstart", (event) => {
  const card = event.target.closest("[data-drag-car]");
  if (!card) return;
  event.dataTransfer.setData("text/plain", card.dataset.dragCar);
  event.dataTransfer.effectAllowed = "move";
  el("folders").classList.add("is-dragging");
});
el("grid").addEventListener("dragend", () => el("folders").classList.remove("is-dragging"));
el("folders").addEventListener("dragover", (event) => {
  const target = event.target.closest("[data-drop-folder]");
  if (!target) return;
  event.preventDefault();
  target.classList.add("is-drop");
});
el("folders").addEventListener("dragleave", (event) => {
  event.target.closest("[data-drop-folder]")?.classList.remove("is-drop");
});
el("folders").addEventListener("drop", async (event) => {
  const target = event.target.closest("[data-drop-folder]");
  if (!target) return;
  event.preventDefault();
  el("folders").classList.remove("is-dragging");
  const car = carBySlug(event.dataTransfer.getData("text/plain"));
  if (car) await moveCarToFolder(car, target.dataset.dropFolder || null);
});

el("folders").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-folder]");
  if (chip) {
    state.folder = chip.dataset.folder;
    renderLibrary();
    el("folders").scrollIntoView({ block: "nearest" });
    return;
  }
  if (event.target.closest("[data-new-folder]")) {
    openFolderForm();
    return;
  }
  const active = state.folders.find((folder) => folder.id === state.folder);
  if (!active) return;
  if (event.target.closest("[data-rename-folder]")) {
    openFolderForm({ rename: active });
    return;
  }
  if (event.target.closest("[data-delete-folder]")) {
    askConfirm({
      title: `Supprimer le dossier « ${active.name} » ?`,
      text: "Les voitures qu'il contient restent dans ton deck, simplement sans dossier.",
      label: "Supprimer",
      action: async () => {
        const { error } = await db.from("deck_folders").delete().eq("id", active.id).eq("user_id", state.user.id);
        if (error) throw new Error("Ce dossier n'a pas pu être supprimé. Réessaie.");
        state.folders = state.folders.filter((folder) => folder.id !== active.id);
        state.items = state.items.map((item) => (item.folder_id === active.id ? { ...item, folder_id: null } : item));
        state.folder = "";
        renderAll();
      },
    });
  }
});

function renderLibrary() {
  window.CarPocketBooster?.renderTile();
  // La présentation ne sert qu'à qui n'a encore aucune voiture.
  el("intro-text").hidden = deck().length > 0;
  el("app-intro").hidden = deck().length > 0;
  const filtered = Boolean(el("status-filter").value) || el("sort").value !== "added";
  el("filters-dot").hidden = !filtered;
  renderFolders();
  renderGauges();
  const all = deck();
  const query = el("search").value.trim().toLowerCase();
  const filtering = Boolean(query || state.brand || el("status-filter").value);
  const visible = all
    .filter((car) => {
      if (state.folder) return car.folderId === state.folder;
      // À la racine, une voiture rangée reste dans son dossier ; une recherche ou un filtre parcourt tout.
      return filtering || !car.folderId;
    })
    .filter((car) => !state.brand || car.brand === state.brand)
    .filter((car) => {
      const wanted = el("status-filter").value;
      return !wanted || (wanted === "none" ? !car.status : car.status === wanted);
    })
    .filter((car) => {
      if (!query) return true;
      const specs = Object.values(car.specs).map((s) => s.value).join(" ");
      return `${car.name} ${car.brand} ${specs}`.toLowerCase().includes(query);
    })
    .sort(SORTERS[el("sort").value]);

  const pending = pendingItems();
  el("grid").classList.toggle("compact", deckView() === "compact");
  el("view-toggle").setAttribute("aria-pressed", String(deckView() === "compact"));
  el("view-toggle").dataset.tip = deckView() === "compact" ? "Afficher en grand" : "Afficher en deux colonnes";
  el("view-toggle").setAttribute("aria-label", el("view-toggle").dataset.tip);
  el("grid").innerHTML = pending.map(pendingCardHtml).join("") + visible.map(cardHtml).join("");
  const inRootView = !state.folder && !filtering;
  el("count").textContent = visible.length === all.length || inRootView
    ? plural(all.length, "voiture")
    : `${visible.length} sur ${plural(all.length, "voiture")}`;

  const empty = el("empty");
  empty.hidden = visible.length + pending.length > 0;
  const emptyText = state.folder && !filtering
    ? (canEdit() ? "Ce dossier est vide. Range une voiture avec son icône dossier, ou fais-la glisser ici depuis ton deck." : "Ce dossier est vide.")
    : inRootView && all.length
      ? "Toutes les voitures sont rangées dans des dossiers."
    : all.length
    ? "Aucune voiture ne correspond à cette recherche."
    : canEdit() ? "Ta collection est vide. Ajoute ta première voiture : tape son nom, ou choisis une marque." : "Cette collection est vide.";
  const emptyAction = !all.length && canEdit()
    ? `<button type="button" class="button button-primary" data-empty-add>Ajouter une voiture</button>`
    : filtering ? `<button type="button" class="button button-secondary" data-clear-filters>Effacer la recherche et les filtres</button>` : "";
  empty.innerHTML = `<p>${esc(emptyText)}</p>${emptyAction}`;
}

function renderSession() {
  const signedIn = Boolean(state.user);
  el("login-view").hidden = signedIn;
  el("app").hidden = !signedIn;
  el("open-add").hidden = !canEdit();
  el("profile-menu").hidden = !signedIn;
  el("friends-link").hidden = !signedIn;
  // Les jeux courent avec son propre deck : ni l'admin, qui n'en a pas, ni la collection d'un ami.
  el("games-link").hidden = !canEdit() || isAdmin();
  el("build").hidden = !canEdit() || isAdmin();
  if (!signedIn) closeProfileMenu();
  el("profile-initial").innerHTML = signedIn ? avatarHtml(state.user.avatar, state.user.username) : "";
  el("profile-name").textContent = signedIn ? displayName(state.user.username) : "";
  el("accounts-link").hidden = !isAdmin();
  if (isAdmin()) el("open-add").hidden = true;
  el("library-title").textContent = state.viewing ? `Collection de ${displayName(state.viewing.username)}` : "Mon deck";
  // Chez un ami : seulement ses compteurs, ni la présentation ni les boutons d'ajout.
  el("app-intro").hidden = Boolean(state.viewing) && !deck().length;
  el("app-intro").classList.toggle("viewing", Boolean(state.viewing));
  el("search-label").textContent = state.viewing ? "Rechercher dans cette collection" : "Rechercher dans mon deck";
  const note = el("viewing-note");
  note.hidden = !state.viewing;
}

function renderAll() {
  rebuildDeck();
  saveOfflineCopy();
  renderSession();
  renderHero();
  renderBrands();
  renderLibrary();
  renderCompareBar();
  renderRoute();
}

/* Chiffres du deck : quatre tuiles, les records mènent à leur fiche. */
function deckStats() {
  const cars = deck();
  const brands = new Map();
  cars.forEach((car) => car.brand && brands.set(car.brand, (brands.get(car.brand) || 0) + 1));
  const [topBrand, topCount] = [...brands].sort((a, b) => b[1] - a[1])[0] || [];
  const owned = cars.filter((car) => car.status === "owned").length;
  const strongest = cars.filter((car) => car.power_ch).sort((a, b) => b.power_ch - a.power_ch)[0];
  const oldest = cars.filter((car) => car.year).sort((a, b) => a.year - b.year)[0];
  const tile = ({ label, value, detail, car, mark = "" }) => {
    const body = `<span class="dstat-label">${label}</span><strong class="dstat-value">${value}${mark}</strong><span class="dstat-detail">${esc(detail)}</span>`;
    return car ? `<a class="dstat is-link" href="#${esc(car.slug)}">${body}</a>` : `<div class="dstat">${body}</div>`;
  };
  return [
    tile({ label: "Voitures", value: cars.length, detail: owned ? `dont ${plural(owned, "possédée")}` : "dans le deck" }),
    tile({ label: "Marques", value: brands.size, detail: topCount > 1 ? `${topBrand} en tête` : "toutes différentes" }),
    tile(strongest
      ? { label: "La plus puissante", value: `${strongest.power_ch} ch`, detail: strongest.name, car: strongest, mark: specMark(strongest.specs.power) }
      : { label: "La plus puissante", value: "–", detail: "Non renseigné" }),
    tile(oldest
      ? { label: "La doyenne", value: oldest.year, detail: oldest.name, car: oldest }
      : { label: "La doyenne", value: "–", detail: "Non renseigné" }),
  ].join("");
}

function renderGauges() {
  const root = el("deck-stats");
  root.hidden = !deck().length;
  if (!root.hidden) root.innerHTML = deckStats();
}

/* Succès : calculés depuis le deck, ils ne rapportent rien. Une valeur inconnue ne compte pas. */
const withStatus = (status) => (cars) => cars.filter((car) => car.status === status).length;
const withYear = (test) => (cars) => cars.filter((car) => car.year && test(car.year)).length;
const BADGES = [
  { name: "Premier pas", what: "1re voiture du deck", goal: 1, count: (cars) => cars.length },
  { name: "Collectionneur", what: "10 voitures", goal: 10, count: (cars) => cars.length },
  { name: "Garage plein", what: "25 voitures", goal: 25, count: (cars) => cars.length },
  { name: "Musée", what: "50 voitures", goal: 50, count: (cars) => cars.length },
  { name: "Éclectique", what: "5 marques différentes", goal: 5, count: (cars) => new Set(cars.map((car) => car.brand).filter(Boolean)).size },
  { name: "Grand salon", what: "10 marques différentes", goal: 10, count: (cars) => new Set(cars.map((car) => car.brand).filter(Boolean)).size },
  { name: "Ancêtre", what: "Une voiture sortie avant 1960", goal: 1, count: withYear((year) => year < 1960) },
  { name: "Années 80", what: "Une voiture sortie dans les années 1980", goal: 1, count: withYear((year) => year >= 1980 && year < 1990) },
  { name: "Dernier cri", what: "Une voiture sortie en 2020 ou après", goal: 1, count: withYear((year) => year >= 2020) },
  { name: "Cavalerie", what: "Une voiture de 500 ch ou plus", goal: 1, count: (cars) => cars.filter((car) => car.power_ch >= 500).length },
  { name: "Hypercar", what: "Une voiture de 1 000 ch ou plus", goal: 1, count: (cars) => cars.filter((car) => car.power_ch >= 1000).length },
  { name: "Propriétaire", what: "Une voiture marquée « Possédée »", goal: 1, count: withStatus("owned") },
  { name: "Pilote", what: "3 voitures marquées « Essayée »", goal: 3, count: withStatus("driven") },
  { name: "Rêveur", what: "5 voitures marquées « Rêvée »", goal: 5, count: withStatus("dream") },
  { name: "Bien rangé", what: "3 dossiers", goal: 3, count: () => (state.viewing ? state.ownFolders : state.folders.length) || 0 },
];
const BADGE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.3 6.8 19l1-5.8-4.2-4.1 5.8-.8z"/></svg>';

/** Les succès du profil, calculés sur sa propre collection. */
function badgesHtml() {
  const cars = state.ownCars || [];
  const list = BADGES.map((badge) => ({ ...badge, done: Math.min(badge.goal, badge.count(cars)) }));
  const earned = list.filter((badge) => badge.done >= badge.goal).length;
  return `<div class="badges-head"><h2 class="display-sm">Mes succès</h2><span class="badges-count">${earned} sur ${list.length}</span></div>
    <ul class="badge-list">${list.map((badge) => {
      const done = badge.done >= badge.goal;
      return `<li class="${done ? "is-earned" : ""}">${done ? BADGE_ICON : ""}<strong>${esc(badge.name)}</strong><span>${esc(badge.what)}</span><em>${done ? "Obtenu" : `${badge.done} / ${badge.goal}`}</em></li>`;
    }).join("")}</ul>`;
}

/* Fiche */
function specRow(car, key, label) {
  const spec = car.specs[key];
  if (!spec) {
    return `<div class="spec-row"><dt>${label}</dt><dd class="unknown">Non renseigné</dd></div>`;
  }
  return `<div class="spec-row"><dt>${label}</dt><dd>${esc(spec.value)}${specMark(spec)}${safeUrl(spec.link?.url) ? ` <a class="spec-link" href="${esc(safeUrl(spec.link.url))}" target="_blank" rel="noopener" data-tip="Source : ${esc(spec.link.label)}">source</a>` : ""}</dd></div>`;
}

function specCells(car) {
  const cell = (value, label, spec) =>
    `<div class="spec-cell"><div class="spec-value">${esc(value)}${specMark(spec)}</div><span class="label">${esc(label)}</span></div>`;
  const cells = [];
  if (car.power_ch) cells.push(cell(`${car.power_ch} ch`, "Puissance", car.specs.power));
  const ratio = ratioOf(car);
  if (ratio) cells.push(cell(`${ratio} ch/t`, "Poids/puissance", car.specs.power));
  const speed = car.specs.top_speed;
  if (speed) cells.push(cell(speed.value, "Vitesse maximale", speed));
  const sprint = car.specs.zero_100;
  if (sprint) {
    const [label, value] = sprint.value.includes(" : ") ? sprint.value.split(" : ") : ["Accélération", sprint.value];
    cells.push(cell(value, label, sprint));
  }
  if (car.weight_kg) cells.push(cell(`${car.weight_kg} kg`, "Poids", car.specs.weight));
  return cells.join("");
}

const photoTag = (photo) => (photo.custom
  ? (photo.author === "toi" ? "Ma photo" : `Photo de ${photo.author}`)
  : "");

function setPhotoTag(id, photo) {
  const tag = el(id);
  if (!tag) return;
  tag.textContent = photoTag(photo);
  tag.hidden = !photo.custom;
}

const creditText = (photo) => (photo.custom
  ? `Photo de ${photo.author}`
  : `Photo : ${photo.author}, ${photo.license}`);

/** Actions sur la photo affichée, puis ajout de photos. */
function mainPhotoControl(car, index) {
  const photo = car.photos[index];
  // Sans photo, le grand bouton du cadre suffit.
  const buttons = !photo ? [] : [`<label class="add-icon photo-add" data-tip="Ajouter une photo">
    ${photoIcon('<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><path d="M12 10v6M9 13h6"/>')}
    <input type="file" accept="image/*" aria-label="Ajouter une photo" data-add-photo>
  </label>`];
  if (photo) {
    buttons.push(iconButton("Chercher une photo libre", "data-find-photo", '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6"/>'));
    buttons.push(photo.custom || photo.free
      ? iconButton("Supprimer cette photo", `data-delete-photo="${index}"`, '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>')
      : iconButton("Masquer cette photo", `data-hide-photo="${index}"`, '<path d="M3 3l18 18M10 6a9 9 0 0 1 12 6 12 12 0 0 1-3 4M6 7a13 13 0 0 0-4 5 10 10 0 0 0 14 5M10 10a3 3 0 0 0 4 4"/>'));
    buttons.push(index === 0
      ? `<span class="photo-icon is-main" role="img" aria-label="Photo principale" data-tip="C'est la photo principale">${photoIcon(STAR_PATH, "currentColor")}</span>`
      : iconButton("Choisir comme photo principale", `data-main-photo="${index}"`, STAR_PATH));
  }
  if (car.hiddenCount) {
    const label = car.hiddenCount > 1 ? `Rétablir ${car.hiddenCount} photos masquées` : "Rétablir 1 photo masquée";
    buttons.push(`<button type="button" class="photo-icon" data-restore-photos aria-label="${label}" data-tip="${label}">
      ${photoIcon('<path d="M2 12a11 11 0 0 1 20 0 11 11 0 0 1-20 0z"/><circle cx="12" cy="12" r="3"/>')}
      <span class="photo-count" aria-hidden="true">${car.hiddenCount}</span>
    </button>`);
  }
  return buttons.join("");
}

const STAR_PATH = '<path d="M12 3l2.8 5.9 6.2.8-4.5 4.4 1.1 6.4-5.6-3.1-5.6 3.1 1.1-6.4L3 9.7l6.2-.8z"/>';
const photoIcon = (paths, fill = "none") => `<svg viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true">${paths}</svg>`;
const iconButton = (label, attribute, paths) => `<button type="button" class="photo-icon" ${attribute} aria-label="${label}" data-tip="${label}">${photoIcon(paths)}</button>`;

function emptyStage(car) {
  if (!canEdit() || !inOwnDeck(car)) return `<div class="no-photo">Pas encore de photo</div>`;
  return `<div class="no-photo empty-stage">
    <p>Pas encore de photo pour cette version.</p>
    <div class="empty-actions">
      <label class="button button-primary photo-add">Ajouter ma photo<input type="file" accept="image/*" data-add-photo></label>
      <button type="button" class="button button-on-dark" data-find-photo>Chercher une photo libre</button>
    </div>
  </div>`;
}

/** Les valeurs connues d'abord : les manques sont regroupés, à compléter d'un geste. */
function specsHtml(car) {
  const missing = [];
  const groups = SPEC_GROUPS.map(([title, rows]) => {
    const known = rows.filter(([key]) => car.specs[key]);
    rows.filter(([key]) => !car.specs[key]).forEach(([key, label]) => missing.push([key, label]));
    if (!known.length) return "";
    return `<section class="spec-group">
      <h3>${title}</h3>
      <dl>${known.map(([key, label]) => specRow(car, key, label)).join("")}</dl>
    </section>`;
  }).join("");
  if (!missing.length) return groups;
  const editable = canEdit() && inOwnDeck(car);
  const count = missing.length > 1 ? `${missing.length} informations` : "1 information";
  return `${groups}<details class="missing-specs"${groups ? "" : " open"}>
    <summary>${count} ${editable ? `à compléter` : `non ${missing.length > 1 ? "renseignées" : "renseignée"}`}</summary>
    <dl>${missing.map(([key, label]) => specRow(car, key, label)).join("")}</dl>
    ${editable ? `<div class="missing-actions">
      <button type="button" class="button button-primary" data-enrich>Chercher les infos manquantes</button>
      <button type="button" class="button button-secondary" data-edit-specs>Compléter à la main</button>
    </div>` : ""}
  </details>`;
}

function officialSources(car) {
  const sources = [...new Set(Object.values(car.specs).map((spec) => spec.source).filter(Boolean))];
  if (!sources.length) return "";
  const names = sources.map((source) => REFERENCE_SOURCES[source] || source).join(" et ");
  return `<p class="legend">Valeurs issues de sources ouvertes : ${esc(names)}. Une valeur absente n'y figure pas, ou varie selon les variantes de cette version.${sources.includes("EPA") ? " Les années de l'EPA sont les années-modèles américaines." : ""}${sources.includes("OVD") ? " Pour openvehicle-data, les années sont celles des immatriculations en Italie." : ""}</p>`;
}

/** La présentation : celle de Wikipédia, ou celle écrite par la personne pour sa collection. */
function summaryHtml(car) {
  const editable = canEdit() && inOwnDeck(car);
  if (!car.summary) {
    if (!editable) return "";
    return `<h2 class="display-md">Présentation</h2>
      <p class="summary-empty">Aucune présentation pour cette voiture.</p>
      <button type="button" class="button button-secondary" data-edit-summary>Écrire une présentation</button>`;
  }
  const edit = editable ? `<button type="button" class="theme-toggle" data-edit-summary aria-label="Modifier la présentation" data-tip="Modifier la présentation">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg>
    </button>` : "";
  const source = car.summaryEdited
    ? `<p class="summary-source">Texte écrit pour cette collection.</p>`
    : safeUrl(car.summary_url) ? `<p class="summary-source">Source : <a href="${esc(safeUrl(car.summary_url))}" target="_blank" rel="noopener" data-tip="Lire l'article sur Wikipédia">Wikipédia${car.summary_lang === "en" ? " (en anglais)" : ""}</a></p>` : "";
  return `<div class="summary-head"><h2 class="display-md">Présentation${car.summaryEdited ? `<span class="edited-mark">Modifié</span>` : ""}</h2>${edit}</div>
    <p class="summary${car.summaryEdited ? " summary-own" : ""}">${esc(car.summary)}</p>
    ${source}`;
}

function statusChoice(car) {
  if (!canEdit() || !inOwnDeck(car)) return car.status ? `<p class="status-line">${statusTag(car)}</p>` : "";
  const buttons = Object.entries(CAR_STATUS).map(([value, label]) =>
    `<button type="button" class="chip" data-status="${value}" aria-pressed="${car.status === value}">${label}</button>`).join("");
  const folder = state.folders.find((entry) => entry.id === car.folderId);
  return `<div class="status-choice" role="group" aria-label="Ma relation avec cette voiture">${buttons}</div>
    ${folder ? `<p class="folder-line">Dossier : <strong>${esc(folder.name)}</strong></p>` : ""}`;
}

/* Commentaires et réactions : attachés à la voiture d'une collection, pas au catalogue. */
const talk = { key: null, comments: [], reactions: [], draft: "", error: "" };
const REACTIONS = {
  like: ["J'aime", '<path d="M12 20l-7-7a4.6 4.6 0 0 1 7-6 4.6 4.6 0 0 1 7 6z"/>'],
  want: ["Je veux la même", '<path d="M12 3l2.8 5.9 6.2.8-4.5 4.4 1.1 6.4-5.6-3.1-5.6 3.1 1.1-6.4L3 9.7l6.2-.8z"/>'],
};

/** La voiture ouverte, si elle appartient bien à la collection regardée. */
function talkContext(car) {
  if (!state.user || !car) return null;
  const owner = state.viewing?.id || state.user.id;
  if (!state.items.some((item) => item.title === titleOf(car))) return null;
  return { owner, title: titleOf(car), key: `${owner}|${titleOf(car)}`, mine: owner === state.user.id };
}

function talkSlot(car) {
  const context = talkContext(car);
  if (!context) return "";
  return `<section class="car-talk" id="car-talk" data-owner="${esc(context.owner)}" data-title="${esc(context.title)}">${talkHtml(context)}</section>`;
}

function talkHtml(context) {
  if (talk.key !== context.key) return `<h2 class="display-sm">Commentaires</h2><p class="notes-help">Chargement…</p>`;
  const counts = (kind) => talk.reactions.filter((row) => row.kind === kind);
  const reactions = Object.entries(REACTIONS).map(([kind, [label, icon]]) => {
    const rows = counts(kind);
    const mine = rows.some((row) => row.user_id === state.user.id);
    return context.mine
      ? (rows.length ? `<span class="reaction" data-tip="${esc(label)}">${photoIcon(icon)} ${rows.length}</span>` : "")
      : `<button type="button" class="reaction" data-reaction="${kind}" aria-pressed="${mine}" aria-label="${esc(label)}" data-tip="${esc(label)}">${photoIcon(icon, mine ? "currentColor" : "none")} ${rows.length}</button>`;
  }).join("");
  const list = talk.comments.map((comment) => {
    const removable = comment.author_id === state.user.id || context.mine || isAdmin();
    const day = new Date(comment.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
    return `<li class="comment">
      <p class="comment-head"><strong>${esc(displayName(comment.author_name))}</strong> <span>${esc(day)}</span>${removable ? `<button type="button" class="text-link quiet" data-remove-comment="${esc(comment.id)}">Supprimer</button>` : ""}</p>
      <p class="comment-body">${esc(comment.body)}</p>
    </li>`;
  }).join("");
  return `<h2 class="display-sm">Commentaires</h2>
    ${reactions ? `<div class="reactions">${reactions}</div>` : ""}
    ${list ? `<ol class="comments">${list}</ol>` : `<p class="notes-help">Pas encore de commentaire. ${context.mine ? "Tes amis pourront en laisser ici." : "Lance la conversation."}</p>`}
    <form class="comment-form" id="comment-form">
      <label class="label" for="comment-text">Ton commentaire</label>
      <textarea id="comment-text" rows="3" maxlength="1000" placeholder="Une question, un souvenir, un avis…">${esc(talk.draft)}</textarea>
      <p class="form-error" id="comment-error" role="alert"${talk.error ? "" : " hidden"}>${esc(talk.error)}</p>
      <button type="submit" class="button button-primary" id="comment-submit">Publier</button>
    </form>`;
}

function paintTalk(context) {
  const slot = el("car-talk");
  if (slot && slot.dataset.owner === context.owner && slot.dataset.title === context.title) slot.innerHTML = talkHtml(context);
}

async function loadTalk(context) {
  const [comments, reactions] = await Promise.all([
    db.from("car_comments").select("id, author_id, author_name, body, created_at").eq("owner_id", context.owner).eq("title", context.title).order("created_at"),
    db.from("car_reactions").select("user_id, kind").eq("owner_id", context.owner).eq("title", context.title),
  ]);
  if (comments.error || reactions.error) {
    const slot = el("car-talk");
    if (slot && talk.key !== context.key) slot.innerHTML = `<h2 class="display-sm">Commentaires</h2><p class="notes-help">Les commentaires n'ont pas pu être chargés.</p>`;
    return;
  }
  if (talk.key !== context.key) {
    talk.draft = "";
    talk.error = "";
  }
  talk.key = context.key;
  talk.comments = comments.data;
  talk.reactions = reactions.data;
  paintTalk(context);
}

const currentTalk = () => {
  const slug = decodeURIComponent(location.hash.slice(1));
  return talkContext(carBySlug(slug) || catalogCar(slug));
};

async function submitComment(event) {
  event.preventDefault();
  const context = currentTalk();
  const body = el("comment-text").value.trim();
  if (!context || !body) return;
  el("comment-submit").disabled = true;
  const { data, error } = await db.from("car_comments")
    .insert({ owner_id: context.owner, title: context.title, body })
    .select("id, author_id, author_name, body, created_at").single();
  if (error) {
    talk.draft = body;
    talk.error = "Ton commentaire n'a pas pu être publié. Réessaie.";
    paintTalk(context);
    return;
  }
  talk.comments = [...talk.comments, data];
  talk.draft = "";
  talk.error = "";
  paintTalk(context);
}

async function toggleReaction(kind) {
  const context = currentTalk();
  if (!context) return;
  const mine = talk.reactions.some((row) => row.kind === kind && row.user_id === state.user.id);
  const table = db.from("car_reactions");
  const { error } = mine
    ? await table.delete().eq("owner_id", context.owner).eq("title", context.title).eq("user_id", state.user.id).eq("kind", kind)
    : await table.insert({ owner_id: context.owner, title: context.title, kind });
  if (error) {
    showToast("Ta réaction n'a pas pu être enregistrée. Réessaie.");
    return;
  }
  talk.reactions = mine
    ? talk.reactions.filter((row) => !(row.kind === kind && row.user_id === state.user.id))
    : [...talk.reactions, { user_id: state.user.id, kind }];
  paintTalk(context);
}

function notesHtml(car) {
  if (canEdit() && inOwnDeck(car)) {
    return `<section class="car-notes">
      <h2 class="display-sm"><label for="car-notes">Mes notes</label></h2>
      <textarea id="car-notes" data-slug="${esc(car.slug)}" rows="4" maxlength="${MAX_NOTES}" placeholder="Un souvenir, un prix payé, un point à surveiller…">${esc(itemOf(car)?.notes || "")}</textarea>
      <p class="notes-help"><span id="notes-status" role="status"></span> Tes amis peuvent les lire tant que ta collection est partagée.</p>
    </section>`;
  }
  if (!car.notes) return "";
  const author = state.viewing ? `Notes de ${esc(displayName(state.viewing.username))}` : "Mes notes";
  return `<section class="car-notes"><h2 class="display-sm">${author}</h2><p class="notes-text">${esc(car.notes)}</p></section>`;
}

function detailHtml(car) {
  const hasTextValues = Object.values(car.specs).some((s) => s.from_text);
  const photos = car.photos;
  const cells = specCells(car);

  return `<section class="detail-hero">
      <div class="wrap detail-title">
        <a class="back" href="#" data-tip="Revenir à la liste">${backLabel()}</a>
        <div class="detail-eyebrow">
          <span class="label">${esc(car.brand)}</span>
          ${car.example ? `<span class="badge">Exemple</span>` : ""}
        </div>
        <h1 class="display-xl">${esc(car.name)}</h1>
      </div>
      <div class="stage">
        ${photos.length ? `<button type="button" class="stage-zoom" data-zoom aria-label="Agrandir la photo" data-tip="Agrandir la photo"><img id="hero-photo" src="${esc(photos[0].file)}" alt="${esc(car.name)}"></button><span class="photo-tag" id="hero-tag"${photos[0].custom ? "" : " hidden"}>${esc(photoTag(photos[0]))}</span>` : emptyStage(car)}
      </div>
      <div class="thumbs-band"><div class="wrap">
        ${photos.length > 1 ? `<div class="thumbs">${photos.map((photo, i) => `
          <button type="button" data-photo="${i}" aria-label="Voir la photo ${i + 1}" data-tip="Voir la photo ${i + 1}" aria-current="${i === 0}">
            <img src="${esc(photo.thumb || photo.file)}" alt="" loading="lazy">
            ${photo.custom ? `<span class="thumb-tag" aria-label="Photo personnelle">${photoIcon('<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3"/>')}</span>` : ""}
          </button>`).join("")}</div>` : ""}
        ${photos.length ? `<div class="photo-bar">
          <p class="photo-credit" id="hero-credit">${esc(creditText(photos[0]))}</p>
          </div>` : ""}
        ${canEdit() && inOwnDeck(car) ? `<div class="photo-actions" id="main-photo-slot">${mainPhotoControl(car, 0)}</div><p class="main-photo-state" id="photo-notice" role="status"></p>` : ""}
      </div></div>
    </section>
    ${cells ? `<div class="wrap"><div class="spec-strip">${cells}</div></div>` : ""}
    <section class="section">
      <div class="wrap detail-body">
        <div>
          <div class="model-actions sheet-actions">${cardActions(car, { sheet: false })}</div>
          ${statusChoice(car)}
          ${summaryHtml(car)}
          ${notesHtml(car)}
          ${talkSlot(car)}
          ${state.user && !isAdmin() ? `<div class="actions"><button type="button" class="text-link quiet" data-report-sheet="${esc(titleOf(car))}" data-tip="Signaler une valeur fausse ou une mauvaise photo">Signaler une erreur</button></div>` : ""}
          ${isAdmin() ? `<div class="actions"><button type="button" class="text-link" data-edit-sheet="${esc(car.slug)}" data-tip="Corriger les valeurs de cette fiche pour tout le monde">Corriger cette fiche ›</button>
            ${catalogCar(car.slug)?.photos?.length || catalogCar(car.slug)?.photoSent ? "" : `<button type="button" class="text-link" data-add-photo="${esc(car.slug)}" data-tip="Choisir une photo libre pour cette fiche">Ajouter une photo ›</button>`}
            <button type="button" class="text-link quiet" data-remove-sheet="${esc(titleOf(car))}" data-tip="Effacer cette fiche pour tous les comptes">Supprimer la fiche pour tout le monde</button></div>` : ""}
        </div>
        <div>
          <div class="spec-tools">
            <button type="button" class="help-dot" aria-label="Comprendre cette fiche" data-help="${esc("Le pourcentage de complétude indique combien des 16 informations sont remplies, pas si elles sont vérifiées. * : valeur lue dans le texte de l'article, à vérifier. « Modifié » : valeur changée dans cette collection, le catalogue n'a pas changé.")}">?</button>
            ${canEdit() && inOwnDeck(car) ? `<button type="button" class="theme-toggle" data-edit-specs aria-label="Modifier les informations" data-tip="Modifier les informations">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg>
            </button>
            ${car.customSpecs ? `<button type="button" class="theme-toggle" data-reset-specs aria-label="Réinitialiser toutes les informations" data-tip="Réinitialiser toutes les informations">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M4 5v5h5M5 10a8 8 0 1 1-1 5"/></svg>
            </button>` : ""}` : ""}
          </div>
          ${car.variant ? `<p class="note">Ce modèle a plusieurs générations. Cette fiche décrit la version <strong>${esc(car.variant)}</strong>.</p>` : ""}
          ${specsHtml(car)}
          ${hasTextValues ? `<p class="legend">* Valeur extraite du texte de l'article, à vérifier. Elle peut concerner une autre version du modèle.</p>` : ""}
          ${officialSources(car)}
          ${car.customSpecs ? `<p class="legend">« Modifié » : valeur changée dans cette collection. Le catalogue n'a pas changé.</p>` : ""}
          ${car.photos.some((photo) => photo.scope === "model") ? `<p class="legend">Photo du modèle, pas forcément de cette version.</p>` : ""}
          ${sheetDates(car)}
        </div>
      </div>
    </section>
    ${photos.some((photo) => !photo.custom) ? `<section class="credits"><div class="wrap">
      <h2>Crédits photos</h2>
      <ol>${photos.filter((photo) => !photo.custom).map((photo) => `<li>${esc(photo.author)}, ${safeUrl(photo.license_url)
        ? `<a href="${esc(photo.license_url)}" target="_blank" rel="noopener" data-tip="Lire la licence de cette photo">${esc(photo.license)}</a>`
        : esc(photo.license)}${safeUrl(photo.source_url)
        ? (photo.origin === "upload"
          ? ` (<a href="${esc(photo.source_url)}" target="_blank" rel="noopener" data-tip="Voir la source de cette photo">source</a>)`
          : ` (<a href="${esc(photo.source_url)}" target="_blank" rel="noopener" data-tip="Voir la photo sur Wikimedia Commons">Wikimedia Commons</a>)`) : ""}</li>`).join("")}</ol>
    </div></section>` : ""}`;
}

/* Comparaison */
function numberIn(text) {
  const match = String(text || "").match(/\d+(?:[.,]\d+)?/);
  return match ? parseFloat(match[0].replace(",", ".")) : null;
}

/** Temps d'accélération : comparables seulement sur le même exercice (0-100 ou 0-60). */
function sprintParts(car) {
  const value = car.specs.zero_100?.value || "";
  const [target, time] = value.includes(" : ") ? value.split(" : ") : ["", value];
  return { target, time: numberIn(time) };
}

function compareRow(label, cars, read, { long = false } = {}) {
  const cells = cars.map(read);
  const numbers = cells.map((c) => c.num).filter((n) => n !== null && n !== undefined);
  const direction = cells.find((c) => c.better)?.better;
  let best = null;
  if (direction && numbers.length >= 2 && new Set(numbers).size > 1) {
    best = direction === "high" ? Math.max(...numbers) : Math.min(...numbers);
  }
  // Sur téléphone, un texte long s'empile sous le nom de sa voiture, et une ligne toute vide disparaît.
  const rowClass = [long && "long-row", cells.every((c) => !c.text) && "empty-row"].filter(Boolean).join(" ");
  return `<tr${rowClass ? ` class="${rowClass}"` : ""}><th scope="row">${esc(label)}</th>${cells.map((c, i) => {
    const owner = `data-car="${esc(cars[i].name)}"`;
    if (!c.text) return `<td class="unknown" ${owner}>Non renseigné</td>`;
    return `<td class="${c.num === best && best !== null ? "best" : ""}" ${owner}>${esc(c.text)}${specMark(c.star)}</td>`;
  }).join("")}</tr>`;
}

/** Une voiture comparée garde les valeurs de la collection d'où elle vient. */
function compareCar(slug) {
  const car = catalogCar(slug);
  if (!car) return null;
  const info = state.compareInfo[slug];
  const own = !info?.owner && !state.viewing && state.items.find((item) => item.title === titleOf(car));
  return withEditedSpecs(car, own ? own.custom_specs : info?.specs);
}

function comparePhoto(car) {
  return state.compareInfo[car.slug]?.photo || car.photos[0]?.file || "";
}

function compareOwner(car) {
  const owner = state.compareInfo[car.slug]?.owner;
  return owner ? `Collection de ${owner}` : inOwnDeck(car) ? "Mon deck" : "";
}

function compareHtml(cars) {
  const sameSprint = new Set(cars.map((c) => sprintParts(c).target).filter(Boolean)).size === 1;
  const specCell = (key, better) => (car) => {
    const spec = car.specs[key];
    return { text: spec?.value, star: spec, num: better ? numberIn(spec?.value) : null, better };
  };
  const key = [
    compareRow("Année", cars, (c) => ({ text: c.year })),
    compareRow("Puissance", cars, (c) => ({ text: c.power_ch && `${c.power_ch} ch`, num: c.power_ch, star: c.specs.power, better: "high" })),
    compareRow("Poids/puissance", cars, (c) => ({ text: ratioOf(c) && `${ratioOf(c)} ch/t`, num: ratioOf(c), star: c.specs.power, better: "high" })),
    compareRow("Vitesse maximale", cars, specCell("top_speed", "high")),
    compareRow("Accélération", cars, (c) => ({
      text: c.specs.zero_100?.value,
      star: c.specs.zero_100,
      num: sameSprint ? sprintParts(c).time : null,
      better: sameSprint ? "low" : undefined,
    })),
    compareRow("Poids", cars, (c) => ({ text: c.weight_kg && `${c.weight_kg} kg`, num: c.weight_kg, star: c.specs.weight, better: "low" })),
  ].join("");
  const shown = new Set(["top_speed", "zero_100", "weight", "power"]);
  const groups = SPEC_GROUPS.map(([title, rows]) => {
    const rest = rows.filter(([k]) => !shown.has(k));
    if (!rest.length) return "";
    return `<tr class="group"><th colspan="${cars.length + 1}" scope="colgroup">${title}</th></tr>`
      + rest.map(([k, label]) => compareRow(label, cars, specCell(k), { long: true })).join("");
  }).join("");

  return `<section class="compare-head"><div class="wrap">
      <a class="back" href="#" data-tip="Revenir à la liste">${backLabel()}</a>
      <h1 class="display-xl">Comparaison</h1>
    </div></section>
    <section class="section"><div class="wrap">
      <div class="compare-scroll"><table class="compare-table" style="--cars: ${cars.length}">
        <thead><tr>
          <td></td>
          ${cars.map((car) => `<th scope="col" class="compare-car">
            ${comparePhoto(car) ? `<img src="${esc(comparePhoto(car))}" alt="">` : ""}
            <a href="#${esc(car.slug)}">${esc(car.name)}</a>
            <span class="compare-owner">${esc(compareOwner(car))}</span>
            <button type="button" class="text-link quiet" data-uncompare="${esc(car.slug)}">Retirer</button>
          </th>`).join("")}
        </tr></thead>
        <tbody>${key}${groups}</tbody>
      </table></div>
      <p class="legend">En bleu : la meilleure valeur. * Valeur extraite du texte de l'article, à vérifier. « Modifié » : valeur changée dans la collection.</p>
    </div></section>`;
}

function renderCompareBar() {
  const count = state.compare.length;
  const onCompare = location.hash.startsWith("#comparer:");
  const bar = el("compare-bar");
  bar.hidden = count === 0 || onCompare;
  document.body.classList.toggle("has-compare-bar", !bar.hidden);
  if (bar.hidden) return;
  el("compare-thumbs").innerHTML = state.compare.map((slug) => {
    const car = catalogCar(slug);
    if (!car) return "";
    const photo = comparePhoto(car);
    return `<button type="button" class="compare-thumb" data-unselect="${esc(slug)}" aria-label="Retirer ${esc(car.name)} de la comparaison" data-tip="Retirer ${esc(car.name)} de la comparaison">
      ${photo ? `<img src="${esc(photo)}" alt="">` : ""}<span aria-hidden="true">×</span>
    </button>`;
  }).join("");
  el("compare-count").textContent = state.compareFull
    ? `${MAX_COMPARE} voitures maximum : retires-en une pour en ajouter une autre.`
    : count < 2
      ? "1 voiture sélectionnée. Choisis-en au moins une autre."
      : `${count} voitures sélectionnées.`;
  const go = el("compare-go");
  go.setAttribute("href", `#comparer:${state.compare.join(",")}`);
  go.setAttribute("aria-disabled", String(count < 2));
}

function setCompare(list) {
  state.compare = list;
  state.compareFull = false;
  if (state.user) {
    save(`compare.${state.user.id}`, list);
    save(`compareInfo.${state.user.id}`, state.compareInfo);
  }
}

function toggleCompare(slug) {
  if (state.compare.includes(slug)) {
    setCompare(state.compare.filter((s) => s !== slug));
    return false;
  }
  if (state.compare.length >= MAX_COMPARE) {
    state.compareFull = true;
    return false;
  }
  {
    const car = carBySlug(slug) || catalogCar(slug);
    state.compareInfo[slug] = {
      owner: state.viewing ? displayName(state.viewing.username) : null,
      photo: car?.photos[0] && !car.photos[0].custom ? car.photos[0].file : null,
      specs: car?.customSpecs || null,
    };
    setCompare([...state.compare, slug]);
  }
  return true;
}

/** La photo que le visiteur regarde quand il clique sur « Comparer ». */
function comparisonSource(button) {
  return button.closest(".model-card")?.querySelector(".model-photo img")
    || (button.closest("#hero") && el("hero").querySelector(".showroom-photo.is-active"))
    || (button.closest("#detail") && el("hero-photo"))
    || null;
}

/** La photo se réduit en suivant une courbe, puis rejoint sa miniature dans la barre. */
function flyToCompareBar(source, from, slug) {
  const target = [...el("compare-thumbs").children].find((thumb) => thumb.dataset.unselect === slug);
  if (!target) return;
  const pop = () => target.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.2)" }, { transform: "scale(1)" }],
    { duration: 240, easing: "ease-out" },
  );
  if (!source || !from || calmMotion()) {
    if (!calmMotion()) pop();
    return;
  }
  const to = target.getBoundingClientRect();
  if (!from.width || !to.width) return;
  const clone = document.createElement("img");
  clone.src = source.currentSrc || source.src;
  clone.alt = "";
  clone.className = "compare-flyer";
  document.body.append(clone);
  target.style.visibility = "hidden";
  const frame = (rect, radius, opacity = 1) => ({
    left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: radius, opacity,
  });
  const middle = {
    left: from.left + (to.left - from.left) * 0.55,
    top: Math.min(from.top, to.top) + (to.top - from.top) * 0.35,
    width: Math.max(to.width * 2.2, from.width * 0.42),
    height: Math.max(to.height * 2.2, from.height * 0.42),
  };
  const flight = clone.animate(
    [frame(from, "0"), { ...frame(middle, "24%"), offset: 0.55 }, frame(to, "50%")],
    { duration: 620, easing: "cubic-bezier(.45, .05, .25, 1)", fill: "forwards" },
  );
  const land = () => {
    clone.remove();
    target.style.visibility = "";
    pop();
  };
  flight.onfinish = land;
  flight.oncancel = land;
}

/* Navigation */
function renderRoute() {
  if (isAdmin() && !state.viewing && !location.hash) history.replaceState(null, "", "#admin:indicateurs");
  const hash = decodeURIComponent(location.hash.slice(1));
  let compareCars = null;
  if (hash.startsWith("comparer:")) {
    compareCars = hash.slice(9).split(",").map(compareCar).filter(Boolean).slice(0, MAX_COMPARE);
    if (compareCars.length < 2) compareCars = null;
  }
  const accounts = hash === "comptes" && isAdmin();
  const admin = (hash === "admin" || hash.startsWith("admin:")) && isAdmin();
  const profile = hash === "profil" && Boolean(state.user);
  const discover = hash === "decouvrir" && Boolean(state.user);
  const discoveries = hash === "decouvertes" && Boolean(state.user) && !isAdmin();
  const shopPage = hash === "boutique" && Boolean(state.user) && !isAdmin();
  // Une voiture ouverte depuis une comparaison peut venir de la collection d'un ami.
  // L'administration ouvre aussi les fiches qui ne sont dans aucun deck.
  const car = carBySlug(hash) || compareCar(hash) || (isAdmin() ? catalogCar(hash) : null) || null;
  el("library").hidden = Boolean(car || compareCars || accounts || admin || profile || discover || discoveries || shopPage);
  el("discover").hidden = !discover;
  el("discoveries").hidden = !discoveries;
  el("shop").hidden = !shopPage;
  el("coin-pill").hidden = !canEdit() || isAdmin() || state.coins === undefined;
  el("profile").hidden = !profile;
  el("detail").hidden = !car;
  el("compare").hidden = !compareCars;
  el("accounts").hidden = !accounts;
  el("admin").hidden = !admin;
  document.title = car ? `${car.name} · CarPocket` : compareCars ? "Comparaison · CarPocket" : admin ? "Administration · CarPocket" : accounts ? "Comptes · CarPocket" : profile ? "Mon profil · CarPocket" : discover ? "Mes amis · CarPocket" : shopPage ? "Boutique · CarPocket" : "CarPocket";
  // Une actualisation ne doit pas effacer une note en cours de saisie.
  const active = document.activeElement;
  const typing = car && el("detail").contains(active)
    && ((active.id === "car-notes" && active.dataset.slug === car.slug) || active.id === "comment-text");
  if (car && !typing) el("detail").innerHTML = detailHtml(car);
  const context = car ? talkContext(car) : null;
  if (context && talk.key !== context.key) loadTalk(context);
  if (compareCars) el("compare").innerHTML = compareHtml(compareCars);
  if (accounts) renderAccounts();
  if (admin) window.CarPocketAdmin?.render(hash.slice(6));
  if (profile) renderProfile();
  if (discover) renderDiscover();
  if (discoveries) window.CarPocketBooster?.renderDiscoveries();
  if (shopPage) renderShop();
}

let openMissingNext = null;

function route() {
  renderRoute();
  renderCompareBar();
  window.scrollTo(0, 0);
  if (openMissingNext && decodeURIComponent(location.hash.slice(1)) === openMissingNext) revealMissing();
  openMissingNext = null;
}

/* Ajout, retrait et photo principale */
async function fetchCatalog() {
  const response = await fetch(`cars.json?t=${Date.now()}`, { cache: "no-store" });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

let toastTimer = null;
let pollTimer = null;
function schedulePoll() {
  clearTimeout(pollTimer);
  if (state.user && pendingItems().some((item) => item.status !== "failed")) pollTimer = setTimeout(poll, POLL_MS);
}

function showToast(html, { undo = false, duration = 10000 } = {}) {
  const toast = el("toast");
  el("toast-text").innerHTML = html;
  el("toast-undo").hidden = !undo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
}

/** Les voitures qui viennent d'arriver au catalogue, annoncées avec un lien vers leur fiche. */
function announceReady(waiting) {
  const ready = waiting.map((title) => state.catalog.find((car) => titleOf(car) === title)).filter(Boolean);
  if (!ready.length) return;
  showToast(ready.length === 1
    ? `<strong>${esc(ready[0].name)}</strong> est prête. <a href="#${esc(ready[0].slug)}">Voir la fiche</a>`
    : `<strong>${ready.length} voitures</strong> sont prêtes dans ton deck.`);
}

async function poll() {
  const waiting = pendingItems().filter((item) => item.status !== "failed").map((item) => item.name);
  try {
    state.catalog = await fetchCatalog();
    announceReady(waiting);
    const running = pendingItems().filter((item) => item.status !== "failed" && !state.starting.has(item.name));
    await Promise.all(running.map(async (item) => {
      const { failed, found } = await server("car-status", { title: item.name });
      if (failed) state.failed.add(item.name);
      if (found) state.robotStarted.add(item.name);
      // Le lancement a pu se perdre (page fermée, GitHub lent) : on le relance une fois.
      const row = state.items.find((entry) => entry.title === item.name);
      const waited = row ? Date.now() - Date.parse(row.added_at) : 0;
      if (found === false && waited > RELAUNCH_MS && !state.relaunched.has(item.name)) {
        state.relaunched.add(item.name);
        await startRobot(item.name);
      }
    }));
  } catch { /* on réessaiera au prochain passage */ }
  state.compare = state.compare.filter((slug) => catalogCar(slug));
  renderAll();
  schedulePoll();
}

async function startRobot(name) {
  state.failed.delete(name);
  state.starting.add(name);
  try {
    await server("request-car", { title: name });
  } catch {
    state.failed.add(name);
  } finally {
    state.starting.delete(name);
  }
  renderLibrary();
  schedulePoll();
}

async function addCar(name, thumb) {
  const row = { user_id: state.user.id, title: name, thumb: safeUrl(thumb) || null };
  const { data, error } = await db.from("deck_items").insert(row).select(ITEM_FIELDS).single();
  if (error) {
    el("add-dialog").showModal();
    if (isDailyLimit(error)) {
      showAddQuota();
      setSuggestStatus("Limite du jour atteinte : cette voiture n'a pas été ajoutée.");
    } else setSuggestStatus("Cette voiture n'a pas pu être ajoutée. Réessaie dans un instant.");
    return;
  }
  state.items = [data, ...state.items];
  el("search").value = "";
  state.brand = "";
  if (location.hash) location.hash = "";
  renderAll();
  el("library-title").scrollIntoView();
  // Déjà dans le catalogue : rien à préparer, l'ajout est immédiat.
  if (!state.catalog.some((car) => titleOf(car) === name)) startRobot(name);
  refreshBuildQuota();
}

function photoNotice(text) {
  const notice = el("photo-notice");
  if (notice) notice.textContent = text;
}

/** Enregistre une modification des photos, puis met l'écran à jour. */
async function updateItem(car, changes) {
  const title = titleOf(car);
  const { data, error } = await db.from("deck_items").update(changes).eq("user_id", state.user.id).eq("title", title)
    .select("custom_updated_at").maybeSingle();
  if (error) return false;
  state.items = state.items.map((item) => (item.title === title ? { ...item, ...changes, ...data } : item));
  renderAll();
  return true;
}

const itemOf = (car) => state.items.find((item) => item.title === titleOf(car));

/** Réduit la photo et efface ses métadonnées, dont la position GPS du téléphone. */
async function preparePhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("photo"))), "image/jpeg", 0.85);
  });
}

async function addPhoto(car, file) {
  const item = itemOf(car);
  if (!item || !file) return;
  if ((item.custom_photos || []).length >= 20) {
    photoNotice("20 photos maximum par voiture : supprimes-en une pour en ajouter une autre.");
    return;
  }
  photoNotice("Envoi de la photo…");
  let path = null;
  try {
    const blob = await preparePhoto(file);
    path = `${state.user.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
    if (error) throw error;
    await signPhotos([path]);
    const saved = await updateItem(car, {
      custom_photos: [path, ...(item.custom_photos || [])],
      main_photo: path,
    });
    if (!saved) {
      await db.storage.from(PHOTO_BUCKET).remove([path]);
      throw new Error("enregistrement");
    }
    photoNotice("Photo ajoutée.");
  } catch {
    photoNotice("La photo n'a pas pu être ajoutée. Vérifie ta connexion et réessaie.");
  }
}

async function hidePhoto(car, index) {
  const photo = car.photos[index];
  const item = itemOf(car);
  if (!photo || !item) return;
  const changes = { hidden_photos: [...(item.hidden_photos || []), photo.key] };
  if (item.main_photo === photo.key) changes.main_photo = null;
  photoNotice(await updateItem(car, changes) ? "Photo masquée." : "La photo n'a pas pu être masquée. Réessaie.");
}

async function deletePhoto(car, index) {
  const photo = car.photos[index];
  const item = itemOf(car);
  if (!(photo?.custom || photo?.free) || !item) return;
  const changes = photo.free
    ? { free_photos: (item.free_photos || []).filter((entry) => entry.file !== photo.key) }
    : { custom_photos: (item.custom_photos || []).filter((path) => path !== photo.key) };
  if (item.main_photo === photo.key) changes.main_photo = null;
  if (!(await updateItem(car, changes))) throw new Error("Cette photo n'a pas pu être supprimée. Réessaie.");
  if (photo.custom) await db.storage.from(PHOTO_BUCKET).remove([photo.key]);
}

async function chooseMainPhoto(car, index) {
  const file = car.photos[index]?.key;
  if (!file) return;
  const title = titleOf(car);
  const { data, error } = await db.from("deck_items").update({ main_photo: file })
    .eq("user_id", state.user.id).eq("title", title).select("custom_updated_at").maybeSingle();
  if (error) {
    photoNotice("Le choix n'a pas pu être enregistré. Réessaie.");
    return;
  }
  state.items = state.items.map((item) => (item.title === title ? { ...item, main_photo: file, ...data } : item));
  renderAll();
  photoNotice("Photo principale choisie.");
}

/* Suggestions pendant la frappe */
const suggestCache = new Map();
let suggestTimer = null;
let suggestAbort = null;
let suggestItems = [];
let suggestIndex = -1;
let suggestParents = null;

async function searchCars(query) {
  const key = query.toLowerCase();
  if (suggestCache.has(key)) return suggestCache.get(key);
  suggestAbort?.abort();
  suggestAbort = new AbortController();
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
    generator: "search",
    gsrsearch: `${query}* hastemplate:"Infobox automobile"`,
    gsrnamespace: "0",
    gsrlimit: "30",
    prop: "pageimages|description",
    piprop: "thumbnail",
    pithumbsize: "240",
    pilimit: "30",
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, { signal: suggestAbort.signal });
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  const results = (data.query?.pages || [])
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ name: p.title, description: p.description || "", thumb: p.thumbnail?.source || "" }));
  suggestCache.set(key, results);
  return results;
}

function inDeck(name) {
  return state.items.some((item) => item.title === name);
}

function renderSuggestions() {
  const list = el("suggestions");
  list.innerHTML = suggestItems.map((item, i) => {
    const taken = inDeck(item.name);
    return `<li class="suggestion${item.plain ? " plain" : ""}" id="suggestion-${i}" role="option" data-index="${i}" aria-selected="${i === suggestIndex}" aria-disabled="${taken}">
      ${item.plain ? "" : `<div class="suggestion-photo">${safeUrl(item.thumb) ? `<img src="${esc(item.thumb)}" alt="">` : ""}</div>`}
      <div><strong>${esc(item.label || item.name)}</strong><small>${taken ? "Déjà dans ton deck" : esc(item.description)}</small></div>
    </li>`;
  }).join("");
  const input = el("add-name");
  input.setAttribute("aria-expanded", String(suggestItems.length > 0));
  if (suggestIndex >= 0) input.setAttribute("aria-activedescendant", `suggestion-${suggestIndex}`);
  else input.removeAttribute("aria-activedescendant");
  el("suggest-back").hidden = !suggestParents;
}

/** Les générations décrites sur une page : chacune a son encadré technique. */
async function pageVariants(title) {
  const params = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", origin: "*",
    titles: title, redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main",
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`);
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  const text = (data.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  const variants = new Map();
  for (const match of text.matchAll(/\{\{\s*infobox[ _]+(?:automobile|car)\b/gi)) {
    let depth = 0;
    let end = match.index;
    while (end < text.length - 1) {
      const pair = text.slice(end, end + 2);
      if (pair === "{{") { depth += 1; end += 2; }
      else if (pair === "}}") { depth -= 1; end += 2; if (depth === 0) break; }
      else end += 1;
    }
    const box = text.slice(match.index, end);
    if (!/\|\s*engine\s*=\s*\S/i.test(box)) continue;
    const name = (box.match(/\|\s*name\s*=\s*([^\n]*)/i)?.[1] || "")
      .split(/<br\s*\/?>/i)[0]
      .replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, "$1")
      .replace(/'{2,}/g, "")
      .replace(/\s*\|.*$/, "")
      .trim();
    if (!name || /[{}<>#]/.test(name) || variants.has(name)) continue;
    const image = (box.match(/\|\s*image\s*=\s*([^\n|]*)/i)?.[1] || "").trim();
    const thumb = image && !/[{}<>[\]]/.test(image)
      ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(image.replace(/^(file|image):/i, ""))}?width=240`
      : "";
    variants.set(name, thumb);
  }
  return [...variants].map(([name, thumb]) => ({ name, thumb }));
}

function setSuggestStatus(text) {
  el("suggest-status").textContent = text;
  el("suggest-status").hidden = !text;
}

/* Ajout en trois étapes : marque, modèle, puis version. */
const REFERENCE_SOURCES = { EPA: "EPA, États-Unis", ADEME: "ADEME, France", OVD: "openvehicle-data, CC BY 4.0" };
const REFERENCE_LINKS = {
  EPA: "https://www.fueleconomy.gov/",
  ADEME: "https://www.data.gouv.fr/datasets/ademe-car-labelling",
  OVD: "https://github.com/mirkobechini/openvehicle-data",
};
const FREE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,'’/()+&-]{1,79}$/u;
const picker = { step: "make", makes: [], make: null, models: [], model: null };
const makeFiles = new Map();
let searchRows = null;

/** La recherche directe charge tous les noms une seule fois, à la première saisie. */
async function loadSearchRows() {
  if (searchRows) return;
  searchRows = [];
  try {
    const response = await fetch("reference/search.json");
    if (!response.ok) throw new Error(String(response.status));
    searchRows = (await response.json()).map(([name, years, source]) => ({ name, years, source, key: compactName(name) }));
    if (el("add-dialog").open && picker.step === "make") renderPicker();
  } catch {
    searchRows = null;
  }
}

function directRows(text) {
  const words = text.split(/\s+/).map(compactName).filter(Boolean);
  if (!words.length || !searchRows) return [];
  const whole = compactName(text);
  return searchRows
    .filter((row) => words.every((word) => row.key.includes(word)))
    .sort((a, b) => Number(b.key.startsWith(whole)) - Number(a.key.startsWith(whole)) || a.name.length - b.name.length)
    .slice(0, 30)
    .map((row) => ({
      name: catalogTitle(row.name),
      label: row.name,
      description: row.source === "W"
        ? "Wikipédia"
        : [row.years, `Source : ${REFERENCE_SOURCES[row.source] || row.source}`].filter(Boolean).join(" · "),
      final: row.source !== "W",
      plain: true,
    }));
}

/** « Ferrari Speciale » n'est dans aucune liste, mais sa marque est connue : on peut le créer. */
function freeRowFromMake(text, known) {
  const typed = compactName(text);
  const make = picker.makes
    .filter((entry) => typed.startsWith(compactName(entry.n)) && typed !== compactName(entry.n))
    .sort((a, b) => b.n.length - a.n.length)[0];
  if (!make || !FREE_NAME.test(text)) return [];
  const words = text.trim().split(/\s+/);
  let count = 1;
  while (count < words.length && compactName(words.slice(0, count).join(" ")) !== compactName(make.n)) count += 1;
  if (count >= words.length) return [];
  return freeRow(text, `${make.n} ${words.slice(count).join(" ")}`, known);
}

const compactName = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const withMake = (make, name) => (compactName(name).startsWith(compactName(make)) ? name : `${make} ${name}`);
/** Une fiche déjà au catalogue sous une autre écriture (F 40, F40) est réutilisée. */
const catalogTitle = (name) => {
  const wanted = compactName(name);
  const car = state.catalog.find((entry) => compactName(titleOf(entry)) === wanted || compactName(entry.name) === wanted);
  return car ? titleOf(car) : name;
};

function freeRow(text, name, known) {
  const typed = compactName(text);
  if (!typed || !FREE_NAME.test(name) || known.some((entry) => compactName(entry) === typed)) return [];
  return [{
    name: catalogTitle(name),
    label: `Ajouter « ${text} »`,
    description: "Pas dans la liste : la fiche sera à compléter",
    final: true,
    plain: true,
  }];
}

function pickerRows(text) {
  const typed = compactName(text);
  const matches = (name) => !typed || compactName(name).includes(typed);
  if (picker.step === "make") {
    const makes = picker.makes.filter((make) => matches(make.n)).slice(0, typed ? 5 : undefined).map((make) => ({
      label: make.n,
      description: `Marque · ${plural(make.c, "modèle")}`,
      plain: true,
      pick: () => chooseMake(make),
    }));
    const direct = directRows(text);
    return [...makes, ...direct, ...freeRowFromMake(text, direct.map((row) => row.label))];
  }
  const make = picker.make.n;
  if (picker.step === "model") {
    const rows = picker.models.filter((model) => matches(model.n)).map((model) => ({
      label: model.n,
      description: model.v ? plural(model.v.length, "version") : "Wikipédia",
      plain: true,
      pick: () => chooseModel(model),
    }));
    return [...rows, ...freeRow(text, withMake(make, text), picker.models.map((model) => model.n))];
  }
  const { model } = picker;
  const wiki = model.w;
  const versions = (model.v || []).filter((version) => !wiki || compactName(withMake(make, version.n)) !== compactName(wiki));
  const rows = versions.filter((version) => matches(version.n)).map((version) => ({
    name: catalogTitle(withMake(make, version.n)),
    label: version.n,
    description: [version.y, `Source : ${REFERENCE_SOURCES[version.src] || version.src}`].filter(Boolean).join(" · "),
    final: true,
    plain: true,
  }));
  const general = wiki && !typed ? [{
    name: catalogTitle(wiki),
    label: `${model.n}, sans version précise`,
    description: "Wikipédia : tu pourras choisir une génération si la page en décrit",
    plain: true,
  }] : [];
  const fullName = compactName(text).startsWith(compactName(model.n)) ? withMake(make, text) : withMake(make, `${model.n} ${text}`);
  return [...general, ...rows, ...freeRow(text, fullName, (model.v || []).map((version) => version.n))];
}

function renderPicker() {
  const text = el("add-name").value.trim();
  const titles = {
    make: ["Marque ou voiture", "Ex. : Ferrari 488 Pista", "Tape un nom, ou choisis une marque."],
    model: [`${picker.make?.n} : modèle`, "Ex. : 488", "Choisis le modèle, ou tape-le s'il manque."],
    version: [`${picker.make?.n} ${picker.model?.n} : version`, "Ex. : Pista", "Choisis la version, ou tape-la si elle manque."],
  }[picker.step];
  el("add-step").textContent = titles[0];
  el("add-name").placeholder = titles[1];
  suggestItems = pickerRows(text);
  suggestIndex = -1;
  suggestParents = null;
  renderSuggestions();
  el("suggest-back").hidden = picker.step === "make";
  setSuggestStatus(suggestItems.length ? titles[2] : "Aucun résultat.");
  if (picker.step === "make" && text && !searchRows) loadSearchRows();
  // Une marque absente de la liste : on cherche directement sur Wikipédia.
  if (picker.step === "make" && !suggestItems.length && text.length >= 2 && (searchRows === null || searchRows.length)) searchWikipedia(text);
}

function searchWikipedia(query) {
  clearTimeout(suggestTimer);
  setSuggestStatus("Recherche sur Wikipédia…");
  suggestTimer = setTimeout(async () => {
    try {
      const results = await searchCars(query);
      if (el("add-name").value.trim() !== query || picker.step !== "make") return;
      suggestItems = results;
      suggestIndex = -1;
      renderSuggestions();
      setSuggestStatus(results.length ? "Marque absente de la liste : résultats de Wikipédia." : "Aucun résultat.");
    } catch (error) {
      if (error.name !== "AbortError") setSuggestStatus("La recherche n'a pas abouti. Réessaie.");
    }
  }, 350);
}

function goToStep(step) {
  picker.step = step;
  el("add-name").value = "";
  el("suggestions").scrollTop = 0;
  renderPicker();
  el("add-name").focus();
}

async function chooseMake(make) {
  setSuggestStatus("Chargement des modèles…");
  try {
    if (!makeFiles.has(make.f)) {
      const response = await fetch(`reference/${encodeURIComponent(make.f)}.json`);
      if (!response.ok) throw new Error(String(response.status));
      makeFiles.set(make.f, (await response.json()).models);
    }
  } catch {
    setSuggestStatus("Les modèles n'ont pas pu être chargés. Réessaie.");
    return;
  }
  picker.make = make;
  picker.models = makeFiles.get(make.f);
  goToStep("model");
}

function chooseModel(model) {
  picker.model = model;
  goToStep("version");
}

el("add-name").addEventListener("input", () => {
  clearTimeout(suggestTimer);
  suggestAbort?.abort();
  renderPicker();
});

async function pickSuggestion(index) {
  const item = suggestItems[index];
  if (item?.pick) {
    item.pick();
    return;
  }
  if (!item || inDeck(item.name)) return;
  if (!item.final) {
    setSuggestStatus("Recherche des générations…");
    const variants = await pageVariants(item.name).catch(() => []);
    if (suggestItems[index] !== item) return;
    if (variants.length >= 2) {
      suggestParents = suggestItems;
      suggestItems = variants.map((variant) => ({
        name: `${item.name}#${variant.name}`,
        label: variant.name,
        description: item.name,
        thumb: variant.thumb || item.thumb,
        final: true,
      }));
      suggestIndex = -1;
      renderSuggestions();
      setSuggestStatus(`${variants.length} générations sur cette page. Laquelle veux-tu ?`);
      return;
    }
  }
  el("add-dialog").close();
  if (picker.replacing) replaceCar(picker.replacing, item.name, item.thumb);
  else addCar(item.name, item.thumb);
}

el("add-name").addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (!suggestItems.length) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    suggestIndex = (suggestIndex + step + suggestItems.length) % suggestItems.length;
    renderSuggestions();
    el(`suggestion-${suggestIndex}`)?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter") {
    event.preventDefault();
    pickSuggestion(suggestIndex >= 0 ? suggestIndex : 0);
  }
});
el("suggest-back").addEventListener("click", () => {
  if (suggestParents) {
    suggestItems = suggestParents;
    suggestParents = null;
    suggestIndex = -1;
    renderSuggestions();
    el("suggest-back").hidden = picker.step === "make";
    setSuggestStatus("");
    el("add-name").focus();
    return;
  }
  goToStep(picker.step === "version" ? "model" : "make");
});
el("suggestions").addEventListener("error", (event) => {
  if (event.target.tagName === "IMG") event.target.remove();
}, true);
el("suggestions").addEventListener("click", (event) => {
  const item = event.target.closest("[data-index]");
  if (item) pickSuggestion(Number(item.dataset.index));
});
el("add-form").addEventListener("submit", (event) => event.preventDefault());
el("add-cancel").addEventListener("click", () => el("add-dialog").close());

async function loadMakes() {
  if (picker.makes.length) return;
  const response = await fetch("reference/makes.json");
  if (!response.ok) throw new Error(String(response.status));
  picker.makes = await response.json();
}

/* 2 voitures par jour, heure de Paris : la base refuse au-delà. Les boosters ne comptent pas. */
const DAILY_CARS = 2;
const DAILY_LIMIT_TEXT = "Tu as déjà ajouté 2 voitures aujourd'hui. Reviens demain, ou gagne des boosters dans les <a href=\"jeux/\">Jeux</a>.";
const isDailyLimit = (error) => error?.hint === "daily-car-limit";
const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function addsLeft() {
  const { data, error } = await db.from("deck_additions").select("title").eq("user_id", state.user.id).eq("added_on", parisToday());
  return error ? null : Math.max(0, DAILY_CARS - data.length);
}

/* « Ta journée » : la série, les ajouts et les boosters à gagner, remis à zéro à minuit (Paris). */
const day = { streak: null, adds: null, coins: null, today: null, limit: 600, earned: null, earnedLimit: 2, boosters: false };
const STREAK_CYCLE = 7;
const ICONS_DAY = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  pack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12l-1 3 1 3v12H6V9l1-3z"/><path d="M6 9h12"/></svg>',
};

function parisMinutesLeft() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const get = (type) => Number(parts.find((part) => part.type === type).value);
  return 24 * 60 - (get("hour") * 60 + get("minute"));
}

function renderDayReset() {
  const left = parisMinutesLeft();
  const hours = Math.floor(left / 60);
  el("day-reset").textContent = `Nouvelle journée dans ${hours ? `${hours} h ` : ""}${String(left % 60).padStart(hours ? 2 : 1, "0")} min`;
}
setInterval(() => { if (!el("build").hidden) renderDayReset(); }, 30000);

function renderStreak() {
  const box = el("streak");
  const length = day.streak?.length || 0;
  box.hidden = !length;
  if (!length) return;
  const step = ((length - 1) % STREAK_CYCLE) + 1;
  const toGo = STREAK_CYCLE - step;
  const dots = Array.from({ length: STREAK_CYCLE }, (_, i) => {
    const last = i === STREAK_CYCLE - 1;
    const done = i < step;
    return `<li class="${done ? "is-done" : ""}${i === step - 1 ? " is-today" : ""}${last ? " is-prize" : ""}">${last ? ICONS_DAY.pack : done ? ICONS_DAY.check : ""}</li>`;
  }).join("");
  const goal = !day.boosters ? "Reviens chaque jour pour gagner des pièces."
    : toGo ? `Booster offert dans ${plural(toGo, "jour")}` : "Booster de série gagné aujourd'hui !";
  box.innerHTML = `<div class="streak-head"><span class="streak-flame" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c1 3.5 5 5.8 5 11a5 5 0 0 1-10 0c0-2.4 1.1-4 2.3-5.2.2 1.9 1 3 2.2 3.4C11 8.6 11.2 5 12 2z"/></svg></span>
      <div><strong>Série de ${plural(length, "jour")}</strong><small>${goal}</small></div></div>
    <ol class="streak-dots" aria-label="Jour ${step} sur ${STREAK_CYCLE}">${dots}</ol>`;
}

function mission({ done, title, detail, progress, action }) {
  return `<li class="mission${done ? " is-done" : ""}">
    <span class="mission-check">${done ? ICONS_DAY.check : ""}</span>
    <div class="mission-text"><strong>${title}</strong><small>${detail}</small>${progress !== undefined ? `<span class="mission-bar"><i style="width:${Math.round(progress * 100)}%"></i></span>` : ""}</div>
    ${done ? `<span class="mission-done">Fait</span>` : action || ""}
  </li>`;
}

function renderMissions() {
  const items = [];
  const bonus = day.streak?.today_bonus;
  if (day.streak) items.push(mission({ done: true, title: "Passer au garage", detail: bonus ? `+${bonus} pièces de série` : "Série prolongée" }));
  if (day.adds !== null) {
    const added = DAILY_CARS - day.adds;
    items.push(mission({ done: !day.adds, title: `Ajouter ${DAILY_CARS} voitures`, detail: `${added} sur ${DAILY_CARS} aujourd'hui`, progress: added / DAILY_CARS,
      action: `<button type="button" class="mission-go" data-day="add">Ajouter</button>` }));
  }
  if (day.boosters && day.earned !== null) {
    const coins = day.today ?? 0;
    items.push(mission({ done: day.earned >= day.earnedLimit, title: `Gagner ${day.earnedLimit} boosters aux jeux`,
      detail: `${day.earned} sur ${day.earnedLimit} · ${Math.min(coins, day.limit)} / ${day.limit} pièces du jour`, progress: Math.min(1, coins / day.limit),
      action: `<a class="mission-go" href="jeux/">Jouer</a>` }));
  } else {
    items.push(mission({ done: false, title: "Jouer aux jeux", detail: "Gagne des pièces pour tes boosters", action: `<a class="mission-go" href="jeux/">Jouer</a>` }));
  }
  el("missions").innerHTML = items.join("");
}

function renderDay() {
  if (!canEdit() || isAdmin()) return;
  renderDayReset();
  renderStreak();
  renderMissions();
}

async function refreshBuildQuota() {
  if (!canEdit() || isAdmin()) return;
  const left = await addsLeft();
  if (left !== null) day.adds = left;
  renderDay();
}

/** Revenir chaque jour : le serveur note la série, verse son bonus et, tous les 7 jours, un booster. */
async function claimStreak() {
  if (!canEdit() || isAdmin()) return;
  try { day.streak = await server("streak"); } catch { day.streak = null; }
  try {
    const wallet = await server("wallet");
    setCoins(wallet.coins);
    day.today = wallet.today;
    if (wallet.daily_limit) day.limit = wallet.daily_limit;
  } catch { /* sans réponse, la mission affiche ce qu'elle sait */ }
  renderDay();
  const streak = day.streak;
  if (!streak?.length) return;
  if (streak.referral) {
    showToast("Parrainage : 3 jours de série ! Un booster offert t'attend, et ton parrain reçoit le sien.", { duration: 9000 });
    window.CarPocketBooster?.reload();
  } else if (streak.booster) {
    showToast(`Série de <strong>${plural(streak.length, "jour")}</strong> : un booster offert t'attend !`, { duration: 8000 });
    window.CarPocketBooster?.reload();
  } else if (streak.bonus > 0) {
    showToast(`Série de <strong>${plural(streak.length, "jour")}</strong> : +${streak.bonus} pièces pour les jeux.`, { duration: 6000 });
  }
}

document.addEventListener("carpocket:booster", (event) => {
  day.boosters = Boolean(event.detail.enabled);
  day.earned = event.detail.earnedToday ?? null;
  if (event.detail.earnedLimit) day.earnedLimit = event.detail.earnedLimit;
  renderDay();
});
el("missions").addEventListener("click", (event) => {
  if (event.target.closest('[data-day="add"]')) openAdd();
});

/* Les pièces : le solde dans le menu du haut, et la boutique qui les échange contre des boosters. */
const COIN_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#f5b83d"/><circle cx="12" cy="12" r="7" fill="none" stroke="#b97a12" stroke-width="1.6"/><path d="M12 8.2v7.6M9.8 10.2c0-1 1-1.6 2.2-1.6s2.2.6 2.2 1.5-.9 1.3-2.2 1.6-2.3.7-2.3 1.7 1 1.6 2.3 1.6 2.2-.6 2.2-1.6" fill="none" stroke="#7a4f06" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const fr = (n) => Number(n).toLocaleString("fr-FR");

function setCoins(coins) {
  if (typeof coins !== "number") return;
  state.coins = coins;
  el("coin-count").textContent = fr(coins);
  el("coin-pill").hidden = !canEdit() || isAdmin();
}

const shopState = { data: null, busy: "" };

async function renderShop() {
  const box = el("shop");
  const head = `<section class="compare-head"><div class="wrap"><a class="back" href="#">‹ Mon deck</a><h1 class="display-xl">Boutique</h1></div></section>`;
  if (!shopState.data) box.innerHTML = `${head}<section class="section"><div class="wrap"><p>Chargement…</p></div></section>`;
  try {
    shopState.data = await server("shop");
  } catch {
    box.innerHTML = `${head}<section class="section"><div class="wrap"><p class="notice failed">La boutique ne répond pas. Réessaie dans un instant.</p></div></section>`;
    return;
  }
  setCoins(shopState.data.coins);
  drawShop();
}

function drawShop() {
  const { coins, classic, rare, enabled } = shopState.data;
  const today = day.today ?? 0;
  const classicLeft = Math.max(0, classic.limit - classic.today);
  const nextMonday = new Date(`${rare.next_week}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const button = (kind, price, ok, label) => {
    const busy = shopState.busy === kind;
    const disabled = !enabled || !ok || busy;
    const text = !enabled ? "Bientôt ouvert sur ton compte" : busy ? "Tirage en cours…" : !ok ? label : coins < price ? `Encore ${fr(price - coins)} pièces` : `Acheter · ${fr(price)}`;
    return `<button type="button" class="shop-buy" data-buy="${kind}" ${disabled || coins < price ? "disabled" : ""}>${coins >= price && ok && enabled && !busy ? COIN_ICON : ""}${text}</button>`;
  };
  el("shop").innerHTML = `<section class="compare-head"><div class="wrap"><a class="back" href="#">‹ Mon deck</a><h1 class="display-xl">Boutique</h1></div></section>
    <section class="section"><div class="wrap shop">
      <div class="shop-wallet">
        <span class="shop-coin">${COIN_ICON}</span>
        <div><span class="dstat-label">Mon solde</span><strong>${fr(coins)} pièces</strong><small>${fr(Math.min(today, day.limit))} / ${fr(day.limit)} gagnées aujourd'hui</small></div>
        <a class="mission-go" href="jeux/">Gagner des pièces</a>
      </div>
      <div class="shop-items">
        <article class="shop-item">
          <div class="shop-pack"><img src="booster-pack.webp" alt="" width="360" height="520"></div>
          <div class="shop-body">
            <h2>Booster classique</h2>
            <p>3 voitures à découvrir, dont une remarquable.</p>
            <p class="shop-meta">${classic.today} sur ${classic.limit} aujourd'hui</p>
            <p class="shop-price">${COIN_ICON}${fr(classic.price)}</p>
            ${button("classic", classic.price, classicLeft > 0, "Reviens demain")}
          </div>
        </article>
        <article class="shop-item is-rare">
          <div class="shop-pack"><img src="booster-pack.webp" alt="" width="360" height="520"><span class="shop-tag">Remarquable</span></div>
          <div class="shop-body">
            <h2>Booster remarquable</h2>
            <p>3 voitures inédites, dont au moins 2 remarquables.</p>
            <p class="shop-meta">${rare.bought ? `Pris cette semaine · revient ${nextMonday}` : "1 par semaine"}</p>
            <p class="shop-price">${COIN_ICON}${fr(rare.price)}</p>
            ${button("rare", rare.price, !rare.bought, "Revient lundi")}
          </div>
        </article>
      </div>
      <div class="shop-earn">
        <h2 class="section-kicker">Gagner des pièces</h2>
        <ul>
          <li><strong>Jeux</strong><span>jusqu'à ${fr(day.limit)} pièces par jour</span></li>
          <li><strong>Série de jours</strong><span>10 à 50 pièces à chaque visite quotidienne, compris dans les ${fr(day.limit)}</span></li>
          <li><strong>7 jours de suite</strong><span>un booster offert</span></li>
        </ul>
      </div>
      <p class="notice failed" id="shop-error" role="status" hidden></p>
    </div></section>`;
}

el("shop").addEventListener("click", async (event) => {
  const buy = event.target.closest("[data-buy]");
  if (!buy || shopState.busy) return;
  const kind = buy.dataset.buy;
  shopState.busy = kind;
  drawShop();
  try {
    const answer = await server(kind === "rare" ? "booster-buy" : "booster-earn");
    setCoins(answer.coins);
    shopState.busy = "";
    await renderShop();
    window.CarPocketBooster?.openNow(answer.booster?.id);
  } catch (error) {
    shopState.busy = "";
    drawShop();
    const box = el("shop-error");
    box.textContent = error.message;
    box.hidden = false;
  }
});

async function showAddQuota() {
  const box = el("add-quota");
  const left = await addsLeft();
  if (left === null) { box.hidden = true; return; }
  box.innerHTML = left
    ? `Encore <strong>${left} ajout${left > 1 ? "s" : ""}</strong> possible${left > 1 ? "s" : ""} aujourd'hui. Les voitures des boosters ne comptent pas.`
    : DAILY_LIMIT_TEXT;
  box.classList.toggle("is-empty", !left);
  box.hidden = false;
}

async function openAdd() {
  picker.replacing = null;
  el("add-title").textContent = "Ajouter une voiture";
  el("add-name").value = "";
  picker.step = "make";
  renderPicker();
  el("add-dialog").showModal();
  el("add-name").focus();
  showAddQuota();
  try {
    await loadMakes();
    if (el("add-dialog").open && picker.step === "make") renderPicker();
  } catch {
    setSuggestStatus("La liste des marques n'a pas pu être chargée. Tape un nom pour chercher sur Wikipédia.");
  }
}

/** Part du modèle de la fiche : il ne reste qu'à choisir sa version. */
async function openVersionPicker(car) {
  picker.replacing = car;
  el("add-title").textContent = `Version de ${car.name}`;
  el("add-name").value = "";
  picker.step = "make";
  el("add-dialog").showModal();
  try {
    await loadMakes();
    const make = picker.makes.find((entry) => compactName(entry.n) === compactName(car.brand));
    if (!make) {
      renderPicker();
      return;
    }
    await chooseMake(make);
    const wanted = compactName(titleOf(car).split("#")[0].replace(/\s*\(.*?\)/g, ""));
    const model = picker.models.find((entry) => entry.w && compactName(entry.w) === compactName(titleOf(car).split("#")[0]))
      || picker.models
        .filter((entry) => wanted.startsWith(compactName(withMake(make.n, entry.n))))
        .sort((a, b) => b.n.length - a.n.length)[0];
    if (model) chooseModel(model);
  } catch {
    setSuggestStatus("La liste des versions n'a pas pu être chargée. Réessaie.");
  }
}

/** Change de fiche sans rien perdre : photos, notes, présentation et valeurs suivent. */
async function replaceCar(car, name, thumb) {
  const old = itemOf(car);
  if (!old || name === old.title) return;
  // Une photo du catalogue reste à l'ancienne fiche ; les siennes suivent.
  const isCustom = old.main_photo && !old.main_photo.startsWith("photos/");
  const row = {
    user_id: state.user.id,
    title: name,
    thumb: safeUrl(thumb) || null,
    added_at: old.added_at,
    main_photo: isCustom ? old.main_photo : null,
    custom_photos: old.custom_photos || [],
    notes: old.notes || "",
    custom_specs: old.custom_specs || {},
    custom_sources: old.custom_sources || {},
    custom_summary: old.custom_summary || "",
    status: old.status || null,
    free_photos: old.free_photos || [],
    folder_id: old.folder_id || null,
    custom_updated_at: old.custom_updated_at || null,
  };
  const { data, error } = await db.from("deck_items").insert(row).select(ITEM_FIELDS).single();
  if (error) {
    showToast(error.code === "23505" ? "Cette version est déjà dans ton deck." : isDailyLimit(error) ? `Changer de version compte comme un ajout. ${DAILY_LIMIT_TEXT}` : "La version n'a pas pu être changée. Réessaie.");
    return;
  }
  // Les commentaires et réactions suivent la voiture avant que l'ancienne fiche disparaisse.
  await Promise.all(["car_comments", "car_reactions"].map((table) =>
    db.from(table).update({ title: name }).eq("owner_id", state.user.id).eq("title", old.title)));
  const removed = await db.from("deck_items").delete().eq("user_id", state.user.id).eq("title", old.title);
  if (removed.error) {
    // L'ancienne fiche reste : mieux vaut un doublon visible qu'une perte. Les photos ne sont pas effacées.
    state.items = [data, ...state.items];
    renderAll();
    showToast("La nouvelle version est ajoutée, mais l'ancienne n'a pas pu être retirée. Retire-la à la main.");
    return;
  }
  state.items = [data, ...state.items.filter((item) => item.title !== old.title)];
  releaseSheet(old.title);
  setCompare(state.compare.filter((slug) => slug !== car.slug));
  const known = state.catalog.find((entry) => titleOf(entry) === name);
  location.hash = known ? known.slug : "";
  renderAll();
  showToast(`Tes photos, tes notes et tes valeurs sont passées sur <strong>${esc(known?.name || displayTitle(name))}</strong>.`);
  if (!known) startRobot(name);
}
el("open-add").addEventListener("click", openAdd);

/* Thème clair ou sombre : suit l'appareil tant qu'aucun choix n'a été fait. */
const themeQuery = window.matchMedia("(prefers-color-scheme: dark)");

function savedTheme() {
  try {
    return localStorage.getItem("carpocket.theme");
  } catch {
    return null;
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const label = theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre";
  // Le réglage vit dans le menu du profil : le libellé dit ce que fait le bouton.
  el("theme-toggle").textContent = label;
}

el("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem("carpocket.theme", next);
  } catch { /* le choix vaut alors pour cette visite */ }
});
// Le thème sombre, celui des jeux, est le thème par défaut : le réglage du système ne le remplace pas.
void themeQuery;
applyTheme(document.documentElement.dataset.theme || "dark");

/* Connexion */
// « Noémie », « noemie » et « NOEMIE » désignent le même compte.
const toLogin = (username) => username.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const toEmail = (username) => `${toLogin(username)}@${LOGIN_DOMAIN}`;

/** Hors connexion, on retrouve la dernière collection enregistrée sur cet appareil. */
function saveOfflineCopy() {
  if (state.user && !state.viewing) save(`offline.${state.user.id}`, { user: state.user, items: state.items, folders: state.folders });
}

async function enterOffline(session) {
  const copy = load(`offline.${session.user.id}`, null);
  if (!copy) return false;
  state.catalog = await fetchCatalog();
  state.user = copy.user;
  state.items = copy.items;
  state.folders = copy.folders || [];
  state.viewing = null;
  el("offline-note").hidden = false;
  rebuildDeck();
  state.compareInfo = load(`compareInfo.${state.user.id}`, {});
  state.compare = load(`compare.${state.user.id}`, []).filter((slug) => catalogCar(slug)).slice(0, MAX_COMPARE);
  showroom.key = "";
  profileRendered = false;
  renderAll();
  return true;
}

async function enterApp(session) {
  const { data: profile, error } = await db.from("profiles")
    .select("id, username, avatar, shared, referred_by, needs_username").eq("id", session.user.id).single();
  if (error) throw error;
  const { data: admin } = await db.rpc("is_admin");
  state.user = { ...profile, role: admin ? "admin" : "member" };
  state.viewing = null;
  state.catalog = await fetchCatalog();
  await loadItems();
  el("offline-note").hidden = true;
  saveOfflineCopy();
  state.compareInfo = load(`compareInfo.${profile.id}`, {});
  state.compare = load(`compare.${profile.id}`, []).filter((slug) => catalogCar(slug)).slice(0, MAX_COMPARE);
  showroom.key = "";
  profileRendered = false;
  renderAll();
  refreshCommentBadge();
  if (pendingItems().length) poll();
  window.CarPocketBooster?.afterEnter();
  refreshBuildQuota();
  claimStreak();
  afterSignIn();
  // Le bouton + du menu des jeux ouvre l'ajout d'une voiture ici.
  if (location.hash === "#ajouter") {
    history.replaceState(null, "", location.pathname + location.search);
    if (canEdit() && !isAdmin()) openAdd();
    else renderRoute();
  }
}

/* Connexion, inscription et parrainage.
   Un lien d'invitation (…/?parrain=juan) est gardé sur l'appareil jusqu'à la première connexion du filleul. */
const GOOGLE_LOGIN = false; // passe à true une fois Google relié dans Supabase (voir CLAUDE.md)
const SPONSOR_KEY = "parrain";
let signingUp = false;

(() => {
  const params = new URLSearchParams(location.search);
  const sponsor = toLogin(params.get("parrain") || "");
  if (!sponsor) return;
  if (/^[a-z0-9_-]{2,30}$/.test(sponsor)) save(SPONSOR_KEY, sponsor);
  params.delete("parrain");
  const query = params.toString();
  history.replaceState(null, "", location.pathname + (query ? `?${query}` : "") + location.hash);
})();

function setLoginMode(signup) {
  signingUp = signup;
  const sponsor = load(SPONSOR_KEY, "");
  el("session-title").textContent = signup ? "Crée ton compte" : "Bienvenue sur CarPocket";
  el("login-invite").hidden = !sponsor;
  el("login-invite").textContent = sponsor ? `${displayName(sponsor)} t'invite : après 3 jours de série, vous recevez chacun un booster.` : "";
  el("username-hint").hidden = !signup;
  el("password-hint").hidden = !signup;
  el("confirm-field").hidden = !signup;
  el("session-confirm").required = signup;
  el("session-password").autocomplete = signup ? "new-password" : "current-password";
  el("session-submit").textContent = signup ? "Créer mon compte" : "Se connecter";
  el("login-switch-text").textContent = signup ? "Déjà un compte ?" : "Pas encore de compte ?";
  el("login-switch").textContent = signup ? "Se connecter" : "Créer un compte";
  el("google-or").hidden = !GOOGLE_LOGIN;
  el("google-button").hidden = !GOOGLE_LOGIN;
  el("session-error").hidden = true;
}
setLoginMode(Boolean(load(SPONSOR_KEY, "")));
el("login-switch").addEventListener("click", () => setLoginMode(!signingUp));
el("google-button").addEventListener("click", async () => {
  const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
  if (error) {
    el("session-error").textContent = "La connexion avec Google n'a pas abouti. Réessaie.";
    el("session-error").hidden = false;
  }
});

el("session-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorBox = el("session-error");
  const fail = (text) => { errorBox.textContent = text; errorBox.hidden = false; };
  errorBox.hidden = true;
  const username = toLogin(el("session-username").value);
  const password = el("session-password").value;
  if (signingUp) {
    if (!/^[a-z0-9_-]{2,30}$/.test(username)) return fail("Identifiant : 2 à 30 lettres minuscules, chiffres, - ou _.");
    if (password.length < 10) return fail("Le mot de passe doit faire au moins 10 caractères.");
    if (password !== el("session-confirm").value) return fail("Les deux mots de passe ne sont pas identiques.");
  }
  el("session-submit").disabled = true;
  try {
    if (signingUp) await server("sign-up", { username, password, website: el("session-website").value });
    const { data, error } = await db.auth.signInWithPassword({ email: toEmail(username), password });
    if (error) throw error;
    el("session-password").value = "";
    el("session-confirm").value = "";
    await enterApp(data.session);
  } catch (error) {
    if (signingUp && !error.status) fail(error.message);
    else fail(error.status === 400
      ? "Identifiant ou mot de passe incorrect."
      : "La connexion n'a pas abouti. Si le problème continue, le projet est peut-être en pause.");
  } finally {
    el("session-submit").disabled = false;
  }
});

/** Après la connexion : identifiant à choisir (compte Google), puis parrain du lien d'invitation. */
async function afterSignIn() {
  if (isAdmin()) return;
  if (state.user.needs_username) {
    el("username-input").value = state.user.username;
    el("username-error").hidden = true;
    el("username-dialog").showModal();
    return;
  }
  const sponsor = load(SPONSOR_KEY, "");
  if (!sponsor) return;
  save(SPONSOR_KEY, null);
  if (state.user.referred_by || sponsor === state.user.username) return;
  const { data } = await db.rpc("set_referrer", { p_username: sponsor });
  if (data === "ok") {
    state.user.referred_by = true;
    showToast(`Tu es maintenant ami avec <strong>${esc(displayName(sponsor))}</strong>. Après 3 jours de série, vous recevez chacun un booster.`, { duration: 9000 });
  }
}

el("username-dialog").addEventListener("cancel", (event) => event.preventDefault());
el("username-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const wanted = toLogin(el("username-input").value);
  const box = el("username-error");
  if (!/^[a-z0-9_-]{2,30}$/.test(wanted)) {
    box.textContent = "2 à 30 lettres minuscules, chiffres, - ou _.";
    box.hidden = false;
    return;
  }
  el("username-submit").disabled = true;
  const { data, error } = await db.rpc("set_username", { p_username: wanted });
  el("username-submit").disabled = false;
  if (error) {
    box.textContent = error.hint === "username-taken" ? "Cet identifiant est déjà pris." : error.message;
    box.hidden = false;
    return;
  }
  state.user.username = data;
  state.user.needs_username = false;
  el("username-dialog").close();
  renderSession();
  afterSignIn();
});

el("session-button").addEventListener("click", async () => {
  await commitRemoval();
  clearTimeout(pollTimer);
  if (state.user) save(`offline.${state.user.id}`, null);
  await db.auth.signOut();
  Object.assign(state, { user: null, viewing: null, items: [], cars: [], compare: [], accounts: [], people: [], ownTitles: new Set() });
  profileRendered = false;
  state.failed.clear();
  showroom.key = "";
  if (location.hash) location.hash = "";
  renderSession();
  renderCompareBar();
});

/* Avatars : logos Simple Icons (CC0), personnages et objets Fluent Emoji (MIT). */
const AVATAR_CHARACTERS = {
  superheros: "Super-héros", superheroine: "Super-héroïne", supervilain: "Super-vilain", supervilaine: "Super-vilaine",
  ninja: "Ninja", magicien: "Magicien", magicienne: "Magicienne", vampire: "Vampire", vampirefemme: "Vampire (femme)",
  zombie: "Zombie", genie: "Génie", elfe: "Elfe", fee: "Fée", astronaute: "Astronaute",
  detective: "Détective", pilote: "Pilote", mecano: "Mécano", pompier: "Pompier", policier: "Policier", chef: "Chef",
  prince: "Prince", princesse: "Princesse", robot: "Robot", alien: "Extraterrestre", monstre: "Petit monstre",
  fantome: "Fantôme", ogre: "Ogre", lutin: "Lutin", clown: "Clown", renard: "Renard", ours: "Ours", lion: "Lion",
  tigre: "Tigre", loup: "Loup", panda: "Panda", dragon: "Dragon", licorne: "Licorne", aigle: "Aigle",
};
const AVATAR_BRANDS = {
  alpine: "Alpine", mercedes: "Mercedes-Benz", ferrari: "Ferrari", porsche: "Porsche", lamborghini: "Lamborghini", bugatti: "Bugatti", koenigsegg: "Koenigsegg",
  mclaren: "McLaren", astonmartin: "Aston Martin", maserati: "Maserati", bmw: "BMW", audi: "Audi", tesla: "Tesla",
  volkswagen: "Volkswagen", peugeot: "Peugeot", renault: "Renault", dacia: "Dacia", citroen: "Citroën", toyota: "Toyota",
  honda: "Honda", nissan: "Nissan", mazda: "Mazda", subaru: "Subaru", suzuki: "Suzuki", hyundai: "Hyundai", kia: "Kia",
  ford: "Ford", chevrolet: "Chevrolet", cadillac: "Cadillac", jeep: "Jeep", fiat: "Fiat", mini: "Mini", volvo: "Volvo",
  seat: "SEAT", opel: "Opel",
};
const AVATAR_EMOJIS = {
  bolide: "Bolide", voiture: "Voiture", suv: "SUV", drapeau: "Drapeau à damier", roue: "Roue", cle: "Clé",
  flamme: "Flamme", eclair: "Éclair", etoile: "Étoile", trophee: "Trophée", fusee: "Fusée", couronne: "Couronne",
};
const AVATAR_ALIASES = { "marque:aston": "marque:astonmartin" };

function avatarHtml(avatarValue, username = "") {
  const avatar = AVATAR_ALIASES[avatarValue] || avatarValue;
  const [kind, id] = String(avatar || "").split(":");
  const image = (folder, file) => `<img src="avatars/${folder}/${file}" alt="" loading="lazy">`;
  if (kind === "perso" && AVATAR_CHARACTERS[id]) {
    return `<span class="avatar avatar-picture" aria-hidden="true">${image("perso", `${id}.png`)}</span>`;
  }
  if (kind === "emoji" && AVATAR_EMOJIS[id]) {
    return `<span class="avatar avatar-picture" aria-hidden="true">${image("emoji", `${id}.png`)}</span>`;
  }
  if (kind === "marque" && AVATAR_BRANDS[id]) {
    return `<span class="avatar avatar-logo" aria-hidden="true">${image("marques", `${id}.svg`)}</span>`;
  }
  return `<span class="avatar avatar-initial" aria-hidden="true">${esc(username.charAt(0).toUpperCase())}</span>`;
}

function avatarChoices() {
  const current = AVATAR_ALIASES[state.user.avatar] || state.user.avatar || "";
  const button = (value, label) => `<button type="button" class="avatar-choice" data-avatar="${value}" aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${current === value}">${avatarHtml(value, state.user.username)}</button>`;
  const group = (title, items) => `<h3 class="avatar-group">${title}</h3><div class="avatar-grid">${items}</div>`;
  const list = (prefix, table) => Object.entries(table).map(([id, label]) => button(`${prefix}:${id}`, label)).join("");
  return group("Par défaut", button("", "Mon initiale"))
    + group("Personnages", list("perso", AVATAR_CHARACTERS))
    + group("Marques", list("marque", AVATAR_BRANDS))
    + group("Objets", list("emoji", AVATAR_EMOJIS));
}

/* Menu et page du profil */
function closeProfileMenu() {
  el("profile-dropdown").hidden = true;
  el("profile-button").setAttribute("aria-expanded", "false");
}

el("profile-button").addEventListener("click", (event) => {
  event.stopPropagation();
  const opening = el("profile-dropdown").hidden;
  el("profile-dropdown").hidden = !opening;
  el("profile-button").setAttribute("aria-expanded", String(opening));
  if (opening) el("profile-dropdown").querySelector("a").focus();
});
el("profile-dropdown").addEventListener("click", closeProfileMenu);
document.addEventListener("click", (event) => {
  if (!el("profile-menu").contains(event.target)) closeProfileMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !el("profile-dropdown").hidden) {
    closeProfileMenu();
    el("profile-button").focus();
  }
});

let profileRendered = false;
function renderProfile() {
  // Ne pas effacer une saisie en cours quand la page se rafraîchit.
  if (profileRendered && el("profile-form")) {
    el("profile-count").textContent = plural(state.ownTitles.size, "voiture");
    if (el("profile-badges")) el("profile-badges").innerHTML = badgesHtml();
    return;
  }
  profileRendered = true;
  el("profile").innerHTML = `<section class="compare-head"><div class="wrap">
      <a class="back" href="#">${homeLabel()}</a>
      <h1 class="display-xl">Mon profil</h1>
    </div></section>
    <section class="section"><div class="wrap profile-layout">
      <dl class="profile-facts">
        <div class="spec-row"><dt>Identifiant</dt><dd>${esc(displayName(state.user.username))}</dd></div>
        <div class="spec-row"><dt>Rôle</dt><dd>${isAdmin() ? "Administrateur" : "Membre"}</dd></div>
        <div class="spec-row"><dt>Collection</dt><dd id="profile-count">${plural(state.ownTitles.size, "voiture")}</dd></div>
      </dl>
      ${isAdmin() ? "" : `<section class="profile-badges" id="profile-badges">${badgesHtml()}</section>`}
      <section class="profile-sharing">
        <h2 class="display-sm">Partage</h2>
        <label class="sharing-toggle">
          <input type="checkbox" id="profile-shared" ${state.user.shared ? "checked" : ""}>
          <span>Rendre ma collection visible par les autres comptes connectés</span>
        </label>
        <p class="notice" id="shared-notice" role="status"></p>
      </section>
      <section class="profile-avatar">
        <h2 class="display-sm">Mon avatar</h2>
        <div id="avatar-picker">${avatarChoices()}</div>
        <p class="notice" id="avatar-notice" role="status"></p>
      </section>
      <form class="profile-form" id="profile-form" novalidate>
        <h2 class="display-sm">Changer mon mot de passe</h2>
        <label class="field"><span class="label">Mot de passe actuel</span><input id="profile-current" type="password" autocomplete="current-password"></label>
        <label class="field"><span class="label">Nouveau mot de passe (10 caractères minimum)</span><input id="profile-new" type="password" autocomplete="new-password"></label>
        <label class="field"><span class="label">Confirme le nouveau mot de passe</span><input id="profile-confirm" type="password" autocomplete="new-password"></label>
        <button type="submit" class="button button-primary" id="profile-submit">Changer le mot de passe</button>
        <p class="notice" id="profile-notice" role="status"></p>
      </form>
    </div></section>`;
}

el("profile").addEventListener("click", async (event) => {
  const choice = event.target.closest("[data-avatar]");
  if (!choice) return;
  const avatar = choice.dataset.avatar || null;
  const previous = state.user.avatar;
  state.user.avatar = avatar;
  el("avatar-picker").innerHTML = avatarChoices();
  renderSession();
  const { error } = await db.from("profiles").update({ avatar }).eq("id", state.user.id);
  const notice = el("avatar-notice");
  if (error) {
    state.user.avatar = previous;
    el("avatar-picker").innerHTML = avatarChoices();
    renderSession();
    notice.textContent = "L'avatar n'a pas pu être enregistré. Réessaie.";
    notice.classList.add("failed");
    return;
  }
  notice.textContent = "Avatar enregistré.";
  notice.classList.remove("failed");
});

el("profile").addEventListener("change", async (event) => {
  if (event.target.id !== "profile-shared") return;
  const shared = event.target.checked;
  const notice = el("shared-notice");
  const { error } = await db.from("profiles").update({ shared }).eq("id", state.user.id);
  if (error) {
    event.target.checked = !shared;
    notice.textContent = "Ce réglage n'a pas pu être enregistré. Réessaie.";
    notice.classList.add("failed");
    return;
  }
  state.user.shared = shared;
  notice.textContent = shared ? "Ta collection est visible par les autres comptes." : "Ta collection est masquée.";
  notice.classList.remove("failed");
});

function profileNotice(text, failed = false) {
  el("profile-notice").textContent = text;
  el("profile-notice").classList.toggle("failed", failed);
}

el("profile").addEventListener("submit", async (event) => {
  event.preventDefault();
  const current = el("profile-current").value;
  const next = el("profile-new").value;
  if (!current) return profileNotice("Saisis ton mot de passe actuel.", true);
  if (next.length < 10) return profileNotice("Le nouveau mot de passe doit faire au moins 10 caractères.", true);
  if (next !== el("profile-confirm").value) return profileNotice("Les deux nouveaux mots de passe ne sont pas identiques.", true);
  if (next === current) return profileNotice("Le nouveau mot de passe doit être différent de l'actuel.", true);
  el("profile-submit").disabled = true;
  profileNotice("Modification en cours…");
  try {
    // Vérifie le mot de passe actuel, pour protéger une session restée ouverte.
    const check = await db.auth.signInWithPassword({ email: toEmail(state.user.username), password: current });
    if (check.error) return profileNotice("Le mot de passe actuel est incorrect.", true);
    const { error } = await db.auth.updateUser({ password: next });
    if (error) {
      return profileNotice(error.code === "weak_password"
        ? "Ce mot de passe est trop faible. Choisis-en un plus long ou moins courant."
        : "Le mot de passe n'a pas pu être changé. Réessaie.", true);
    }
    ["profile-current", "profile-new", "profile-confirm"].forEach((id) => { el(id).value = ""; });
    profileNotice("Ton mot de passe a été changé.");
  } catch {
    profileNotice("Le serveur ne répond pas. Réessaie dans un instant.", true);
  } finally {
    el("profile-submit").disabled = false;
  }
});

/* Comptes (administrateur) */
async function renderAccounts() {
  const box = el("accounts");
  const [{ data: rows, error }, { data: roles }] = await Promise.all([
    db.from("profiles").select("id, username, avatar, shared").order("username"),
    db.rpc("account_roles"),
  ]);
  const roleOf = new Map((roles || []).map((entry) => [entry.id, entry.role]));
  const profiles = (rows || []).map((p) => ({ ...p, role: roleOf.get(p.id) || "member" }));
  if (error) {
    box.innerHTML = `<section class="section"><div class="wrap"><p class="notice failed">Les comptes n'ont pas pu être chargés.</p></div></section>`;
    return;
  }
  state.accounts = profiles;
  box.innerHTML = `${window.CarPocketAdmin?.tabsHtml("comptes") || ""}
    <section class="section"><div class="wrap">
      <div class="compare-scroll"><table class="accounts-table">
        <thead><tr><th>Identifiant</th><th>Rôle</th><th>Actions</th></tr></thead>
        <tbody>${profiles.map((p) => `<tr>
          <td><span class="account-name"><span class="account-avatar">${avatarHtml(p.avatar, p.username)}</span>${esc(displayName(p.username))}</span></td>
          <td>${p.role === "admin" ? "Administrateur" : "Membre"}${p.shared ? "" : " · collection masquée"}</td>
          <td><div class="account-actions">
            <button type="button" class="text-link" data-view-user="${esc(p.id)}">Voir la collection</button>
            <button type="button" class="text-link quiet" data-password-user="${esc(p.id)}">Changer le mot de passe</button>
            ${p.id === state.user.id ? "" : `<button type="button" class="text-link quiet" data-delete-user="${esc(p.id)}">Supprimer</button>`}
          </div></td>
        </tr>`).join("")}</tbody>
      </table></div>
      <h2 class="display-sm" style="margin-top:48px">Créer un compte</h2>
      <form class="account-form" id="account-form" novalidate>
        <label class="field"><span class="label">Identifiant</span><input id="account-username" required autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <label class="field"><span class="label">Mot de passe (10 caractères minimum)</span><input id="account-password" type="password" required minlength="10" autocomplete="new-password"></label>
        <button type="submit" class="button button-primary">Créer</button>
      </form>
      <p class="notice" id="account-notice" role="status"></p>
    </div></section>`;
}

function accountNotice(text, failed = false) {
  const notice = el("account-notice");
  if (!notice) return;
  notice.textContent = text;
  notice.classList.toggle("failed", failed);
}

el("accounts").addEventListener("submit", async (event) => {
  if (event.target.id !== "account-form") return;
  event.preventDefault();
  // Accepte « Thibault » ou « Noémie » : l'identifiant s'écrit sans majuscule ni accent.
  const username = toLogin(el("account-username").value);
  const password = el("account-password").value;
  if (!/^[a-z0-9_-]{2,30}$/.test(username)) {
    accountNotice("L'identifiant doit faire 2 à 30 caractères : lettres, chiffres, - ou _, sans espace.", true);
    return;
  }
  if (password.length < 10) {
    accountNotice("Le mot de passe doit faire au moins 10 caractères.", true);
    return;
  }
  accountNotice("Création du compte…");
  try {
    await server("create-user", { username, password });
    await renderAccounts();
    accountNotice(`Compte créé. Identifiant de connexion : ${displayName(username)}`);
  } catch (error) {
    accountNotice(error.message, true);
  }
});

/* Fenêtre de confirmation commune */
let confirmAction = null;
function askConfirm({ title, text, label, action, password = false }) {
  confirmAction = action;
  el("delete-title").textContent = title;
  el("delete-text").textContent = text;
  el("delete-submit").textContent = label;
  el("delete-submit").disabled = false;
  el("delete-error").hidden = true;
  el("delete-password-field").hidden = !password;
  el("delete-password").required = password;
  el("delete-password").value = "";
  el("delete-dialog").showModal();
}

el("delete-cancel").addEventListener("click", () => el("delete-dialog").close());
el("delete-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!confirmAction) return;
  el("delete-submit").disabled = true;
  try {
    await confirmAction(el("delete-password").value);
    el("delete-dialog").close();
  } catch (error) {
    el("delete-error").textContent = error.message || "L'action n'a pas abouti. Réessaie.";
    el("delete-error").hidden = false;
  } finally {
    el("delete-submit").disabled = false;
  }
});

/* Retirer une voiture : effacé pour de bon seulement si la personne n'annule pas. */
const UNDO_MS = 8000;
let pendingRemoval = null;

async function commitRemoval() {
  const removal = pendingRemoval;
  if (!removal) return;
  pendingRemoval = null;
  clearTimeout(removal.timer);
  el("toast").hidden = true;
  const { error } = await db.from("deck_items").delete().eq("user_id", state.user.id).eq("title", removal.item.title);
  if (error) {
    state.items = [removal.item, ...state.items];
    renderAll();
    showToast(`<strong>${esc(removal.name)}</strong> n'a pas pu être retirée. Réessaie.`);
    return;
  }
  const ownPhotos = removal.item.custom_photos || [];
  if (ownPhotos.length) await db.storage.from(PHOTO_BUCKET).remove(ownPhotos);
  releaseSheet(removal.item.title);
}

/** Le serveur retire la fiche si plus personne ne l'a. Un échec n'empêche rien : l'admin la retrouvera dans sa liste. */
function releaseSheet(title) {
  server("release-sheet", { title }).catch(() => {});
}

function undoRemoval() {
  const removal = pendingRemoval;
  if (!removal) return;
  pendingRemoval = null;
  clearTimeout(removal.timer);
  el("toast").hidden = true;
  state.items = [removal.item, ...state.items];
  if (removal.compared) setCompare([...state.compare, removal.slug]);
  renderAll();
}

async function removeFromDeck(car) {
  await commitRemoval();
  const title = titleOf(car);
  const item = itemOf(car);
  if (!item) return;
  pendingRemoval = {
    item,
    name: car.name,
    slug: car.slug,
    compared: state.compare.includes(car.slug),
    timer: setTimeout(commitRemoval, UNDO_MS),
  };
  state.items = state.items.filter((entry) => entry.title !== title);
  setCompare(state.compare.filter((slug) => slug !== car.slug));
  if (decodeURIComponent(location.hash.slice(1)) === car.slug) location.hash = "";
  renderAll();
  showToast(`<strong>${esc(car.name)}</strong> est retirée.`, { undo: true, duration: UNDO_MS });
}

window.addEventListener("pagehide", () => {
  // La page se ferme avant la fin du délai : on tente d'aller au bout du retrait.
  if (pendingRemoval) commitRemoval();
});

/* Filtres repliés sous la recherche */
el("filters-toggle").addEventListener("click", () => {
  const open = el("filters-panel").hidden;
  el("filters-panel").hidden = !open;
  el("filters-toggle").setAttribute("aria-expanded", String(open));
});

/* Actions sur les cartes */
document.addEventListener("click", (event) => {
  const moreButton = event.target.closest("[data-more]");
  document.querySelectorAll(".card-more-menu:not([hidden])").forEach((menu) => {
    if (menu.previousElementSibling !== moreButton) {
      menu.hidden = true;
      menu.previousElementSibling.setAttribute("aria-expanded", "false");
    }
  });
  if (moreButton) {
    const menu = moreButton.nextElementSibling;
    menu.hidden = !menu.hidden;
    moreButton.setAttribute("aria-expanded", String(!menu.hidden));
    return;
  }
  const del = event.target.closest("[data-delete]");
  if (del) {
    const car = carBySlug(del.dataset.delete);
    if (!car) return;
    removeFromDeck(car);
    return;
  }
  const sheet = event.target.closest("[data-remove-sheet]");
  if (sheet) {
    const title = sheet.dataset.removeSheet;
    askConfirm({
      title: `Supprimer la fiche ${title} ?`,
      text: "Elle disparaît de toutes les collections, avec ses photos. C'est irréversible.",
      label: "Supprimer pour tout le monde",
      action: async () => {
        await server("remove-sheet", { title });
        state.catalog = state.catalog.filter((car) => titleOf(car) !== title);
        state.items = state.items.filter((item) => item.title !== title);
        location.hash = "";
        renderAll();
      },
    });
    return;
  }
  const view = event.target.closest("[data-view-user]");
  if (view) {
    viewCollection(view.dataset.viewUser);
    return;
  }
  const pass = event.target.closest("[data-password-user]");
  if (pass) {
    const account = state.accounts.find((p) => p.id === pass.dataset.passwordUser);
    askConfirm({
      title: `Nouveau mot de passe pour ${displayName(account.username)}`,
      text: "10 caractères minimum.",
      label: "Changer",
      password: true,
      action: async (password) => {
        await server("set-password", { user_id: account.id, password });
        accountNotice("Mot de passe changé.");
      },
    });
    return;
  }
  const removeUser = event.target.closest("[data-delete-user]");
  if (removeUser) {
    const account = state.accounts.find((p) => p.id === removeUser.dataset.deleteUser);
    askConfirm({
      title: `Supprimer le compte ${displayName(account.username)} ?`,
      text: "Le compte et sa collection seront effacés. C'est irréversible. Les fiches partagées restent.",
      label: "Supprimer",
      action: async () => {
        await server("delete-user", { user_id: account.id });
        await renderAccounts();
      },
    });
    return;
  }
  const leave = event.target.closest("#viewing-leave, .wordmark, [data-leave-viewing]");
  if (leave && state.viewing) {
    viewCollection(null);
    return;
  }
  const addTitle = event.target.closest("[data-add-title]");
  if (addTitle) {
    addFromCollection(addTitle.dataset.addTitle);
    return;
  }
  const toMissing = event.target.closest("[data-open-missing]");
  if (toMissing) {
    if (decodeURIComponent(location.hash.slice(1)) === toMissing.dataset.openMissing) revealMissing();
    else openMissingNext = toMissing.dataset.openMissing;
    return;
  }
  const toMove = event.target.closest("[data-move-car]");
  if (toMove) {
    const car = carBySlug(toMove.dataset.moveCar);
    if (car) openMoveDialog(car);
    return;
  }
  const share = event.target.closest("[data-share]");
  if (share) {
    const car = carBySlug(share.dataset.share) || catalogCar(share.dataset.share);
    if (car) shareCar(car, share);
    return;
  }
  const compare = event.target.closest("[data-compare]");
  if (compare) {
    const source = comparisonSource(compare);
    const from = source?.getBoundingClientRect();
    const added = toggleCompare(compare.dataset.compare);
    renderHero();
    renderLibrary();
    renderRoute();
    renderCompareBar();
    if (added) flyToCompareBar(source, from, compare.dataset.compare);
    return;
  }
  const unselect = event.target.closest("[data-unselect]");
  if (unselect) {
    setCompare(state.compare.filter((slug) => slug !== unselect.dataset.unselect));
    renderHero();
    renderLibrary();
    renderRoute();
    renderCompareBar();
    return;
  }
  const uncompare = event.target.closest("[data-uncompare]");
  if (uncompare) {
    const list = state.compare.filter((s) => s !== uncompare.dataset.uncompare);
    setCompare(list);
    const shown = decodeURIComponent(location.hash.slice(10)).split(",").filter((s) => s !== uncompare.dataset.uncompare);
    location.hash = shown.length >= 2 ? `comparer:${shown.join(",")}` : "";
    return;
  }
  const retry = event.target.closest("[data-retry]");
  if (retry) {
    startRobot(retry.dataset.retry);
    return;
  }
  const dismiss = event.target.closest("[data-dismiss]");
  if (dismiss) {
    const title = dismiss.dataset.dismiss;
    db.from("deck_items").delete().eq("user_id", state.user.id).eq("title", title).then(({ error }) => {
      if (error) return;
      state.items = state.items.filter((item) => item.title !== title);
      state.failed.delete(title);
      renderLibrary();
    });
  }
});

async function addFromCollection(title) {
  const { error } = await db.from("deck_items").insert({ user_id: state.user.id, title });
  // Déjà présente (ajout depuis un autre appareil) : le résultat voulu est atteint.
  if (error && isDailyLimit(error)) { showToast(DAILY_LIMIT_TEXT); return; }
  if (error && error.code !== "23505") return;
  state.ownTitles.add(title);
  if (!state.viewing) await loadItems().catch(() => {});
  renderLibrary();
  renderRoute();
}

async function viewCollection(userId) {
  const account = state.people.find((p) => p.id === userId) || state.accounts.find((p) => p.id === userId);
  const leaving = !account || account.id === state.user.id;
  state.viewing = leaving ? null : account;
  state.folder = "";
  el("viewing-name").textContent = state.viewing ? `Tu regardes la collection de ${displayName(state.viewing.username)}.` : "";
  try {
    await loadItems();
  } catch { /* la liste reste vide : le message de collection vide s'affiche */ }
  showroom.key = "";
  state.compareFull = false;
  if (location.hash) location.hash = "";
  renderAll();
  window.scrollTo(0, 0);
}

/* Découvrir les collections des autres */
/* Nouveaux commentaires reçus : ce qui est vu est commun à tous les appareils du compte. */
async function commentsSeenAt() {
  const { data } = await db.from("user_state").select("comments_seen_at").eq("user_id", state.user.id).maybeSingle();
  return data?.comments_seen_at || "1970-01-01T00:00:00Z";
}

async function markCommentsSeen() {
  await db.from("user_state").upsert({ user_id: state.user.id, comments_seen_at: new Date().toISOString() });
}

async function loadNewComments() {
  if (!state.user) return [];
  const seen = await commentsSeenAt();
  const { data, error } = await db.from("car_comments")
    .select("id, title, author_name, body, created_at")
    .eq("owner_id", state.user.id)
    .neq("author_id", state.user.id)
    .gt("created_at", seen)
    .order("created_at", { ascending: false })
    .limit(20);
  return error ? [] : data;
}

async function refreshCommentBadge() {
  // La pastille compte les nouveaux commentaires et les demandes d'amis reçues.
  const [comments, requests] = await Promise.all([
    loadNewComments(),
    state.user && !isAdmin()
      ? db.from("friendships").select("requester").eq("addressee", state.user.id).eq("status", "pending").then(({ data }) => data || [])
      : [],
  ]);
  const count = comments.length + requests.length;
  const badge = el("friends-badge");
  badge.textContent = count > 19 ? "20+" : String(count);
  badge.hidden = !count;
  el("friends-link").setAttribute("aria-label", count ? `Mes amis : ${count} nouveauté${count > 1 ? "s" : ""}` : "Mes amis");
}

function newCommentsHtml(comments) {
  if (!comments.length) return "";
  const catalog = new Map(state.catalog.map((car) => [titleOf(car), car]));
  return `<section class="new-comments">
    <h2 class="display-sm">Nouveaux commentaires sur tes voitures</h2>
    <ul>${comments.map((comment) => {
      const car = catalog.get(comment.title);
      return `<li><a href="#${esc(car?.slug || "")}"><strong>${esc(displayName(comment.author_name))}</strong> sur ${esc(car?.name || displayTitle(comment.title))}</a><p>${esc(comment.body.slice(0, 140))}</p></li>`;
    }).join("")}</ul>
  </section>`;
}

async function renderDiscover() {
  const box = el("discover");
  box.innerHTML = `<section class="compare-head"><div class="wrap">
      <a class="back" href="#" data-leave-viewing>${homeLabel()}</a>
      <h1 class="display-xl">Mes amis</h1>
    </div></section>
    <section class="section"><div class="wrap"><div class="friends-panel" id="friends-panel"></div><div id="new-comments"></div><p class="count" id="discover-status">Chargement des collections…</p><div class="people-grid" id="people-grid"></div></div></section>`;
  renderFriendsPanel();
  loadNewComments().then(async (comments) => {
    const slot = el("new-comments");
    if (slot) slot.innerHTML = newCommentsHtml(comments);
    // Vus : la pastille disparaît partout, et ils restent listés jusqu'au prochain passage ici.
    await markCommentsSeen();
    refreshCommentBadge();
  });
  const [{ data: people, error }, { data: items, error: itemsError }] = await Promise.all([
    db.from("profiles").select("id, username, avatar, shared").eq("shared", true).neq("id", state.user.id).order("username"),
    db.from("deck_items").select("user_id, title, main_photo, added_at, hidden_photos, free_photos").order("added_at", { ascending: false }),
  ]);
  if (el("discover").hidden) return;
  if (error || itemsError) {
    el("discover-status").textContent = "Les collections n'ont pas pu être chargées. Réessaie dans un instant.";
    return;
  }
  state.people = people;
  const catalog = new Map(state.catalog.map((car) => [titleOf(car), car]));
  // Une collection vide n'a rien à montrer, comme celle du compte administrateur.
  const visible = people.filter((person) => items.some((item) => item.user_id === person.id && catalog.has(item.title)));
  el("discover-status").textContent = visible.length
    ? `${plural(visible.length, "collection")} à découvrir`
    : "Aucun ami n'a encore de collection visible. Invite-les avec ton lien !";
  await signPhotos(items.map((item) => item.main_photo).filter((path) => path && !path.startsWith("photos/")));
  if (el("discover").hidden) return;
  el("people-grid").innerHTML = visible.map((person) => {
    const cars = items.filter((item) => item.user_id === person.id && catalog.has(item.title));
    const photos = cars.slice(0, 3).map((item) => {
      const car = catalog.get(item.title);
      const hidden = new Set(item.hidden_photos || []);
      const free = item.free_photos || [];
      const file = state.signed[item.main_photo]
        || free.find((p) => p.file === item.main_photo)?.thumb
        || car.photos.find((p) => p.file === item.main_photo)?.file
        || free[0]?.thumb
        || car.photos.find((p) => !hidden.has(p.file))?.file;
      return file ? `<img src="${esc(file)}" alt="" loading="lazy">` : "";
    }).join("");
    return `<button type="button" class="person-card" data-view-user="${esc(person.id)}">
      <span class="person-photos" data-count="${Math.min(cars.length, 3)}">${photos}</span>
      <span class="person-info">
        <span class="person-avatar">${avatarHtml(person.avatar, person.username)}</span>
        <span><strong>${esc(displayName(person.username))}</strong><small>${plural(cars.length, "voiture")}</small></span>
      </span>
    </button>`;
  }).join("");
}

/* Amis : le lien d'invitation, l'ajout par identifiant et les demandes en attente. */
const inviteLink = () => `${location.origin}${location.pathname}?parrain=${encodeURIComponent(state.user.username)}`;

async function renderFriendsPanel() {
  const box = el("friends-panel");
  if (!box || isAdmin()) return;
  const { data: links } = await db.from("friendships").select("requester, addressee, status").eq("status", "pending");
  const others = [...new Set((links || []).map((row) => (row.requester === state.user.id ? row.addressee : row.requester)))];
  const { data: people } = others.length
    ? await db.from("profiles").select("id, username, avatar").in("id", others)
    : { data: [] };
  const byId = new Map((people || []).map((person) => [person.id, person]));
  const received = (links || []).filter((row) => row.addressee === state.user.id && byId.has(row.requester));
  const sent = (links || []).filter((row) => row.requester === state.user.id && byId.has(row.addressee));
  const row = (person, actions) => `<li class="friend-row"><span class="person-avatar">${avatarHtml(person.avatar, person.username)}</span><strong>${esc(displayName(person.username))}</strong><span class="friend-actions">${actions}</span></li>`;
  if (!el("friends-panel")) return;
  box.innerHTML = `
    <div class="invite-card">
      <div><strong>Invite tes amis</strong><small>Quand ton filleul atteint 3 jours de série, vous recevez chacun un booster.</small></div>
      <button type="button" class="button button-primary" id="invite-share">Partager mon lien</button>
    </div>
    <form class="friend-add" id="friend-add" novalidate>
      <label class="field grow"><span class="visually-hidden">Identifiant de ton ami</span><input id="friend-name" type="text" placeholder="Identifiant de ton ami" autocapitalize="none" spellcheck="false" maxlength="30"></label>
      <button type="submit" class="button button-secondary">Ajouter</button>
    </form>
    <p class="notice" id="friend-notice" role="status" hidden></p>
    ${received.length ? `<h2 class="section-kicker">Demandes reçues</h2><ul class="friend-list">${received.map((link) => row(byId.get(link.requester), `<button type="button" class="mission-go" data-friend-accept="${esc(link.requester)}">Accepter</button><button type="button" class="text-link" data-friend-remove="${esc(link.requester)}">Refuser</button>`)).join("")}</ul>` : ""}
    ${sent.length ? `<h2 class="section-kicker">Demandes envoyées</h2><ul class="friend-list">${sent.map((link) => row(byId.get(link.addressee), `<span class="friend-wait">En attente</span><button type="button" class="text-link" data-friend-remove="${esc(link.addressee)}">Annuler</button>`)).join("")}</ul>` : ""}`;
}

function friendNotice(text) {
  const box = el("friend-notice");
  if (!box) return;
  box.textContent = text;
  box.hidden = false;
}

el("discover").addEventListener("submit", async (event) => {
  if (event.target.id !== "friend-add") return;
  event.preventDefault();
  const name = toLogin(el("friend-name").value);
  if (!name) return;
  const { data, error } = await db.rpc("friend_request", { p_username: name });
  if (error) return friendNotice(error.message);
  el("friend-name").value = "";
  const message = data === "accepted" ? `Vous êtes amis avec ${displayName(name)}.` : `Demande envoyée à ${displayName(name)} : elle apparaîtra chez lui.`;
  if (data === "accepted") renderDiscover();
  await renderFriendsPanel();
  friendNotice(message);
});

el("discover").addEventListener("click", async (event) => {
  const share = event.target.closest("#invite-share");
  if (share) {
    const link = inviteLink();
    const text = "Rejoins-moi sur CarPocket : on construit nos decks de voitures, et on gagne chacun un booster.";
    try {
      if (navigator.share) await navigator.share({ title: "CarPocket", text, url: link });
      else { await navigator.clipboard.writeText(link); friendNotice("Lien copié : colle-le dans un message à tes amis."); }
    } catch { /* partage annulé */ }
    return;
  }
  const accept = event.target.closest("[data-friend-accept]");
  if (accept) {
    await db.rpc("friend_accept", { p_requester: accept.dataset.friendAccept });
    renderDiscover();
    refreshCommentBadge();
    return;
  }
  const remove = event.target.closest("[data-friend-remove]");
  if (remove) {
    await db.rpc("friend_remove", { p_other: remove.dataset.friendRemove });
    renderFriendsPanel();
    refreshCommentBadge();
  }
});

el("compare-clear").addEventListener("click", () => {
  setCompare([]);
  renderHero();
  renderLibrary();
  renderRoute();
  renderCompareBar();
});

el("detail").addEventListener("change", (event) => {
  if (!event.target.matches("[data-add-photo]")) return;
  const slug = decodeURIComponent(location.hash.slice(1));
  const car = carBySlug(slug);
  if (car) addPhoto(car, event.target.files[0]);
  event.target.value = "";
});

el("detail").addEventListener("click", (event) => {
  const slug = decodeURIComponent(location.hash.slice(1));
  const car = carBySlug(slug) || catalogCar(slug);
  const main = event.target.closest("[data-main-photo]");
  if (main && car) {
    chooseMainPhoto(car, Number(main.dataset.mainPhoto));
    return;
  }
  const help = event.target.closest("[data-help]");
  if (help) {
    flashTip(help, help.dataset.help, 7000);
    return;
  }
  if (event.target.closest("[data-edit-specs]") && car) {
    openSpecsEditor(car);
    return;
  }
  const reaction = event.target.closest("[data-reaction]");
  if (reaction) {
    toggleReaction(reaction.dataset.reaction);
    return;
  }
  const removeComment = event.target.closest("[data-remove-comment]");
  if (removeComment) {
    const id = removeComment.dataset.removeComment;
    askConfirm({
      title: "Supprimer ce commentaire ?",
      text: "Il disparaîtra pour tout le monde.",
      label: "Supprimer",
      action: async () => {
        const { error } = await db.from("car_comments").delete().eq("id", id);
        if (error) throw new Error("Ce commentaire n'a pas pu être supprimé. Réessaie.");
        talk.comments = talk.comments.filter((comment) => comment.id !== id);
        const context = currentTalk();
        if (context) paintTalk(context);
      },
    });
    return;
  }
  const chosenStatus = event.target.closest("[data-status]");
  if (chosenStatus && car) {
    // Un second appui retire le statut.
    const next = chosenStatus.dataset.status === car.status ? null : chosenStatus.dataset.status;
    updateItem(car, { status: next }).then((saved) => {
      if (!saved) showToast("Le statut n'a pas pu être enregistré. Réessaie.");
    });
    return;
  }
  if (event.target.closest("[data-pick-version]") && car) {
    openVersionPicker(car);
    return;
  }
  if (event.target.closest("[data-edit-summary]") && car) {
    openSummaryEditor(car);
    return;
  }
  if (event.target.closest("[data-find-photo]") && car) {
    openFreePhotos(car);
    return;
  }
  if (event.target.closest("[data-enrich]") && car) {
    openEnrich(car);
    return;
  }
  if (event.target.closest("[data-reset-specs]") && car) {
    askConfirm({
      title: "Tout réinitialiser ?",
      text: "Toutes les valeurs que tu as modifiées sur cette fiche reprendront leur valeur d'origine.",
      label: "Réinitialiser",
      action: async () => {
        if (!(await saveSpecs(car, {}))) throw new Error("La fiche n'a pas pu être réinitialisée. Réessaie.");
      },
    });
    return;
  }
  const hide = event.target.closest("[data-hide-photo]");
  if (hide && car) {
    hidePhoto(car, Number(hide.dataset.hidePhoto));
    return;
  }
  const remove = event.target.closest("[data-delete-photo]");
  if (remove && car) {
    const index = Number(remove.dataset.deletePhoto);
    askConfirm({
      title: "Supprimer cette photo ?",
      text: "Elle sera effacée définitivement de ta collection.",
      label: "Supprimer",
      action: () => deletePhoto(car, index),
    });
    return;
  }
  if (event.target.closest("[data-restore-photos]") && car) {
    updateItem(car, { hidden_photos: [] }).then((saved) => {
      photoNotice(saved ? "Photos rétablies." : "Les photos n'ont pas pu être rétablies. Réessaie.");
    });
    return;
  }
  if (event.target.closest("[data-zoom]") && car) {
    openViewer(car, Number(el("hero-photo").dataset.index || 0));
    return;
  }
  const button = event.target.closest("[data-photo]");
  if (!button) return;
  const photo = car.photos[Number(button.dataset.photo)];
  el("hero-photo").src = photo.file;
  el("hero-photo").dataset.index = button.dataset.photo;
  setPhotoTag("hero-tag", photo);
  el("hero-credit").textContent = creditText(photo);
  const slot = el("main-photo-slot");
  if (slot) slot.innerHTML = mainPhotoControl(car, Number(button.dataset.photo));
  el("detail").querySelectorAll("[data-photo]").forEach((b) => b.setAttribute("aria-current", String(b === button)));
});

el("toast-close").addEventListener("click", () => { el("toast").hidden = true; });
el("toast-undo").addEventListener("click", undoRemoval);
el("empty").addEventListener("click", (event) => {
  if (event.target.closest("[data-empty-add]")) {
    openAdd();
    return;
  }
  if (event.target.closest("[data-clear-filters]")) {
    el("search").value = "";
    el("status-filter").value = "";
    state.brand = "";
    renderBrands();
    renderLibrary();
  }
});
el("view-toggle").addEventListener("click", () => {
  save("deckView", deckView() === "compact" ? "wide" : "compact");
  renderLibrary();
});
["search", "sort", "status-filter"].forEach((id) => el(id).addEventListener("input", renderLibrary));
el("brands").addEventListener("click", (event) => {
  if (event.target.closest("[data-brands-toggle]")) {
    brandsOpen = !brandsOpen;
    renderBrands();
    return;
  }
  const chip = event.target.closest("[data-brand]");
  if (!chip) return;
  state.brand = chip.dataset.brand;
  renderBrands();
  renderLibrary();
});
window.addEventListener("hashchange", () => { flushNotes(); route(); });

/* Notes d'une voiture */
const MAX_NOTES = 2000;
const notesDraft = { title: null, value: "", timer: null };

async function flushNotes() {
  clearTimeout(notesDraft.timer);
  const { title, value } = notesDraft;
  if (title === null) return;
  notesDraft.title = null;
  const { data, error } = await db.from("deck_items").update({ notes: value }).eq("user_id", state.user.id).eq("title", title)
    .select("custom_updated_at").maybeSingle();
  if (data) {
    // La date suit sans redessiner la fiche : la personne est peut-être encore en train d'écrire.
    state.items = state.items.map((item) => (item.title === title ? { ...item, ...data } : item));
    const car = state.cars.find((entry) => titleOf(entry) === title);
    if (car) car.customUpdated = data.custom_updated_at;
    const dates = el("sheet-dates");
    if (car && dates && location.hash.slice(1) === car.slug) dates.outerHTML = sheetDates(car);
  }
  const status = el("notes-status");
  if (status) status.textContent = error ? "Note non enregistrée : vérifie ta connexion et réessaie." : "Enregistré.";
}

el("detail").addEventListener("submit", (event) => {
  if (event.target.id === "comment-form") submitComment(event);
});
el("detail").addEventListener("input", (event) => {
  if (event.target.id === "comment-text") talk.draft = event.target.value;
  if (event.target.id !== "car-notes") return;
  const car = carBySlug(event.target.dataset.slug);
  if (!car) return;
  const title = titleOf(car);
  const value = event.target.value;
  state.items = state.items.map((item) => (item.title === title ? { ...item, notes: value } : item));
  car.notes = value;
  // Une note d'une autre voiture encore en attente part avant celle-ci.
  if (notesDraft.title !== null && notesDraft.title !== title) flushNotes();
  notesDraft.title = title;
  notesDraft.value = value;
  el("notes-status").textContent = "";
  clearTimeout(notesDraft.timer);
  notesDraft.timer = setTimeout(flushNotes, 800);
});
el("detail").addEventListener("focusout", (event) => {
  if (event.target.id === "car-notes") flushNotes();
});
window.addEventListener("pagehide", flushNotes);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.user) refreshCommentBadge();
});

/* Chercher une photo libre sur Wikimedia Commons : la personne choisit ce qui correspond. */
const FREE_LICENSE = /^(cc[ -]?by|cc0|cc-zero|public domain|pd\b|pdm|fal\b|attribution)/i;
const NOT_A_CAR_PHOTO = /logo|icon|badge|emblem|flag|diagram|schema|map\b|sketch|drawing|blueprint|\.svg|poster|stamp|replica|concept|tribute|homage|hommage|restomod|\btoy\b|lego|scale model|bburago|diecast|die-cast|maquette|miniature|\b1[ _:]18\b|\b1[ _:]43\b|wheel|\brim\b|instrument|interior|cockpit|dash|seat|steering|engine|motor|detail|tail ?light|headlight|exhaust|mirror|nameplate|trunk/i;
const plainText = (html) => new DOMParser().parseFromString(html || "", "text/html").body.textContent.replace(/\s+/g, " ").trim();

async function searchFreePhotos(car, query = "") {
  const name = query || titleOf(car).split("#")[0].replace(/\s*\(.*?\)/g, "");
  const params = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", origin: "*",
    generator: "search", gsrsearch: name, gsrnamespace: "6", gsrlimit: "40",
    prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "960",
    iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl|NonFree",
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
  if (!response.ok) throw new Error(String(response.status));
  const pages = ((await response.json()).query?.pages || []).sort((a, b) => a.index - b.index);
  const exact = compactName(name);
  const words = name.split(/\s+/).map(compactName).filter(Boolean);
  const results = [];
  pages.forEach((page) => {
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata || {};
    const license = (meta.LicenseShortName?.value || "").trim();
    const fileName = page.title.replace(/^File:/, "");
    const key = compactName(fileName);
    if (!info || meta.NonFree?.value || !FREE_LICENSE.test(license)) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime)) return;
    if (info.width < 800 || info.width < info.height || NOT_A_CAR_PHOTO.test(fileName)) return;
    // Le nom du fichier doit citer la voiture : sinon, elle n'est pas proposée.
    const closeness = key.includes(exact) ? 0 : words.every((word) => key.includes(word)) ? 1 : 2;
    const image = (info.thumburl || "").split("?")[0];
    if (closeness === 2 || !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(image)) return;
    results.push({
      closeness,
      fileName,
      photo: {
        file: image,
        thumb: image.replace(/\/\d+px-/, "/500px-"),
        author: (plainText(meta.Artist?.value) || "Auteur non indiqué").slice(0, 300),
        license: license.slice(0, 100),
        license_url: safeUrl(meta.LicenseUrl?.value) || "",
        source_url: info.descriptionurl,
      },
    });
  });
  return results.sort((a, b) => a.closeness - b.closeness).slice(0, 8);
}

const freePhotos = { car: null, results: [] };

async function openFreePhotos(car) {
  freePhotos.car = car;
  freePhotos.results = [];
  el("free-list").innerHTML = "";
  el("free-error").hidden = true;
  el("free-status").textContent = "Recherche sur Wikimedia Commons…";
  el("free-dialog").showModal();
  let results = [];
  try {
    results = await searchFreePhotos(car);
  } catch {
    el("free-status").textContent = "La recherche n'a pas abouti. Vérifie ta connexion et réessaie.";
    return;
  }
  if (freePhotos.car !== car || !el("free-dialog").open) return;
  // Une photo déjà sur la fiche n'est pas proposée une seconde fois.
  const shown = new Set(car.photos.map((photo) => photo.source_url).filter(Boolean));
  results = results.filter(({ photo }) => !shown.has(photo.source_url));
  freePhotos.results = results;
  if (!results.length) {
    el("free-status").textContent = "Aucune nouvelle photo libre dont le nom cite cette voiture. Tu peux ajouter la tienne.";
    return;
  }
  el("free-status").textContent = `Vérifie que la photo montre bien ${car.name}, puis choisis-la. Le nom de fichier ne le garantit pas.`;
  el("free-list").innerHTML = results.map(({ photo, fileName, closeness }, index) => `<button type="button" class="free-choice" data-free-index="${index}">
    <img src="${esc(photo.thumb)}" alt="" loading="lazy">
    <span class="free-name">${esc(fileName)}</span>
    <small>${esc(photo.author.slice(0, 60))} · ${esc(photo.license)}${closeness ? " · nom approchant" : ""}</small>
  </button>`).join("");
}

el("free-cancel").addEventListener("click", () => el("free-dialog").close());
el("free-list").addEventListener("click", async (event) => {
  const choice = event.target.closest("[data-free-index]");
  if (!choice) return;
  const { photo } = freePhotos.results[Number(choice.dataset.freeIndex)];
  const item = itemOf(freePhotos.car);
  const current = (item?.free_photos || []).filter((entry) => entry.file !== photo.file);
  if (current.length >= 5) {
    el("free-error").textContent = "5 photos libres au maximum : supprimes-en une pour en choisir une autre.";
    el("free-error").hidden = false;
    return;
  }
  const list = [...current, photo];
  const saved = await updateItem(freePhotos.car, { free_photos: list });
  if (!saved) {
    el("free-error").textContent = "Cette photo n'a pas pu être enregistrée. Réessaie.";
    el("free-error").hidden = false;
    return;
  }
  el("free-dialog").close();
});

/* Chercher les infos manquantes : des propositions, que la personne valide une par une. */
const ENRICH_LABELS = [
  ["engine", /^(engine|moteur)/i],
  ["power", /(power|puissance)(?!.*fiscale)/i],
  ["torque", /(torque|couple)/i],
  ["transmission", /^(transmission|bo[iî]te)/i],
  ["layout", /^(layout|architecture)/i],
  ["top_speed", /(top speed|vitesse max)/i],
  ["zero_100", /(0\s*[-–à]\s*(100|60|62)|0\s*to\s*(100|60|62))/i],
  ["weight", /(weight|poids|masse)/i],
  ["length", /^(length|longueur)/i],
  ["width", /^(width|largeur)/i],
  ["height", /^(height|hauteur)/i],
  ["wheelbase", /^(wheelbase|empattement)/i],
  ["body", /^(body style|carrosserie)/i],
  ["production", /^(production|ann[ée]es? de production)/i],
  ["designer", /^(designer|design)/i],
  ["assembly", /^(assembly|assemblage|usine)/i],
];

function readNumber(text) {
  const raw = text.replace(/[\s\u00a0\u202f]/g, "");
  return Number(/^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, "") : raw.replace(",", "."));
}

function measure(text, pattern) {
  const number = "\\d[\\d\\s\\u00a0\\u202f.,]*?";
  const match = text.match(new RegExp(`(${number})(?:\\s*[-–—]\\s*(${number}))?\\s*(${pattern})(?![a-zé])`, "i"));
  if (!match) return null;
  return { value: readNumber(match[1]), high: match[2] ? readNumber(match[2]) : null, unit: match[3].toLowerCase() };
}

/** Ramène une valeur à l'unité du site : une conversion, jamais une estimation. */
function normalizeSpec(key, text, label = "") {
  const clean = text.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (key === "power") {
    const found = measure(clean, "ch|cv|ps|bhp|hp|kw");
    if (!found) return null;
    const factor = found.unit === "kw" ? 1.35962 : /hp/.test(found.unit) ? 1.01387 : 1;
    const low = Math.round(found.value * factor);
    // Une fourchette reste une fourchette : le premier nombre sert aux calculs, le second est affiché.
    return found.high ? `${low}–${Math.round(found.high * factor)} ch` : `${low} ch`;
  }
  if (key === "torque") {
    const found = measure(clean, "n[·.⋅ ]?m|lb[·.\\- ]?ft");
    return found ? `${Math.round(found.value * (found.unit.startsWith("lb") ? 1.35582 : 1))} N·m` : null;
  }
  if (key === "top_speed") {
    const found = measure(clean, "km/h|mph");
    return found ? `${Math.round(found.value * (found.unit === "mph" ? 1.60934 : 1))} km/h` : null;
  }
  if (key === "zero_100") {
    const found = measure(clean, "secondes|seconds|sec|s");
    if (!found) return null;
    const target = /60|62/.test(label) ? "0-60 mph" : "0-100 km/h";
    return `${target} : ${String(found.value).replace(".", ",")} s`;
  }
  if (key === "weight") {
    const found = measure(clean, "kg|lbs?|tonnes?|t");
    if (!found) return null;
    return `${Math.round(found.value * (found.unit.startsWith("lb") ? 0.453592 : found.unit.startsWith("t") ? 1000 : 1))} kg`;
  }
  if (["length", "width", "height", "wheelbase"].includes(key)) {
    const found = measure(clean, "mm|cm|m|in");
    if (!found) return null;
    return `${Math.round(found.value * { mm: 1, cm: 10, m: 1000, in: 25.4 }[found.unit])} mm`;
  }
  return clean.slice(0, 200);
}

/** Écarte l'impossible, avec les mêmes limites que le robot. */
function plausibleSpec(key, value, year) {
  const number = numberIn(key === "zero_100" ? value.split(" : ").pop() : value);
  if (key === "zero_100") return number >= 1.5 && number <= 60;
  if (key === "top_speed") return number >= (year >= 1970 ? 120 : 60) && number <= 600;
  if (key === "power") return number >= 5 && number <= 4000;
  if (key === "weight") return number >= 40 && number <= 20000;
  if (["length", "width", "height", "wheelbase"].includes(key)) return number >= 300 && number <= 30000;
  return true;
}

async function wikiInfobox(title, lang) {
  const params = new URLSearchParams({
    action: "parse", format: "json", formatversion: "2", origin: "*", page: title, prop: "text|langlinks", section: "0", redirects: "1",
  });
  const response = await fetch(`https://${lang}.wikipedia.org/w/api.php?${params}`);
  if (!response.ok) return null;
  const data = await response.json();
  if (!data.parse) return null;
  const doc = new DOMParser().parseFromString(data.parse.text, "text/html");
  return {
    title: data.parse.title,
    tables: [...doc.querySelectorAll("table.infobox, table.infobox_v2, table.infobox_v3")],
    french: data.parse.langlinks?.find((link) => link.lang === "fr")?.title,
  };
}

/** Le texte d'une case, sans le style ni les renvois, et avec ses lignes séparées. */
function cellText(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll("style, script, sup").forEach((node) => node.remove());
  copy.querySelectorAll("br, li").forEach((node) => node.append(" · "));
  return copy.textContent.replace(/\s+/g, " ").replace(/(\s*·\s*)+$/, "").trim();
}

function infoboxRows(table) {
  const rows = [];
  table.querySelectorAll("tr").forEach((row) => {
    const head = row.querySelector("th");
    const cell = row.querySelector("td");
    if (head && cell) rows.push([head.textContent.trim(), cellText(cell)]);
  });
  return rows;
}

function proposalsFrom(page, generation, lang, scope) {
  const proposals = [];
  if (!page?.tables.length) return proposals;
  const tables = page.tables.map((table) => ({
    table,
    name: (table.querySelector("caption, .infobox-above, th[colspan]")?.textContent || "").trim(),
  }));
  const wanted = generation && tables.find(({ name }) => compactName(name).includes(compactName(generation)));
  if (generation && !wanted && tables.length > 1) return proposals;
  const chosen = wanted || tables[0];
  const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`;
  const label = `Wikipédia ${lang === "fr" ? "français" : "anglais"}, « ${page.title} »`;
  infoboxRows(chosen.table).forEach(([head, text]) => {
    let key = ENRICH_LABELS.find(([, pattern]) => pattern.test(head))?.[0];
    if (!key) return;
    // En français, « Transmission » désigne les roues motrices, et « Production » souvent un nombre d'exemplaires.
    if (lang === "fr" && /^transmission/i.test(head)) key = "layout";
    if (key === "production" && /exemplaire/i.test(text)) return;
    const value = normalizeSpec(key, text, head);
    if (value) proposals.push({ key, value, source: { label, url }, scope, read: text.replace(/\s+/g, " ").trim().slice(0, 120) });
  });
  return proposals;
}

/** La page du modèle parent, quand la version n'a pas sa propre page. */
async function parentModel(car) {
  const make = picker.makes.find((entry) => compactName(entry.n) === compactName(car.brand));
  if (!make) return null;
  if (!makeFiles.has(make.f)) {
    const response = await fetch(`reference/${encodeURIComponent(make.f)}.json`);
    if (!response.ok) return null;
    makeFiles.set(make.f, (await response.json()).models);
  }
  const wanted = compactName(car.name);
  const models = makeFiles.get(make.f);
  // Le nom d'une page Wikipédia désigne tout le modèle, pas sa version récente de même nom.
  const version = models.some((model) => model.w && compactName(model.w) === wanted)
    ? null
    : models.flatMap((model) => (model.v || []).map((entry) => ({ model, entry })))
      .find(({ entry }) => compactName(withMake(make.n, entry.n)) === wanted);
  const prefix = models
    .filter((model) => model.w && wanted.startsWith(compactName(model.w)) && wanted !== compactName(model.w))
    .sort((a, b) => b.w.length - a.w.length)[0];
  return { wiki: version?.model.w || prefix?.w || null, version: version?.entry || null };
}

async function findMissing(car) {
  const [page, generation] = titleOf(car).split("#");
  const parent = await parentModel(car).catch(() => null);
  const proposals = [];
  if (parent?.version) {
    [{ src: parent.version.src, s: parent.version.s }, ...(parent.version.x || [])].forEach((origin) => {
      Object.entries(origin.s).forEach(([key, raw]) => {
        // La puissance d'une valeur modifiée se lit en chevaux : 530 kW ne doit pas devenir 530 ch.
        const value = key === "power" ? normalizeSpec(key, raw) || raw : raw;
        proposals.push({ key, value, source: { label: REFERENCE_SOURCES[origin.src], url: REFERENCE_LINKS[origin.src] }, scope: "", read: raw });
      });
    });
  }
  const exact = await wikiInfobox(page, "en").catch(() => null);
  const isExact = exact && compactName(exact.title) === compactName(page);
  const main = isExact ? exact : parent?.wiki ? await wikiInfobox(parent.wiki, "en").catch(() => null) : null;
  const scope = isExact ? "" : main ? `Valeur de la page « ${main.title} », pas forcément de cette version.` : "";
  // Une autre époque, c'est une autre voiture : l'Alpine A110 de 1963 ne décrit pas celle de 2017.
  const carYear = car.year || parseInt(parent?.version?.y, 10) || (parent?.version?.src === "ADEME" ? new Date().getFullYear() : null);
  const english = main ? proposalsFrom(main, generation, "en", scope) : [];
  const period = english.find((item) => item.key === "production")?.value.match(/\b(?:18|19|20)\d{2}\b/g)?.map(Number);
  const otherEra = !isExact && carYear && period && (carYear < Math.min(...period) - 1
    || (carYear > Math.max(...period) + 1 && !/present|aujourd/i.test(english.find((item) => item.key === "production").value)));
  if (main && !otherEra) {
    proposals.push(...english);
    if (main.french) {
      const french = await wikiInfobox(main.french, "fr").catch(() => null);
      proposals.push(...proposalsFrom(french, generation, "fr", scope));
    }
  }
  const year = car.year || new Date().getFullYear();
  const seen = new Set();
  return proposals.filter((item) => {
    const id = `${item.key}|${compactName(item.value)}`;
    if (car.specs[item.key] || seen.has(id) || !plausibleSpec(item.key, item.value, year)) return false;
    seen.add(id);
    return true;
  });
}

const enrich = { car: null, proposals: [] };
// Les autres sites n'ouvrent pas leurs données : la personne cherche elle-même, rien n'est recopié automatiquement.
function lookupLink(car) {
  const query = encodeURIComponent(`${car.name} fiche technique`);
  return `<a class="button button-secondary" href="https://www.google.com/search?q=${query}" target="_blank" rel="noopener">Chercher sur Google</a>`;
}

function specLabel(key) {
  return SPEC_GROUPS.flatMap(([, rows]) => rows).find(([id]) => id === key)?.[1] || key;
}

async function openEnrich(car) {
  enrich.car = car;
  enrich.proposals = [];
  el("enrich-list").innerHTML = "";
  el("enrich-error").hidden = true;
  el("enrich-submit").hidden = true;
  el("enrich-status").textContent = "Recherche dans les sources officielles, openvehicle-data et Wikipédia…";
  el("enrich-links").innerHTML = lookupLink(car);
  el("enrich-dialog").showModal();
  let found = [];
  try {
    if (!picker.makes.length) {
      const response = await fetch("reference/makes.json");
      if (response.ok) picker.makes = await response.json();
    }
    found = await findMissing(car);
  } catch {
    el("enrich-status").textContent = "La recherche n'a pas abouti. Vérifie ta connexion et réessaie.";
    return;
  }
  if (enrich.car !== car || !el("enrich-dialog").open) return;
  enrich.proposals = found;
  if (!found.length) {
    el("enrich-status").textContent = "Rien de fiable trouvé dans ces sources. Tu peux chercher sur Google, puis compléter à la main avec le crayon.";
    return;
  }
  el("enrich-status").textContent = "Coche ce que tu gardes, après avoir vérifié si besoin. Rien n'est ajouté sans ton accord.";
  el("enrich-list").innerHTML = found.map((item, index) => `<label class="enrich-row">
    <input type="checkbox" data-enrich-index="${index}" data-enrich-key="${esc(item.key)}">
    <span>
      <strong>${esc(specLabel(item.key))} : ${esc(item.value)}</strong>
      <small><a href="${esc(item.source.url)}" target="_blank" rel="noopener">${esc(item.source.label)}</a>${item.read && item.read !== item.value ? ` · lu : ${esc(item.read)}` : ""}</small>
      ${item.scope ? `<small class="enrich-scope">${esc(item.scope)}</small>` : ""}
    </span>
  </label>`).join("");
  el("enrich-submit").hidden = false;
}

el("enrich-list").addEventListener("change", (event) => {
  const box = event.target;
  if (!box.checked) return;
  // Une seule valeur par information.
  el("enrich-list").querySelectorAll(`[data-enrich-key="${box.dataset.enrichKey}"]`).forEach((other) => {
    if (other !== box) other.checked = false;
  });
});
el("enrich-cancel").addEventListener("click", () => el("enrich-dialog").close());
el("enrich-submit").addEventListener("click", async () => {
  const picked = [...el("enrich-list").querySelectorAll("input:checked")].map((box) => enrich.proposals[Number(box.dataset.enrichIndex)]);
  const error = el("enrich-error");
  if (!picked.length) {
    error.textContent = "Coche au moins une valeur, ou ferme cette fenêtre.";
    error.hidden = false;
    return;
  }
  const item = itemOf(enrich.car);
  const specs = { ...(item?.custom_specs || {}) };
  const sources = {};
  picked.forEach((proposal) => {
    specs[proposal.key] = proposal.value;
    sources[proposal.key] = proposal.source;
  });
  el("enrich-submit").disabled = true;
  const saved = await saveSpecs(enrich.car, specs, sources);
  el("enrich-submit").disabled = false;
  if (!saved) {
    error.textContent = "Ces valeurs n'ont pas pu être enregistrées. Réessaie.";
    error.hidden = false;
    return;
  }
  el("enrich-dialog").close();
});

/* Présentation écrite par la personne */
const summaryEditor = { car: null };

function openSummaryEditor(car) {
  summaryEditor.car = car;
  const original = catalogCar(car.slug)?.summary || "";
  el("summary-text").value = itemOf(car)?.custom_summary || original;
  el("summary-error").hidden = true;
  el("summary-reset").hidden = !(itemOf(car)?.custom_summary && original);
  el("summary-dialog").showModal();
  el("summary-text").focus();
}

async function saveSummary(text) {
  const original = catalogCar(summaryEditor.car.slug)?.summary || "";
  // Un texte identique à l'original ou vide revient simplement à l'original.
  const custom = text === original ? "" : text;
  el("summary-submit").disabled = true;
  const saved = await updateItem(summaryEditor.car, { custom_summary: custom });
  el("summary-submit").disabled = false;
  if (!saved) {
    el("summary-error").textContent = "La présentation n'a pas pu être enregistrée. Réessaie.";
    el("summary-error").hidden = false;
    return;
  }
  el("summary-dialog").close();
}

el("summary-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveSummary(el("summary-text").value.trim());
});
el("summary-cancel").addEventListener("click", () => el("summary-dialog").close());
el("summary-reset").addEventListener("click", () => saveSummary(""));

/* Modification des informations */
const NUMERIC_SPECS = {
  power: "ch",
  torque: "N·m",
  top_speed: "km/h",
  zero_100: "s",
  weight: "kg",
  length: "mm",
  width: "mm",
  height: "mm",
  wheelbase: "mm",
};
const specsEditor = { car: null };

const editedNumber = (key, value) => (key === "zero_100" ? value.split(" : ").pop() : value).match(/\d+(?:[.,]\d+)?/)?.[0] || "";

function specField(car, key, label) {
  const unit = NUMERIC_SPECS[key];
  const edited = car.customSpecs?.[key];
  const original = catalogCar(car.slug)?.specs[key]?.value || "Non renseigné";
  const current = edited ? (unit ? editedNumber(key, edited) : edited) : "";
  const title = key === "zero_100" ? "Accélération 0-100 km/h" : label;
  return `<div class="spec-field">
    <label class="label" for="spec-${key}">${esc(title)}${unit ? ` (${esc(unit)})` : ""}</label>
    <div class="spec-input">
      <input id="spec-${key}" data-spec="${key}" type="text" ${unit ? `inputmode="decimal"` : `maxlength="200"`} autocomplete="off" value="${esc(current)}">
      <button type="button" class="text-link quiet" data-clear-spec="${key}"${edited ? "" : " hidden"} aria-label="Réinitialiser : ${esc(title)}">Réinitialiser</button>
    </div>
    <p class="spec-origin">D'origine : ${esc(original)}</p>
  </div>`;
}

function openSpecsEditor(car) {
  specsEditor.car = car;
  el("specs-error").hidden = true;
  el("specs-fields").innerHTML = SPEC_GROUPS.map(([title, rows]) => `<fieldset>
    <legend>${title}</legend>
    ${rows.map(([key, label]) => specField(car, key, label)).join("")}
  </fieldset>`).join("");
  el("specs-dialog").showModal();
}

/** Enregistre les valeurs de la personne ; la comparaison suit ses changements. */
async function saveSpecs(car, specs, newSources = {}) {
  const item = itemOf(car);
  const sources = { ...newSources };
  Object.entries(item?.custom_sources || {}).forEach(([key, source]) => {
    if (!sources[key] && specs[key] === item.custom_specs?.[key]) sources[key] = source;
  });
  const saved = await updateItem(car, { custom_specs: specs, custom_sources: sources });
  if (saved && state.compareInfo[car.slug]) {
    state.compareInfo[car.slug].specs = Object.keys(specs).length ? specs : null;
    if (state.user) save(`compareInfo.${state.user.id}`, state.compareInfo);
  }
  return saved;
}

el("specs-fields").addEventListener("click", (event) => {
  const key = event.target.closest("[data-clear-spec]")?.dataset.clearSpec;
  if (!key) return;
  el(`spec-${key}`).value = "";
  el(`spec-${key}`).focus();
  event.target.hidden = true;
});
el("specs-fields").addEventListener("input", (event) => {
  const key = event.target.dataset?.spec;
  if (key) el("specs-fields").querySelector(`[data-clear-spec="${key}"]`).hidden = !event.target.value;
});
el("specs-cancel").addEventListener("click", () => el("specs-dialog").close());
el("specs-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const specs = {};
  const invalid = [];
  el("specs-fields").querySelectorAll("[data-spec]").forEach((input) => {
    const key = input.dataset.spec;
    const value = input.value.trim();
    if (!value) return;
    const unit = NUMERIC_SPECS[key];
    if (!unit) {
      specs[key] = value;
    } else if (/^\d+([.,]\d+)?$/.test(value)) {
      const number = value.replace(".", ",");
      // Inchangée, une valeur garde son écriture : un 0-60 mph ne devient pas un 0-100 km/h.
      const previous = specsEditor.car.customSpecs?.[key];
      specs[key] = previous && editedNumber(key, previous) === number
        ? previous
        : key === "zero_100" ? `0-100 km/h : ${number} s` : `${number} ${unit}`;
    } else {
      invalid.push(el(`spec-${key}`).closest(".spec-field").querySelector("label").textContent);
    }
  });
  const error = el("specs-error");
  if (invalid.length) {
    error.textContent = `Indique seulement un nombre pour : ${invalid.join(", ")}.`;
    error.hidden = false;
    return;
  }
  el("specs-submit").disabled = true;
  const saved = await saveSpecs(specsEditor.car, specs);
  el("specs-submit").disabled = false;
  if (!saved) {
    error.textContent = "Les informations n'ont pas pu être enregistrées. Réessaie.";
    error.hidden = false;
    return;
  }
  el("specs-dialog").close();
});

/* Photo en grand */
const viewer = { car: null, index: 0, swipe: null };

function showViewerPhoto(index) {
  const { photos } = viewer.car;
  viewer.index = (index + photos.length) % photos.length;
  const photo = photos[viewer.index];
  el("viewer-photo").src = photo.file;
  el("viewer-photo").alt = viewer.car.name;
  el("viewer-credit").textContent = creditText(photo);
  setPhotoTag("viewer-tag", photo);
  el("viewer-count").textContent = photos.length > 1 ? `${viewer.index + 1} / ${photos.length}` : "";
  // La photo suivante est prête avant qu'on la demande.
  new Image().src = photos[(viewer.index + 1) % photos.length].file;
}

function openViewer(car, index) {
  viewer.car = car;
  const several = car.photos.length > 1;
  el("viewer-prev").hidden = !several;
  el("viewer-next").hidden = !several;
  showViewerPhoto(index);
  el("photo-viewer").showModal();
}

el("viewer-close").addEventListener("click", () => el("photo-viewer").close());
el("viewer-prev").addEventListener("click", () => showViewerPhoto(viewer.index - 1));
el("viewer-next").addEventListener("click", () => showViewerPhoto(viewer.index + 1));
el("photo-viewer").addEventListener("click", (event) => {
  if (event.target === el("photo-viewer")) el("photo-viewer").close();
});
el("photo-viewer").addEventListener("keydown", (event) => {
  if (viewer.car.photos.length < 2) return;
  if (event.key === "ArrowLeft") showViewerPhoto(viewer.index - 1);
  if (event.key === "ArrowRight") showViewerPhoto(viewer.index + 1);
});
el("photo-viewer").addEventListener("touchstart", (event) => {
  viewer.swipe = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
}, { passive: true });
el("photo-viewer").addEventListener("touchend", (event) => {
  const start = viewer.swipe;
  viewer.swipe = null;
  // Une photo zoomée aux doigts se déplace : ce n'est pas un changement de photo.
  if (!start || viewer.car.photos.length < 2 || (window.visualViewport?.scale || 1) > 1.01) return;
  const dx = event.changedTouches[0].clientX - start.x;
  const dy = event.changedTouches[0].clientY - start.y;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) showViewerPhoto(viewer.index + (dx < 0 ? 1 : -1));
}, { passive: true });
// En refermant, la fiche montre la dernière photo regardée.
el("photo-viewer").addEventListener("close", () => {
  if (decodeURIComponent(location.hash.slice(1)) !== viewer.car.slug) return;
  el("detail").querySelector(`[data-photo="${viewer.index}"]`)?.click();
});
window.addEventListener("hashchange", () => {
  if (el("photo-viewer").open) el("photo-viewer").close();
});

/* Info-bulles : l'action de chaque bouton au survol à la souris ou au clavier. */
const tooltip = el("tooltip");
const hideTip = () => { tooltip.hidden = true; };

let flashTimer = null;

function flashTip(target, text = target.dataset.tip, duration = 2500) {
  showTip(target, text);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(hideTip, duration);
}

function showTip(target, text = target.dataset.tip) {
  tooltip.textContent = text;
  tooltip.hidden = false;
  const box = target.getBoundingClientRect();
  const { width, height } = tooltip.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, box.left + box.width / 2 - width / 2), innerWidth - width - margin);
  const below = box.bottom + margin;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${Math.max(margin, below + height > innerHeight ? box.top - height - margin : below)}px`;
}

document.addEventListener("pointerover", (event) => {
  if (event.pointerType !== "mouse") return;
  const target = event.target.closest("[data-tip]");
  if (target) showTip(target);
  else hideTip();
});
document.addEventListener("focusin", (event) => {
  const target = event.target.closest("[data-tip]");
  if (target && event.target.matches(":focus-visible")) showTip(target);
});
/* Sur téléphone, sans survol : un appui long affiche la bulle, sans déclencher le bouton. */
const LONG_PRESS_MS = 450;
const press = { timer: null, x: 0, y: 0, shown: false };

function cancelPress() {
  clearTimeout(press.timer);
  press.timer = null;
}

document.addEventListener("pointerdown", (event) => {
  cancelPress();
  press.shown = false;
  if (event.pointerType === "mouse") return;
  const target = event.target.closest("[data-tip]");
  if (!target) return;
  press.x = event.clientX;
  press.y = event.clientY;
  press.timer = setTimeout(() => {
    press.shown = true;
    flashTip(target, target.dataset.tip, 3500);
  }, LONG_PRESS_MS);
});
document.addEventListener("pointermove", (event) => {
  if (press.timer && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancelPress();
});
["pointerup", "pointercancel"].forEach((name) => document.addEventListener(name, cancelPress));
// La bulle vient de s'afficher : ce relâchement ne doit pas agir comme un clic.
document.addEventListener("click", (event) => {
  if (!press.shown) return;
  press.shown = false;
  event.preventDefault();
  event.stopPropagation();
}, true);
document.addEventListener("contextmenu", (event) => {
  if (event.target.closest("[data-tip]") && matchMedia("(pointer: coarse)").matches) event.preventDefault();
});
document.addEventListener("focusout", hideTip);
document.addEventListener("pointerdown", hideTip);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideTip();
});
window.addEventListener("scroll", hideTip, { passive: true, capture: true });
window.addEventListener("hashchange", hideTip);

/* Application installable */
let installPrompt = null;
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isAppleMobile = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function updateInstallButton() {
  el("install-button").hidden = isInstalled() || !(installPrompt || isAppleMobile() || /android/i.test(navigator.userAgent));
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  updateInstallButton();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  updateInstallButton();
});
el("install-button").addEventListener("click", async () => {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    updateInstallButton();
    return;
  }
  el("install-steps").innerHTML = isAppleMobile()
    ? "<li>Ouvre ce site dans Safari.</li><li>Touche le bouton <strong>Partager</strong>.</li><li>Choisis <strong>Sur l'écran d'accueil</strong>, puis <strong>Ajouter</strong>.</li>"
    : "<li>Ouvre le menu du navigateur.</li><li>Choisis <strong>Installer l'application</strong> ou <strong>Ajouter à l'écran d'accueil</strong>.</li>";
  el("install-dialog").showModal();
});
el("install-close").addEventListener("click", () => el("install-dialog").close());
updateInstallButton();

window.addEventListener("online", () => {
  if (!el("offline-note").hidden) location.reload();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => { /* le site marche aussi sans */ });
  });
}

async function start() {
  // Efface la clé GitHub et les données de l'ancienne version du site.
  ["token", "pending", "removing", "mainPhotos", "compare"].forEach((key) => save(key, null));
  const { data } = await db.auth.getSession();
  if (data.session) {
    try {
      await enterApp(data.session);
      return;
    } catch {
      // Sans réseau, on rouvre la copie locale plutôt que la page de connexion.
      const opened = !navigator.onLine && await enterOffline(data.session).catch(() => false);
      if (opened) return;
    }
  }
  renderSession();
  fetchCatalog().then((catalog) => {
    const photos = catalog.flatMap((car) => car.photos.slice(0, 1).map((photo) => photo.file));
    if (!photos.length) return;
    const image = el("login-photo");
    image.src = photos[Math.floor(Math.random() * photos.length)];
    image.hidden = false;
  }).catch(() => {});
}

/* Signaler une erreur : la valeur fausse qu'aucun filtre ne peut attraper. */
let reportingTitle = "";
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-report-sheet]");
  if (!button) return;
  reportingTitle = button.dataset.reportSheet;
  el("report-form").reset();
  el("report-error").hidden = true;
  el("report-dialog").showModal();
});
el("report-cancel").addEventListener("click", () => el("report-dialog").close());
el("report-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = el("report-message").value.trim();
  const failed = (text) => {
    el("report-error").textContent = text;
    el("report-error").hidden = false;
  };
  if (!message) return failed("Écris ce qui ne va pas.");
  el("report-submit").disabled = true;
  const { error } = await db.from("sheet_reports").insert({ title: reportingTitle, message });
  el("report-submit").disabled = false;
  if (error) return failed("Ton signalement n'a pas pu être envoyé. Réessaie dans un instant.");
  el("report-dialog").close();
  showToast("Merci, ton signalement est envoyé.");
});

start();
