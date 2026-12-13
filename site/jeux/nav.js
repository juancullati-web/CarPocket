/* Le menu du haut, le même que sur l'accueil : profil, ajout, jeux, amis. */
import { DATA, db } from "./data.js";
const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const ALIASES = { "marque:aston": "marque:astonmartin" };

/* Même rendu que l'avatar du site : personnage, objet, logo, ou à défaut l'initiale. */
function avatarHtml(value, username = "") {
  const [kind, id] = String(ALIASES[value] || value || "").split(":");
  const safe = /^[a-z0-9-]+$/i.test(id || "");
  const initial = `<span class="avatar avatar-initial" aria-hidden="true">${esc(username.charAt(0).toUpperCase())}</span>`;
  const image = (cls, src) => `<span class="avatar ${cls}" aria-hidden="true"><img src="${src}" alt="" onerror="this.parentNode.outerHTML='${initial.replace(/"/g, "&quot;").replace(/'/g, "\\'")}'"></span>`;
  if (safe && kind === "perso") return image("avatar-picture", `../avatars/perso/${id}.png`);
  if (safe && kind === "emoji") return image("avatar-picture", `../avatars/emoji/${id}.png`);
  if (safe && kind === "marque") return image("avatar-logo", `../avatars/marques/${id}.svg`);
  return initial;
}
const profile = DATA.profile || {};
const name = profile.username || "";
const display = name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
$("profile-initial").innerHTML = avatarHtml(profile.avatar, name);
$("profile-name").textContent = display;

const button = $("profile-button"), menu = $("profile-dropdown");
const close = () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); };
button.addEventListener("click", (event) => {
  event.stopPropagation();
  const opening = menu.hidden;
  menu.hidden = !opening;
  button.setAttribute("aria-expanded", String(opening));
  if (opening) menu.querySelector("a").focus();
});
document.addEventListener("click", (event) => { if (!$("profile-menu").contains(event.target)) close(); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !menu.hidden) { close(); button.focus(); } });
$("session-button").addEventListener("click", async () => {
  try { localStorage.removeItem(`carpocket.offline.${DATA.userId}`); } catch { /* navigation privée */ }
  await db.auth.signOut();
  location.href = "../";
});

/* Thème : le même réglage que le reste du site. */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme-toggle").setAttribute("aria-label", theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre");
}
applyTheme(document.documentElement.dataset.theme || "dark");
$("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem("carpocket.theme", next); } catch { /* le choix vaut pour cette visite */ }
});

/* Pastille des nouveaux commentaires : le même compte que sur l'accueil (20 au plus). */
(async () => {
  try {
    const { data: state } = await db.from("user_state").select("comments_seen_at").eq("user_id", DATA.userId).maybeSingle();
    let query = db.from("car_comments").select("id").eq("owner_id", DATA.userId).neq("author_id", DATA.userId).limit(20);
    if (state?.comments_seen_at) query = query.gt("created_at", state.comments_seen_at);
    const { data } = await query;
    const count = data?.length || 0;
    if (!count) return;
    const badge = document.createElement("span");
    badge.className = "friends-badge";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = count > 19 ? "20+" : String(count);
    document.querySelector(".friends-link").append(badge);
  } catch { /* sans réponse, pas de pastille */ }
})();
