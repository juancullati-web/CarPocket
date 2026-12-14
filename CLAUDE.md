# CarPocket

Adresse : https://carpocket.inzight.fr (sous-domaine pointant vers GitHub Pages). `inzight.fr` est le site personnel du propriétaire, hébergé chez Hostinger : ne pas y toucher.

Site statique (GitHub Pages) d'une bibliothèque de voitures, avec comptes et collections sur Supabase. Parle français à l'utilisateur.

- `data/cars/<slug>.json` est la source de vérité. `site/cars.json` est généré par `scripts/build_index.py` à chaque publication et au lancement de `scripts/serve.py` : il n'est pas versionné.
- Les corrections manuelles vont dans `overrides` et priment sur `specs`.
- `data/cars` est un catalogue partagé et public. Les collections sont dans la table Supabase `deck_items`, liées au catalogue par le titre Wikipédia (`Page#Génération` pour une génération précise, soit une infobox nommée de la page). Le choix de photo principale est propre à chaque personne (`main_photo`).
- `scripts/add_car.py` et `remove_car.py` sont lancés par GitHub Actions (`workflow_dispatch`) depuis la fonction `supabase/functions/carpocket`, seule à détenir la clé GitHub (secret `GH_ACTIONS_TOKEN`) et les droits d'administration. Toute modification de `supabase/` se redéploie à la main dans le tableau de bord. Après chaque déploiement de la fonction, vérifier que « Verify JWT » est resté désactivé : sans connexion, elle doit répondre « Connexion requise » et non `UNAUTHORIZED_NO_AUTH_HEADER`.
- Une collection est visible par les comptes connectés tant que `profiles.shared` est vrai (vrai par défaut). Le rôle n'est pas lisible directement : passer par `is_admin()` ou `account_roles()`.
- Les accès reposent sur les règles de `supabase/schema.sql`. Les inscriptions libres sont fermées et un compte a l'adresse `identifiant@users.carpocket.example`. L'identifiant reste stocké en minuscules, sans accent, et s'affiche avec une majuscule via `displayName`. Ne jamais mettre de clé `sb_secret_` ni la clé GitHub dans le site.
- Python 3.9 sans dépendance pour les scripts ; HTML, CSS et JS sans framework pour le site.
- Ne jamais inventer de valeur technique : un champ inconnu reste absent et s'affiche « Non renseigné ». Une valeur lue dans le texte de l'article garde `from_text: true`.
- Photos du catalogue : Wikimedia Commons sous licence libre, avec auteur et licence conservés. Seule exception : l'admin peut envoyer une photo sur une fiche sans photo, avec auteur, licence libre et engagement sur ses droits (`origin: "upload"`). L'import automatique ne garde qu'une photo, l'image principale de l'article : les recherches élargies ramenaient d'autres voitures. Seul l'admin peut choisir une photo qui ne cite pas la version exacte, sur une fiche sans photo : elle porte `scope: "model"` et la fiche le signale.
- Le nom reçu par un workflow n'est jamais interpolé dans une commande : il passe par une variable d'environnement.
- Design : le style des jeux. Fond nuit en dégradé (`#33475c` → `#1a2129` → `#0b0f13`), panneaux `#111820` arrondis (14 px) à filet clair, champs arrondis (10 px), boutons à peine arrondis (4 px), pastilles pour filtres et étiquettes, un seul bleu d'action `#1c69d4` (`#7fb2f5` en accent sur fond sombre), Inter en 700 et 300. Les formes communes sont en fin de `styles.css` (« Style des jeux »). Pas de logo ni de nom de marque d'un constructeur. Sombre par défaut, clair au choix.

Menu du haut (accueil et Jeux, même ordre) : logo, puis Jeux, Amis, pièces (vers la boutique), + (ajouter) et l'avatar en dernier. Le thème clair ou sombre se règle dans le menu de l'avatar.

Avatars (`site/avatars`) : logos de [Simple Icons](https://simpleicons.org) en CC0, Alpine et Mercedes-Benz de Wikimedia Commons, personnages et objets de [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) sous licence MIT. Les logos restent des marques de leurs propriétaires.

PWA : `site/manifest.webmanifest` et `site/sw.js`. Le service worker ne met jamais en cache les appels Supabase. Il sert réseau d'abord pour les pages, et cache d'abord pour `photos/` et `avatars/`.

Ajout d'une voiture : marque, modèle, puis version, depuis `site/reference` (généré chaque mois par `scripts/build_reference.py` : EPA, ADEME en Licence Ouverte, openvehicle-data en CC BY 4.0 à créditer, Wikidata et Wikipédia). Une version de la liste ou tapée à la main donne une fiche à son nom exact ; ses valeurs viennent de la liste si toutes ses variantes concordent (`source` sur la valeur) ; openvehicle-data donne une fourchette quand elles diffèrent, et les calculs retiennent le bas. Une fiche créée depuis Wikipédia ne reçoit ses valeurs que pour les champs manquants, à la même époque et hors fiche d'une seule génération. Pas de page Wikipédia voisine ni de photo d'une autre version : une photo Commons doit citer le nom exact dans son fichier.

Statut d'une voiture dans une collection : colonne `status` de `deck_items` (`owned`, `driven`, `dream`), visible avec elle.

Commentaires et réactions : tables `car_comments` et `car_reactions`, liées à une voiture d'une collection et lisibles avec elle. L'auteur et la date viennent de la base, pas du navigateur. Ce qui est déjà vu est dans `user_state`, commun aux appareils du compte.

Dossiers : table `deck_folders` et colonne `folder_id` de `deck_items`, une voiture dans un seul dossier. Supprimer un dossier garde ses voitures, et la clé inclut le compte pour interdire le dossier d'un autre.

Complétude : part des 16 champs de la fiche technique remplis, valeurs de la collection comprises. Rempli ne veut pas dire vérifié.

Notes, présentation et valeurs modifiées : colonnes `notes`, `custom_summary` et `custom_specs` de `deck_items`, propres à chaque collection et visibles avec elle. Une valeur modifiée porte `edited: true` à l'affichage et ne touche jamais `data/cars`. Le bouton « Chercher les infos manquantes » lit la liste de référence et Wikipédia depuis le navigateur, propose des valeurs avec leur source (`custom_sources`) et n'écrit que ce que la personne coche.

Photos libres : `free_photos` de `deck_items`, choisies par la personne parmi les résultats Commons, avec auteur et licence. Le site affiche l'image depuis Wikimedia, elle ne rejoint pas le catalogue.

Photos personnelles : bucket privé `user-photos`, dossier par compte, affichées par adresses signées. Les masquages et les choix sont dans `deck_items`. Le fichier ré-encodé en JPEG perd ses métadonnées avant l'envoi.

Dates d'une fiche : `updated` dans `data/cars` change seulement si une valeur change (`scripts/car_dates.py`, lancé par `stamp-cars.yml` pour une correction à la main). `custom_updated_at` de `deck_items` est posée par la base pour les changements de la collection, et vide s'il n'en reste aucun. Ni l'une ni l'autre ne veut dire vérifié.

Administration (`site/admin.js`, routes `#admin:…` et `#comptes`) : l'accueil du compte admin, qui n'a pas de deck. Fiches, indicateurs, réserve, comptes. Les collections n'y servent qu'à compter. Une correction de fiche passe par l'action `edit-sheet`, le workflow `edit-car.yml` et `scripts/edit_car.py` : elle va dans `overrides` et ne touche jamais les valeurs d'une collection.

Une fiche que plus personne n'a est retirée par l'action `release-sheet`, sauf si elle porte une correction de l'admin ou `reserve: true`. Le serveur revérifie toujours qu'elle n'est dans aucun deck.

Boosters (`site/booster.js`, table `boosters`, actions `booster-current` et `booster-open`) : seul le serveur tire et écrit. Une voiture de réserve porte `reserve: true` et `reserve_kind` (`discovery` ou `remarkable`) dans `data/cars` ; elle n'apparaît dans l'admin Fiches qu'une fois dans un deck. `profiles.booster_enabled` ouvre l'accès, compte par compte, depuis l'onglet Réserve. Sous 9 cartes inédites, le serveur lance `grow-reserve.yml`, qui utilise `scripts/build_reserve.py`.

Jeux (`site/jeux/`, page à part reliée par l'icône manette et la carte « En jouant » de l'accueil, avec le même menu du haut que l'accueil via `nav.js` ; son + ouvre `../#ajouter`) : drag race, sprint, défi du jour, devine la voiture (photo du catalogue qui se dézoome, 4 noms au choix, jusqu'à 100 points par photo sur 10), plus ou moins, chronologie. La bataille de cartes a été retirée (son épreuve `battle` reste acceptée par la base). `data.js` lit `cars.json` et le deck de la personne connectée (avec ses `custom_specs`) ; les courses n'alignent que les voitures du deck dont la puissance et le poids sont connus, les cartes et quiz prennent le deck puis le catalogue hors réserve. Une valeur absente ne joue pas. Accélération, vitesse et adhérence sont des indices de jeu calculés depuis la puissance et le poids, jamais affichés comme valeurs techniques. 3D avec three.js depuis jsDelivr, un gabarit par silhouette mis à la longueur et à la largeur réelles. Les records restent dans le navigateur (`carpocket-jeux.<id>`) ; les pièces sont tenues par le serveur.

Pièces : table `wallets` (lisible par son titulaire), écrite par le serveur seul via `wallet_add`. Chaque partie est ouverte par l'action `game-start` (une seule ouverte à la fois) et close une fois par `game-finish` (table `game_sessions`) : le serveur accorde au plus le gain demandé, rien sous la durée minimale du jeu, avec un plafond par jeu et 600 pièces par jour (2 boosters) ; au-delà, on joue sans gain. L'action `wallet` renvoie le solde et le gain du jour, affiché dans les Jeux. Le jeu tournant dans le navigateur, cela borne la triche sans la rendre impossible.

Classements entre amis (rubrique des Jeux) : table `game_records`, un meilleur résultat par compte et par épreuve (`drag`, `sprint` : plus petit temps avec la voiture ; `higher`, `chrono`, `guess` : plus grand score ; `battle` : victoires cumulées, épreuve retirée), écrit par le serveur seul via `game_record` à la clôture d'une partie (`score` de `game-finish`). Le serveur refuse l'épreuve qui ne correspond pas à la partie ouverte, un temps plus long que la partie ou sous son plancher, une série impossible dans le temps écoulé. Lisible comme une collection (soi, admin, ou partagée). Classement des collections par la vue `collection_sizes` (security invoker : les règles de `deck_items` s'appliquent).

Boosters gagnés : 300 pièces du solde serveur contre un booster (remboursées si le tirage échoue), 2 par jour au plus (jour de Paris). Action `booster-earn` : le serveur tire et écrit `earned`, `earned_day`, `earned_slot` ; l'index `boosters_earned_per_day` refuse une troisième place. Les boosters gagnés attendent à côté de celui de la semaine (`booster-current` renvoie `waiting`, `earned_today`, `earned_limit`).

Accueil : carte « Le garage de … » (une voiture du deck en vedette dans son box numéroté, spot et néon ; toucher ouvre la fiche, glisser passe à la suivante, pause pour l'accessibilité), puis « Ta journée » : booster en attente, série de jours sur 7 cases (la 7e est un booster) et missions du jour (passer au garage, ajouter 2 voitures, gagner 2 boosters aux jeux), avec le compte à rebours jusqu'à minuit (Paris). Sous le titre du deck, quatre tuiles de chiffres (voitures, marques, la plus puissante, la doyenne ; les records mènent à leur fiche). Le deck a une ligne d'outils (recherche et pastille « Filtres » qui replie statut et tri), les dossiers en pastilles, et des cartes à trois actions visibles, les autres derrière « … » (chez un ami, « Ajouter à mon deck » reste visible). La présentation ne s'affiche que pour un deck vide.

Ajouts au deck : 2 voitures par jour (heure de Paris). Le déclencheur `deck_items_daily_limit` note chaque nouveau titre dans `deck_additions` (lisible par son auteur) et refuse le 3e avec l'indice `daily-car-limit`. Ne comptent pas : les voitures sorties d'un booster de la personne, et un titre déjà ajouté le jour même. Un changement de version compte comme un ajout. La fenêtre d'ajout affiche le reste du jour.

Contrôles de cohérence (`scripts/sanity.py`) : à chaque génération de `cars.json`, chaque fiche reçoit `review`, la liste des raisons de la revoir (vitesse, puissance ou 0 à 100 d'une autre version que la puissance ; production EPA commençant en 1984–1986 ou étalée sur 30 ans, la liste EPA ne commençant qu'en 1984). Ils signalent sans jamais corriger. Filtre « À vérifier » de l'admin Fiches (réserve comprise), avertissement dans le journal du robot et dans sa réponse à l'ajout. Un champ corrigé par l'admin, même avec sa valeur, n'est plus signalé.

Signalements : table `sheet_reports`, un compte connecté signale, seul l'admin traite.

Tests : `python3 -m unittest discover -s tests`. Aperçu avec suppression : `python3 scripts/serve.py`.

Succès (`BADGES` dans `site/app.js`, rubrique « Mes succès » de la page profil, pas sur l'accueil) : calculés dans le navigateur depuis sa propre collection (taille, marques, année, puissance, statuts, dossiers), même pendant la visite d'un ami. Ils ne rapportent rien. Une valeur inconnue ne compte pas.

Série de jours : table `streaks` (lisible par son titulaire), écrite par le serveur seul via `streak_claim`, appelée par l'action `streak` à l'ouverture de l'accueil et des Jeux. Un jour (heure de Paris) de suite rapporte 10 pièces par jour de série, 50 au plus, une fois par jour ; ce bonus compte dans les 600 pièces du jour. Un jour manqué remet la série à 1. Tous les 7 jours de série, un compte ouvert aux boosters reçoit un booster offert (place 3 du jour, `earned_slot = 3` ; les places 1 et 2 restent celles des jeux), tiré par le serveur à la première visite du jour. L'admin n'en a pas.

Boutique (route `#boutique`, pastille de pièces dans le menu du haut, aussi dans les Jeux) : de la fausse monnaie seulement, jamais d'argent réel. Action `shop` (solde, compteurs) ; booster classique à 300 pièces par `booster-earn` (2 par jour) ; booster remarquable à 900 pièces par `booster-buy`, 3 voitures inédites dont au moins 2 remarquables, 1 par semaine du lundi au dimanche (heure de Paris) : place 4 du jour (`earned_slot = 4`) et `earned_week` (le lundi), que l'index `boosters_rare_per_week` rend unique. Pièces remboursées si le tirage échoue. Après l'achat, le booster s'ouvre tout de suite.
