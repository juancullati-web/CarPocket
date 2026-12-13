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
const name = DATA.profile.username || "";
const display = name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
$("profile-initial").innerHTML = avatarHtml(DATA.profile.avatar, name);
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
