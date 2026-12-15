-- CarPocket : comptes et collections. Ce script peut être relancé sans danger.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create table if not exists public.deck_items (
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  thumb text check (thumb is null or thumb ~ '^https://[a-z]+\.wikimedia\.org/'),
  main_photo text check (main_photo is null or main_photo ~ '^photos/[a-z0-9-]+/[0-9]+\.(jpg|png|webp)$'),
  added_at timestamptz not null default now(),
  primary key (user_id, title)
);

-- Photos propres à chaque collection : envoyées par la personne, ou masquées dans le catalogue.
alter table public.deck_items add column if not exists custom_photos text[] not null default '{}';
alter table public.deck_items add column if not exists hidden_photos text[] not null default '{}';

-- Une collection ne peut désigner que des fichiers rangés dans le dossier de son propriétaire.
create or replace function public.photos_in_folder(paths text[], owner_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(p like owner_id::text || '/%'), true) from unnest(paths) as p;
$$;

alter table public.deck_items drop constraint if exists deck_items_custom_photos_check;
alter table public.deck_items add constraint deck_items_custom_photos_check
  check (cardinality(custom_photos) <= 20 and public.photos_in_folder(custom_photos, user_id));
alter table public.deck_items drop constraint if exists deck_items_hidden_photos_check;
alter table public.deck_items add constraint deck_items_hidden_photos_check
  check (cardinality(hidden_photos) <= 50);

-- Notes et valeurs modifiées : propres à chaque collection, jamais au catalogue partagé.
alter table public.deck_items add column if not exists notes text not null default '';
alter table public.deck_items add column if not exists custom_specs jsonb not null default '{}';

create or replace function public.custom_specs_valid(specs jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(specs) = 'object' and not exists (
    select 1 from jsonb_each(specs) as field(key, value)
    where field.key not in ('engine', 'power', 'torque', 'transmission', 'layout', 'top_speed', 'zero_100',
      'weight', 'length', 'width', 'height', 'wheelbase', 'body', 'production', 'designer', 'assembly')
      or jsonb_typeof(field.value) <> 'string'
      or char_length(field.value #>> '{}') not between 1 and 200
  );
$$;

alter table public.deck_items add column if not exists custom_summary text not null default '';
alter table public.deck_items drop constraint if exists deck_items_custom_summary_check;
alter table public.deck_items add constraint deck_items_custom_summary_check check (char_length(custom_summary) <= 5000);
alter table public.deck_items drop constraint if exists deck_items_notes_check;
alter table public.deck_items add constraint deck_items_notes_check check (char_length(notes) <= 2000);
alter table public.deck_items drop constraint if exists deck_items_custom_specs_check;
alter table public.deck_items add constraint deck_items_custom_specs_check check (public.custom_specs_valid(custom_specs));
-- La source d'une valeur retenue : { "power": { "label": "...", "url": "https://..." } }.
alter table public.deck_items add column if not exists custom_sources jsonb not null default '{}';

create or replace function public.custom_sources_valid(sources jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(sources) = 'object' and pg_column_size(sources) < 20000 and not exists (
    select 1 from jsonb_each(sources) as field(key, value)
    where jsonb_typeof(field.value) <> 'object'
      or char_length(coalesce(field.value ->> 'label', '')) not between 1 and 200
      or char_length(coalesce(field.value ->> 'url', '')) > 500
      or coalesce(field.value ->> 'url', '') !~ '^https://[^[:space:]]+$'
  );
$$;

alter table public.deck_items drop constraint if exists deck_items_custom_sources_check;
alter table public.deck_items add constraint deck_items_custom_sources_check check (public.custom_sources_valid(custom_sources));
-- Le lien avec la voiture : possédée, essayée ou rêvée.
alter table public.deck_items add column if not exists status text;
alter table public.deck_items drop constraint if exists deck_items_status_check;
alter table public.deck_items add constraint deck_items_status_check check (status is null or status in ('owned', 'driven', 'dream'));
alter table public.deck_items drop constraint if exists deck_items_main_photo_check;
alter table public.deck_items add constraint deck_items_main_photo_check
  check (main_photo is null
    or main_photo ~ '^photos/[a-z0-9-]+/[0-9]+\.(jpg|png|webp)$'
    or main_photo ~ '^[0-9a-f-]{36}/[a-z0-9-]+\.jpg$'
    or main_photo ~ '^https://(upload|thumb)\.wikimedia\.org/[^[:space:]]+$');

-- Photos libres de Wikimedia Commons choisies par la personne, avec auteur et licence.
alter table public.deck_items add column if not exists free_photos jsonb not null default '[]';

create or replace function public.free_photos_valid(photos jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 5 and not exists (
    select 1 from jsonb_array_elements(photos) as photo
    where jsonb_typeof(photo) <> 'object'
      or coalesce(photo ->> 'file', '') !~ '^https://(upload|thumb)\.wikimedia\.org/[^[:space:]]+$'
      or coalesce(photo ->> 'thumb', '') !~ '^https://(upload|thumb)\.wikimedia\.org/[^[:space:]]+$'
      or coalesce(photo ->> 'source_url', '') !~ '^https://commons\.wikimedia\.org/[^[:space:]]+$'
      or char_length(coalesce(photo ->> 'author', '')) not between 1 and 300
      or char_length(coalesce(photo ->> 'license', '')) not between 1 and 100
      or char_length(photo::text) > 2000
  );
$$;

alter table public.deck_items drop constraint if exists deck_items_free_photos_check;
alter table public.deck_items add constraint deck_items_free_photos_check check (public.free_photos_valid(free_photos));

-- Wikimedia peut servir ses vignettes depuis plusieurs sous-domaines.
alter table public.deck_items drop constraint if exists deck_items_thumb_check;
alter table public.deck_items add constraint deck_items_thumb_check
  check (thumb is null or thumb ~ '^https://[a-z]+\.wikimedia\.org/');

-- L'avatar est un identifiant choisi dans la liste du site, jamais une image envoyée.
alter table public.profiles add column if not exists avatar text;
alter table public.profiles drop constraint if exists profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check
  check (avatar is null or avatar ~ '^(emoji|marque|perso):[a-z0-9-]{1,30}$');

-- Chacun peut masquer sa collection : les autres comptes connectés ne la voient plus.
alter table public.profiles add column if not exists shared boolean not null default true;

-- Le profil se crée tout seul avec le compte, toujours en simple membre.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, lower(split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, username)
select id, lower(split_part(email, '@', 1)) from auth.users
on conflict (id) do nothing;

-- Lit le rôle sans repasser par les règles de la table, pour éviter une boucle.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

-- Le rôle des autres n'est lisible que par l'administrateur.
create or replace function public.account_roles()
returns table (id uuid, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.role from public.profiles p where public.is_admin();
$$;

revoke all on function public.account_roles() from public, anon;
grant execute on function public.account_roles() to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.deck_items enable row level security;

revoke all on public.profiles from anon, authenticated;
revoke all on public.deck_items from anon, authenticated;
-- Le rôle n'est pas lisible directement, et seuls l'avatar et le partage sont modifiables.
grant select (id, username, avatar, shared) on public.profiles to authenticated;
grant update (avatar, shared) on public.profiles to authenticated;
grant select, insert, delete on public.deck_items to authenticated;
grant update (main_photo, custom_photos, hidden_photos, notes, custom_specs, custom_sources, custom_summary, status, free_photos) on public.deck_items to authenticated;

drop policy if exists "profil lisible par soi ou l'admin" on public.profiles;
drop policy if exists "profil lisible si partagé" on public.profiles;
create policy "profil lisible si partagé" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or shared or (select public.is_admin()));

drop policy if exists "avatar modifiable par soi" on public.profiles;
create policy "avatar modifiable par soi" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "collection lisible par soi ou l'admin" on public.deck_items;
drop policy if exists "collection lisible si partagée" on public.deck_items;
create policy "collection lisible si partagée" on public.deck_items
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = deck_items.user_id and p.shared)
  );

drop policy if exists "ajout dans sa collection" on public.deck_items;
create policy "ajout dans sa collection" on public.deck_items
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "modification de sa collection" on public.deck_items;
create policy "modification de sa collection" on public.deck_items
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "retrait de sa collection" on public.deck_items;
create policy "retrait de sa collection" on public.deck_items
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Stockage privé des photos : lisibles avec les mêmes droits que la collection.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('user-photos', 'user-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

drop policy if exists "carpocket photos lecture" on storage.objects;
create policy "carpocket photos lecture" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'user-photos' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_admin())
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1] and p.shared
      )
    )
  );

drop policy if exists "carpocket photos ajout" on storage.objects;
create policy "carpocket photos ajout" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'user-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "carpocket photos suppression" on storage.objects;
create policy "carpocket photos suppression" on storage.objects
  for delete to authenticated
  using (bucket_id = 'user-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Commentaires et réactions sur la voiture d'une collection : mêmes droits de lecture qu'elle.
create table if not exists public.car_comments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  title text not null,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  author_name text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  foreign key (owner_id, title) references public.deck_items (user_id, title) on delete cascade on update cascade
);
create index if not exists car_comments_item on public.car_comments (owner_id, title, created_at);

create table if not exists public.car_reactions (
  owner_id uuid not null,
  title text not null,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('like', 'want')),
  created_at timestamptz not null default now(),
  primary key (owner_id, title, user_id, kind),
  foreign key (owner_id, title) references public.deck_items (user_id, title) on delete cascade on update cascade
);

-- L'auteur et la date ne viennent jamais du navigateur.
create or replace function public.car_comment_author()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.author_id := auth.uid();
  new.created_at := now();
  new.author_name := coalesce((select username from public.profiles where id = auth.uid()), '');
  return new;
end;
$$;
revoke all on function public.car_comment_author() from public, anon, authenticated;
drop trigger if exists car_comment_author on public.car_comments;
create trigger car_comment_author before insert on public.car_comments
  for each row execute function public.car_comment_author();

alter table public.car_comments enable row level security;
alter table public.car_reactions enable row level security;
revoke all on public.car_comments from anon, authenticated;
revoke all on public.car_reactions from anon, authenticated;
grant select, delete on public.car_comments to authenticated;
grant insert (owner_id, title, body) on public.car_comments to authenticated;
grant update (title) on public.car_comments to authenticated;
grant select, delete on public.car_reactions to authenticated;
grant insert (owner_id, title, kind) on public.car_reactions to authenticated;
grant update (title) on public.car_reactions to authenticated;

drop policy if exists "commentaires lisibles avec la collection" on public.car_comments;
create policy "commentaires lisibles avec la collection" on public.car_comments
  for select to authenticated using (
    owner_id = (select auth.uid()) or (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = car_comments.owner_id and p.shared)
  );
drop policy if exists "commenter une collection visible" on public.car_comments;
create policy "commenter une collection visible" on public.car_comments
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    or exists (select 1 from public.profiles p where p.id = car_comments.owner_id and p.shared)
  );
drop policy if exists "retirer son commentaire ou ceux de sa collection" on public.car_comments;
create policy "retirer son commentaire ou ceux de sa collection" on public.car_comments
  for delete to authenticated using (
    author_id = (select auth.uid()) or owner_id = (select auth.uid()) or (select public.is_admin())
  );
drop policy if exists "suivre le changement de version" on public.car_comments;
create policy "suivre le changement de version" on public.car_comments
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists "réactions lisibles avec la collection" on public.car_reactions;
create policy "réactions lisibles avec la collection" on public.car_reactions
  for select to authenticated using (
    owner_id = (select auth.uid()) or (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = car_reactions.owner_id and p.shared)
  );
drop policy if exists "réagir à une collection visible" on public.car_reactions;
create policy "réagir à une collection visible" on public.car_reactions
  for insert to authenticated with check (
    user_id = (select auth.uid()) and owner_id <> (select auth.uid())
    and exists (select 1 from public.profiles p where p.id = car_reactions.owner_id and p.shared)
  );
drop policy if exists "retirer sa réaction" on public.car_reactions;
create policy "retirer sa réaction" on public.car_reactions
  for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists "suivre le changement de version" on public.car_reactions;
create policy "suivre le changement de version" on public.car_reactions
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Ce qu'un compte a déjà vu, commun à tous ses appareils et lisible par lui seul.
create table if not exists public.user_state (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  comments_seen_at timestamptz not null default now()
);
alter table public.user_state enable row level security;
revoke all on public.user_state from anon, authenticated;
grant select on public.user_state to authenticated;
grant insert (user_id, comments_seen_at), update (user_id, comments_seen_at) on public.user_state to authenticated;
drop policy if exists "son propre état" on public.user_state;
create policy "son propre état" on public.user_state
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Dossiers personnalisés d'une collection : une voiture est rangée dans un seul dossier, ou aucun.
create table if not exists public.deck_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);
create unique index if not exists deck_folders_name on public.deck_folders (user_id, lower(btrim(name)));

alter table public.deck_items add column if not exists folder_id uuid;
alter table public.deck_items drop constraint if exists deck_items_folder_fkey;
-- La clé inclut le compte : on ne peut pas ranger une voiture dans le dossier d'un autre.
alter table public.deck_items add constraint deck_items_folder_fkey
  foreign key (user_id, folder_id) references public.deck_folders (user_id, id) on delete set null (folder_id);

alter table public.deck_folders enable row level security;
revoke all on public.deck_folders from anon, authenticated;
grant select, delete on public.deck_folders to authenticated;
grant insert (name), update (name) on public.deck_folders to authenticated;
grant update (main_photo, custom_photos, hidden_photos, notes, custom_specs, custom_sources, custom_summary, status, free_photos, folder_id) on public.deck_items to authenticated;

drop policy if exists "dossiers lisibles avec la collection" on public.deck_folders;
create policy "dossiers lisibles avec la collection" on public.deck_folders
  for select to authenticated using (
    user_id = (select auth.uid()) or (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = deck_folders.user_id and p.shared)
  );
drop policy if exists "créer ses dossiers" on public.deck_folders;
create policy "créer ses dossiers" on public.deck_folders
  for insert to authenticated with check (user_id = (select auth.uid()));

-- La limite passe par un déclencheur : compter dans la règle d'accès la ferait boucler sur elle-même.
create or replace function public.deck_folders_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.deck_folders where user_id = new.user_id) >= 50 then
    raise exception '50 dossiers au maximum';
  end if;
  return new;
end;
$$;
revoke all on function public.deck_folders_limit() from public, anon, authenticated;
drop trigger if exists deck_folders_limit on public.deck_folders;
create trigger deck_folders_limit before insert on public.deck_folders
  for each row execute function public.deck_folders_limit();
drop policy if exists "renommer ses dossiers" on public.deck_folders;
create policy "renommer ses dossiers" on public.deck_folders
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "supprimer ses dossiers" on public.deck_folders;
create policy "supprimer ses dossiers" on public.deck_folders
  for delete to authenticated using (user_id = (select auth.uid()));

-- Date des modifications d'une collection : posée par la base, vide quand il n'en reste aucune.
alter table public.deck_items add column if not exists custom_updated_at timestamptz;
create or replace function public.deck_items_custom_date()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (new.notes, new.custom_summary, new.custom_specs, new.custom_sources, new.custom_photos, new.hidden_photos, new.free_photos, new.main_photo)
      is distinct from (old.notes, old.custom_summary, old.custom_specs, old.custom_sources, old.custom_photos, old.hidden_photos, old.free_photos, old.main_photo) then
      new.custom_updated_at := now();
    else
      new.custom_updated_at := old.custom_updated_at;
    end if;
  elsif new.custom_updated_at > now() then
    -- Changer de version recopie la ligne et garde sa date, jamais une date à venir.
    new.custom_updated_at := now();
  end if;
  if new.notes = '' and new.custom_summary = '' and new.custom_specs = '{}' and new.custom_sources = '{}'
    and cardinality(new.custom_photos) = 0 and cardinality(new.hidden_photos) = 0
    and new.free_photos = '[]' and new.main_photo is null then
    new.custom_updated_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.deck_items_custom_date() from public, anon, authenticated;
drop trigger if exists deck_items_custom_date on public.deck_items;
create trigger deck_items_custom_date before insert or update on public.deck_items
  for each row execute function public.deck_items_custom_date();

-- Boosters : tirés par le serveur seul. Une personne lit les siens, sans pouvoir les écrire.
alter table public.profiles add column if not exists booster_enabled boolean not null default false;
create table if not exists public.boosters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  titles text[] not null check (cardinality(titles) = 3),
  seen_again text[] not null default '{}',
  drawn_at timestamptz not null default now(),
  opened_at timestamptz
);
create index if not exists boosters_user on public.boosters (user_id, drawn_at desc);
-- Un seul booster en attente par personne, même si deux tirages partent en même temps.
-- Les boosters gagnés aux jeux (earned) n'entrent pas dans cette règle : ils attendent à côté de celui de la semaine.
alter table public.boosters add column if not exists earned boolean not null default false;
alter table public.boosters add column if not exists earned_day date;
alter table public.boosters add column if not exists earned_slot smallint check (earned_slot between 1 and 2);
drop index if exists public.boosters_one_waiting;
create unique index boosters_one_waiting on public.boosters (user_id) where opened_at is null and not earned;
-- 2 boosters gagnés par jour (heure de Paris) au plus : deux places par jour, la base refuse une troisième.
create unique index if not exists boosters_earned_per_day on public.boosters (user_id, earned_day, earned_slot) where earned;
alter table public.boosters drop constraint if exists boosters_earned_complete;
alter table public.boosters add constraint boosters_earned_complete check (not earned or (earned_day is not null and earned_slot is not null));
alter table public.boosters enable row level security;
revoke all on public.boosters from anon, authenticated;
grant select on public.boosters to authenticated;
drop policy if exists "boosters lisibles par leur destinataire" on public.boosters;
create policy "boosters lisibles par leur destinataire" on public.boosters
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Signalements d'une fiche : l'auteur et la date viennent de la base, seul l'admin les traite.
create table if not exists public.sheet_reports (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists sheet_reports_open on public.sheet_reports (created_at desc) where resolved_at is null;
alter table public.sheet_reports enable row level security;
revoke all on public.sheet_reports from anon, authenticated;
grant select on public.sheet_reports to authenticated;
grant insert (title, message) on public.sheet_reports to authenticated;
grant update (resolved_at) on public.sheet_reports to authenticated;
drop policy if exists "signalements lisibles par l'admin ou leur auteur" on public.sheet_reports;
create policy "signalements lisibles par l'admin ou leur auteur" on public.sheet_reports
  for select to authenticated using (author_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "signaler une fiche" on public.sheet_reports;
create policy "signaler une fiche" on public.sheet_reports
  for insert to authenticated with check (author_id = (select auth.uid()));
drop policy if exists "traiter un signalement" on public.sheet_reports;
create policy "traiter un signalement" on public.sheet_reports
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Pièces des jeux : tenues par le serveur seul. Une partie est ouverte par « game-start » et close
-- une seule fois par « game-finish », qui plafonne le gain selon le jeu, la durée et la journée.
create table if not exists public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  coins integer not null default 0 check (coins >= 0),
  updated_at timestamptz not null default now()
);
alter table public.wallets enable row level security;
revoke all on public.wallets from anon, authenticated;
grant select on public.wallets to authenticated;
drop policy if exists "pièces lisibles par leur titulaire" on public.wallets;
create policy "pièces lisibles par leur titulaire" on public.wallets
  for select to authenticated using (user_id = (select auth.uid()));
create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  game text not null check (game in ('drag', 'sprint', 'daily', 'battle', 'higher', 'chrono', 'guess')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  coins integer not null default 0 check (coins >= 0)
);
create index if not exists game_sessions_user on public.game_sessions (user_id, started_at desc);
alter table public.game_sessions enable row level security;
revoke all on public.game_sessions from anon, authenticated;
-- Ajoute ou retire des pièces d'un coup ; renvoie null si le solde ne suffit pas. Réservé au serveur.
create or replace function public.wallet_add(p_user uuid, p_delta integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare balance integer;
begin
  insert into public.wallets (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.wallets set coins = coins + p_delta, updated_at = now()
    where user_id = p_user and coins + p_delta >= 0 returning coins into balance;
  return balance;
end $$;
revoke execute on function public.wallet_add(uuid, integer) from public, anon, authenticated;
grant execute on function public.wallet_add(uuid, integer) to service_role;

-- Ajouts au deck : 2 voitures par jour (heure de Paris), notées dans deck_additions.
-- Les voitures sorties d'un booster ne comptent pas, et une voiture déjà ajoutée le jour même non plus.
create table if not exists public.deck_additions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  added_on date not null,
  title text not null,
  primary key (user_id, added_on, title)
);
alter table public.deck_additions enable row level security;
revoke all on public.deck_additions from anon, authenticated;
grant select on public.deck_additions to authenticated;
drop policy if exists "ajouts lisibles par leur auteur" on public.deck_additions;
create policy "ajouts lisibles par leur auteur" on public.deck_additions
  for select to authenticated using (user_id = (select auth.uid()));
create or replace function public.deck_items_daily_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Europe/Paris')::date;
begin
  if exists (select 1 from public.boosters b where b.user_id = new.user_id and new.title = any (b.titles)) then return new; end if;
  -- Deux ajouts simultanés ne doivent pas passer tous les deux sous la limite.
  perform pg_advisory_xact_lock(hashtext('deck_additions:' || new.user_id::text));
  if exists (select 1 from public.deck_additions a where a.user_id = new.user_id and a.added_on = today and a.title = new.title) then return new; end if;
  if (select count(*) from public.deck_additions a where a.user_id = new.user_id and a.added_on = today) >= 2 then
    raise exception 'Tu as déjà ajouté 2 voitures aujourd''hui.' using hint = 'daily-car-limit';
  end if;
  insert into public.deck_additions (user_id, added_on, title) values (new.user_id, today, new.title);
  return new;
end $$;
revoke execute on function public.deck_items_daily_limit() from public, anon, authenticated;
drop trigger if exists deck_items_daily_limit on public.deck_items;
create trigger deck_items_daily_limit before insert on public.deck_items
  for each row execute function public.deck_items_daily_limit();

-- Classements entre amis : un meilleur résultat par compte et par épreuve, écrit par le serveur seul
-- à la clôture d'une partie (game-finish). Lisible comme une collection : par soi, l'admin, ou si partagée.
create table if not exists public.game_records (
  user_id uuid not null references public.profiles (id) on delete cascade,
  board text not null check (board in ('drag', 'sprint', 'higher', 'chrono', 'battle', 'guess')),
  best numeric not null check (best >= 0),
  car text check (car is null or car ~ '^[a-z0-9-]{1,120}$'),
  achieved_at timestamptz not null default now(),
  primary key (user_id, board)
);
alter table public.game_records enable row level security;
revoke all on public.game_records from anon, authenticated;
grant select on public.game_records to authenticated;
drop policy if exists "records lisibles si partagés" on public.game_records;
create policy "records lisibles si partagés" on public.game_records
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = game_records.user_id and p.shared)
  );
-- Garde le meilleur : le plus petit temps en course, le plus grand score ailleurs ; la bataille additionne les victoires.
create or replace function public.game_record(p_user uuid, p_board text, p_value numeric, p_car text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare kept numeric;
begin
  insert into public.game_records (user_id, board, best, car) values (p_user, p_board, p_value, p_car)
  on conflict (user_id, board) do update set
    best = case when p_board = 'battle' then public.game_records.best + excluded.best else excluded.best end,
    car = case when p_board = 'battle' then null else excluded.car end,
    achieved_at = now()
  where p_board = 'battle'
    or (p_board in ('drag', 'sprint') and excluded.best < public.game_records.best)
    or (p_board in ('higher', 'chrono', 'guess') and excluded.best > public.game_records.best);
  select best into kept from public.game_records where user_id = p_user and board = p_board;
  return kept;
end $$;
revoke execute on function public.game_record(uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.game_record(uuid, text, numeric, text) to service_role;
-- Taille des collections visibles, pour le classement des collections (les règles de deck_items s'appliquent).
create or replace view public.collection_sizes with (security_invoker = true) as
  select user_id, count(*)::integer as cars from public.deck_items group by user_id;
revoke all on public.collection_sizes from anon;
grant select on public.collection_sizes to authenticated;

-- « Devine la voiture » remplace la bataille : les bases déjà créées acceptent la nouvelle épreuve.
alter table public.game_sessions drop constraint if exists game_sessions_game_check;
alter table public.game_sessions add constraint game_sessions_game_check check (game in ('drag', 'sprint', 'daily', 'battle', 'higher', 'chrono', 'guess'));
alter table public.game_records drop constraint if exists game_records_board_check;
alter table public.game_records add constraint game_records_board_check check (board in ('drag', 'sprint', 'higher', 'chrono', 'battle', 'guess'));

-- Série de jours : revenir chaque jour (heure de Paris) rapporte un bonus de pièces,
-- 10 par jour de série jusqu'à 50, compté dans le plafond quotidien des jeux.
-- Écrit par le serveur seul via streak_claim, lisible par son titulaire.
create table if not exists public.streaks (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  last_day date,
  length integer not null default 0,
  bonus integer not null default 0
);
alter table public.streaks enable row level security;
revoke all on public.streaks from anon, authenticated;
grant select on public.streaks to authenticated;
drop policy if exists "série lisible par son titulaire" on public.streaks;
create policy "série lisible par son titulaire" on public.streaks
  for select to authenticated using (user_id = (select auth.uid()));
create or replace function public.streak_claim(p_user uuid, p_daily integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Paris')::date;
  midnight timestamptz := today::timestamp at time zone 'Europe/Paris';
  s public.streaks;
  len integer;
  gain integer;
  earned integer;
begin
  insert into public.streaks (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into s from public.streaks where user_id = p_user for update;
  if s.last_day = today then
    return jsonb_build_object('length', s.length, 'bonus', 0, 'today_bonus', s.bonus, 'claimed', false);
  end if;
  len := case when s.last_day = today - 1 then s.length + 1 else 1 end;
  select coalesce(sum(coins), 0) into earned from public.game_sessions
    where user_id = p_user and finished_at >= midnight;
  gain := greatest(0, least(10 * len, 50, p_daily - earned));
  update public.streaks set last_day = today, length = len, bonus = gain where user_id = p_user;
  if gain > 0 then perform public.wallet_add(p_user, gain); end if;
  return jsonb_build_object('length', len, 'bonus', gain, 'today_bonus', gain, 'claimed', true);
end $$;
revoke execute on function public.streak_claim(uuid, integer) from public, anon, authenticated;
grant execute on function public.streak_claim(uuid, integer) to service_role;

-- Booster de série : tous les 7 jours de série, le serveur offre un booster, en place 3 du jour
-- (les places 1 et 2 restent celles des boosters gagnés aux jeux).
alter table public.boosters drop constraint if exists boosters_earned_slot_check;
alter table public.boosters add constraint boosters_earned_slot_check check (earned_slot between 1 and 3);

-- Boutique : le booster remarquable (900 pièces), 1 par semaine du lundi au dimanche (heure de Paris),
-- en place 4 du jour ; earned_week porte le lundi de la semaine et l'index unique refuse un second achat.
alter table public.boosters add column if not exists earned_week date;
alter table public.boosters drop constraint if exists boosters_earned_slot_check;
alter table public.boosters add constraint boosters_earned_slot_check check (earned_slot between 1 and 4);
create unique index if not exists boosters_rare_per_week on public.boosters (user_id, earned_week) where earned_slot = 4;

-- ===== Inscription ouverte, amis et parrainage =====
-- Une collection n'est visible que par ses amis (et l'admin). Un ami se demande par son identifiant
-- et s'accepte ; le parrainage crée l'amitié tout seul.
create table if not exists public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;
drop policy if exists "amitiés lisibles par les deux" on public.friendships;
create policy "amitiés lisibles par les deux" on public.friendships
  for select to authenticated
  using (requester = (select auth.uid()) or addressee = (select auth.uid()) or (select public.is_admin()));

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f where f.status = 'accepted'
    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
-- Lire la collection de quelqu'un : soi, l'admin, ou un ami dont la collection est partagée.
create or replace function public.can_see(owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select owner = auth.uid() or public.is_admin() or (
    exists (select 1 from public.profiles p where p.id = owner and p.shared) and public.are_friends(owner, auth.uid()));
$$;
-- Voir le profil (nom, avatar) : soi, l'admin, ou toute personne liée par une amitié ou une demande.
create or replace function public.knows(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select other = auth.uid() or public.is_admin() or exists (select 1 from public.friendships f
    where (f.requester = other and f.addressee = auth.uid()) or (f.requester = auth.uid() and f.addressee = other));
$$;
revoke all on function public.are_friends(uuid, uuid) from public, anon;
revoke all on function public.can_see(uuid) from public, anon;
revoke all on function public.knows(uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.can_see(uuid) to authenticated;
grant execute on function public.knows(uuid) to authenticated;

drop policy if exists "profil lisible si partagé" on public.profiles;
drop policy if exists "profil lisible par ses amis" on public.profiles;
create policy "profil lisible par ses amis" on public.profiles
  for select to authenticated using ((select public.knows(id)));

drop policy if exists "collection lisible si partagée" on public.deck_items;
drop policy if exists "collection lisible par ses amis" on public.deck_items;
create policy "collection lisible par ses amis" on public.deck_items
  for select to authenticated using ((select public.can_see(user_id)));

drop policy if exists "carpocket photos lecture" on storage.objects;
create policy "carpocket photos lecture" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'user-photos' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_admin())
      or exists (select 1 from public.profiles p where p.id::text = (storage.foldername(name))[1] and public.can_see(p.id))
    )
  );

drop policy if exists "commentaires lisibles avec la collection" on public.car_comments;
create policy "commentaires lisibles avec la collection" on public.car_comments
  for select to authenticated using ((select public.can_see(owner_id)));
drop policy if exists "commenter une collection visible" on public.car_comments;
create policy "commenter une collection visible" on public.car_comments
  for insert to authenticated with check ((select public.can_see(owner_id)));

drop policy if exists "réactions lisibles avec la collection" on public.car_reactions;
create policy "réactions lisibles avec la collection" on public.car_reactions
  for select to authenticated using ((select public.can_see(owner_id)));
drop policy if exists "réagir à une collection visible" on public.car_reactions;
create policy "réagir à une collection visible" on public.car_reactions
  for insert to authenticated with check (
    user_id = (select auth.uid()) and owner_id <> (select auth.uid()) and (select public.can_see(owner_id))
  );

drop policy if exists "dossiers lisibles avec la collection" on public.deck_folders;
create policy "dossiers lisibles avec la collection" on public.deck_folders
  for select to authenticated using ((select public.can_see(user_id)));

drop policy if exists "records lisibles si partagés" on public.game_records;
drop policy if exists "records lisibles par ses amis" on public.game_records;
create policy "records lisibles par ses amis" on public.game_records
  for select to authenticated using ((select public.can_see(user_id)));

-- Demandes d'amis : par l'identifiant, acceptées par l'autre. Une demande croisée vaut acceptation.
create or replace function public.friend_request(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); target uuid; existing public.friendships;
begin
  if me is null then raise exception 'Connexion requise.'; end if;
  select id into target from public.profiles where username = lower(btrim(p_username)) and role <> 'admin';
  if target is null then raise exception 'Aucun compte ne porte cet identifiant.' using hint = 'friend-unknown'; end if;
  if target = me then raise exception 'C''est ton propre identifiant.' using hint = 'friend-self'; end if;
  select * into existing from public.friendships
    where (requester = me and addressee = target) or (requester = target and addressee = me);
  if found then
    if existing.status = 'pending' and existing.requester = target then
      update public.friendships set status = 'accepted' where requester = target and addressee = me;
      return 'accepted';
    end if;
    return existing.status;
  end if;
  if (select count(*) from public.friendships where requester = me and status = 'pending') >= 30 then
    raise exception 'Trop de demandes en attente.';
  end if;
  insert into public.friendships (requester, addressee) values (me, target);
  return 'pending';
end $$;
create or replace function public.friend_accept(p_requester uuid) returns void
language sql security definer set search_path = '' as $$
  update public.friendships set status = 'accepted' where requester = p_requester and addressee = auth.uid();
$$;
create or replace function public.friend_remove(p_other uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friendships
  where (requester = auth.uid() and addressee = p_other) or (requester = p_other and addressee = auth.uid());
$$;
revoke all on function public.friend_request(text) from public, anon;
revoke all on function public.friend_accept(uuid) from public, anon;
revoke all on function public.friend_remove(uuid) from public, anon;
grant execute on function public.friend_request(text) to authenticated;
grant execute on function public.friend_accept(uuid) to authenticated;
grant execute on function public.friend_remove(uuid) to authenticated;

-- Parrainage : le filleul désigne son parrain dans les 2 jours qui suivent son inscription.
-- Ils deviennent amis ; à 3 jours de série du filleul, le serveur offre un booster à chacun, une fois.
alter table public.profiles add column if not exists referred_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column if not exists referral_rewarded boolean not null default false;
alter table public.profiles add column if not exists needs_username boolean not null default false;
grant select (id, username, avatar, shared, referred_by, needs_username) on public.profiles to authenticated;

create or replace function public.set_referrer(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare me public.profiles; sponsor uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'Connexion requise.'; end if;
  if me.referred_by is not null then return 'already'; end if;
  if me.created_at < now() - interval '2 days' then return 'too-late'; end if;
  select id into sponsor from public.profiles where username = lower(btrim(p_username)) and role <> 'admin';
  if sponsor is null or sponsor = me.id then return 'unknown'; end if;
  update public.profiles set referred_by = sponsor where id = me.id;
  delete from public.friendships
    where (requester = me.id and addressee = sponsor) or (requester = sponsor and addressee = me.id);
  insert into public.friendships (requester, addressee, status) values (sponsor, me.id, 'accepted');
  return 'ok';
end $$;
revoke all on function public.set_referrer(text) from public, anon;
grant execute on function public.set_referrer(text) to authenticated;

-- Le serveur prend la récompense une seule fois et apprend qui est le parrain.
create or replace function public.referral_take(p_user uuid) returns uuid
language sql security definer set search_path = '' as $$
  update public.profiles set referral_rewarded = true
  where id = p_user and referred_by is not null and not referral_rewarded
  returning referred_by;
$$;
revoke all on function public.referral_take(uuid) from public, anon, authenticated;
grant execute on function public.referral_take(uuid) to service_role;

-- Un compte Google reçoit un identifiant provisoire : il le choisit une fois, à sa première visite.
create or replace function public.set_username(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare wanted text := lower(btrim(p_username));
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and needs_username) then
    raise exception 'Ton identifiant est déjà choisi.';
  end if;
  if wanted !~ '^[a-z0-9_-]{2,30}$' then
    raise exception '2 à 30 lettres minuscules, chiffres, - ou _.' using hint = 'username-invalid';
  end if;
  if exists (select 1 from public.profiles where username = wanted and id <> auth.uid()) then
    raise exception 'Cet identifiant est déjà pris.' using hint = 'username-taken';
  end if;
  update public.profiles set username = wanted, needs_username = false where id = auth.uid();
  return wanted;
end $$;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- Le profil se crée avec le compte : identifiant tiré de l'adresse, boosters ouverts d'emblée.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare local_account boolean := coalesce(new.email, '') like '%@users.carpocket.example';
  base text; candidate text; n integer := 0;
begin
  if local_account then
    candidate := lower(split_part(new.email, '@', 1));
  else
    base := left(regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9_-]', '', 'g'), 24);
    if char_length(base) < 2 then base := 'pilote'; end if;
    candidate := base;
    while exists (select 1 from public.profiles where username = candidate) loop
      n := n + 1;
      candidate := base || n::text;
    end loop;
  end if;
  insert into public.profiles (id, username, booster_enabled, needs_username)
  values (new.id, candidate, true, not local_account)
  on conflict (id) do nothing;
  return new;
end $$;

-- Garde-fou : un compte à mot de passe ne se crée que par le serveur (inscription du site ou admin).
-- Google et les autres fournisseurs passent ; une inscription par e-mail lancée hors du site est refusée.
create or replace function public.guard_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'email'
     and coalesce(new.raw_app_meta_data ->> 'carpocket', '') <> 'ok' then
    raise exception 'Inscription fermée hors du site.';
  end if;
  return new;
end $$;
revoke all on function public.guard_new_user() from public, anon, authenticated;
drop trigger if exists guard_new_user on auth.users;
create trigger guard_new_user before insert on auth.users
  for each row execute function public.guard_new_user();

-- Booster offert (parrainage) : place 5, sans limite par jour.
alter table public.boosters drop constraint if exists boosters_earned_slot_check;
alter table public.boosters add constraint boosters_earned_slot_check check (earned_slot between 1 and 5);
drop index if exists public.boosters_earned_per_day;
create unique index boosters_earned_per_day on public.boosters (user_id, earned_day, earned_slot) where earned and earned_slot <= 4;

-- Inscriptions : quelques essais par adresse et par heure, le serveur seul les note.
create table if not exists public.signup_attempts (
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_attempts_recent on public.signup_attempts (ip_hash, created_at desc);
alter table public.signup_attempts enable row level security;
revoke all on public.signup_attempts from anon, authenticated;
