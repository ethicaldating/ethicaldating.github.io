-- Run once on an empty Postgres database. Only the API can reach it.
-- The rules about matches live here so that every code path follows them.

create table public.users (
  id         uuid primary key default gen_random_uuid(),
  email      text not null unique check (email = lower(email)),
  created_at timestamptz not null default now()
);

create table public.sessions (
  token_hash text primary key,
  user_id    uuid not null references public.users on delete cascade,
  expires_at timestamptz not null default now() + interval '60 days'
);

create table public.login_codes (
  id         bigint generated always as identity primary key,
  email      text not null,
  ip_hash    text not null,
  code_hash  text not null,
  attempts   int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.login_codes (email);

create table public.profiles (
  user_id     uuid primary key references public.users on delete cascade,
  first_name  text not null check (char_length(first_name) between 1 and 40),
  birthdate   date not null,
  gender      text not null check (gender in ('man', 'woman', 'nonbinary')),
  seeking     text[] not null check (cardinality(seeking) > 0 and seeking <@ array['man', 'woman', 'nonbinary']),
  age_min     int not null check (age_min >= 18),
  age_max     int not null check (age_max >= age_min and age_max <= 120),
  city        text not null check (char_length(city) between 1 and 120),
  lat         float8 not null check (lat between -90 and 90),
  lon         float8 not null check (lon between -180 and 180),
  max_km      int not null check (max_km between 5 and 20100),
  children    text not null check (children in ('want', 'dont_want', 'open')),
  -- interviewing -> review (portrait written) -> ready (portrait approved)
  status      text not null default 'interviewing' check (status in ('interviewing', 'review', 'ready')),
  can_finish  boolean not null default false,
  paused      boolean not null default false,
  held        boolean not null default false, -- kept out of matching until an operator reviews a report
  ready_since timestamptz,
  consented_at timestamptz not null default now()
);

create table public.interview_messages (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null check (char_length(content) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index on public.interview_messages (user_id, id);

create table public.portraits (
  user_id uuid primary key references public.profiles on delete cascade,
  shared  text not null,  -- the only part a match ever sees
  private text not null,  -- used to judge compatibility; visible to its owner
  traits  jsonb not null
);

create table public.matches (
  id         uuid primary key default gen_random_uuid(),
  user_a     uuid not null references public.profiles on delete cascade,
  user_b     uuid not null references public.profiles on delete cascade,
  why        text,
  opener     text,
  created_at timestamptz not null default now(),
  ended_at   timestamptz,
  check (user_a < user_b),
  unique (user_a, user_b) -- nobody is introduced to the same person twice
);
create index on public.matches (user_b);

create table public.messages (
  id         bigint generated always as identity primary key,
  match_id   uuid not null references public.matches on delete cascade,
  sender     uuid not null references public.profiles on delete cascade,
  body       text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.messages (match_id, id);

create table public.reflections (
  match_id   uuid not null references public.matches on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  reason     text not null check (char_length(reason) <= 4000),
  created_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

-- Reports outlive a deleted account, so deleting and rejoining doesn't clear them.
create table public.reports (
  id             bigint generated always as identity primary key,
  reporter       uuid references public.users on delete set null,
  reported_email text not null,
  details        text not null,
  resolved       boolean not null default false,
  created_at     timestamptz not null default now()
);

-- Compatibility scores already worked out, so a matching run can resume.
create table public.pair_scores (
  user_a uuid not null references public.profiles on delete cascade,
  user_b uuid not null references public.profiles on delete cascade,
  score  int not null,
  primary key (user_a, user_b)
);


create function public.age_years(birthdate date) returns int
language sql stable as
$$ select extract(year from pg_catalog.age(current_date, birthdate))::int $$;

create function public.km_between(lat1 float8, lon1 float8, lat2 float8, lon2 float8) returns float8
language sql immutable as $$
  select 12742 * asin(least(1, sqrt(
    sin(radians(lat2 - lat1) / 2) ^ 2
    + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lon2 - lon1) / 2) ^ 2)))
$$;

-- Who may be introduced to someone right now.
create view public.eligible as
select p.*, public.age_years(p.birthdate) as age,
       coalesce((select max(m.created_at) from public.matches m
                 where p.user_id in (m.user_a, m.user_b)), p.ready_since) as waiting_since
from public.profiles p
join public.portraits t using (user_id)
where p.status = 'ready' and not p.paused and not p.held
  and not exists (
    select 1 from public.matches m
    where p.user_id in (m.user_a, m.user_b)
      and (m.ended_at is null
           or m.created_at > now() - interval '6 days'  -- weekly run, with slack for its start time
           or not exists (select 1 from public.reflections r
                          where r.match_id = m.id and r.user_id = p.user_id)));

-- Pairs that satisfy both people's hard requirements.
create function public.candidate_pairs() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('a', a.user_id, 'b', b.user_id, 'score', s.score)), '[]')
  from public.eligible a
  join public.eligible b on a.user_id < b.user_id
  left join public.pair_scores s on s.user_a = a.user_id and s.user_b = b.user_id
  where a.gender = any (b.seeking) and b.gender = any (a.seeking)
    and a.age between b.age_min and b.age_max
    and b.age between a.age_min and a.age_max
    and not (a.children <> b.children and 'open' not in (a.children, b.children))
    and public.km_between(a.lat, a.lon, b.lat, b.lon) <= least(a.max_km, b.max_km)
    and not exists (select 1 from public.matches m where m.user_a = a.user_id and m.user_b = b.user_id)
    and not exists (
      select 1 from public.reports r
      join public.users u on u.email = r.reported_email
      where (r.reporter = a.user_id and u.id = b.user_id) or (r.reporter = b.user_id and u.id = a.user_id))
$$;

create function public.make_match(a uuid, b uuid, p_why text, p_opener text) returns boolean
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(7001); -- two runs can't both match the same person
  if (select count(*) from public.eligible where user_id in (a, b)) <> 2 then return false; end if;
  insert into public.matches (user_a, user_b, why, opener)
  values (least(a, b), greatest(a, b), p_why, p_opener);
  return true;
end $$;

-- ---------- called for the signed-in person, p_me ----------

create function public.save_profile(p_me uuid, p jsonb) returns void
language plpgsql as $$
declare
  me uuid := p_me;
  wants text[] := array(select jsonb_array_elements_text(p -> 'seeking'));
begin
  if exists (select 1 from public.profiles where user_id = me) then
    -- birthdate is fixed after sign-up
    update public.profiles set
      first_name = trim(p ->> 'first_name'), gender = p ->> 'gender', seeking = wants,
      age_min = (p ->> 'age_min')::int, age_max = (p ->> 'age_max')::int,
      city = trim(p ->> 'city'), lat = round((p ->> 'lat')::numeric, 1), lon = round((p ->> 'lon')::numeric, 1),
      max_km = (p ->> 'max_km')::int, children = p ->> 'children'
    where user_id = me;
    return;
  end if;
  if (p ->> 'consent') is distinct from 'true' then raise exception 'Consent is required'; end if;
  if (p ->> 'birthdate') is null or public.age_years((p ->> 'birthdate')::date) < 18 then
    raise exception 'You must be 18 or older';
  end if;
  insert into public.profiles (user_id, first_name, birthdate, gender, seeking, age_min, age_max,
                               city, lat, lon, max_km, children, held)
  values (me, trim(p ->> 'first_name'), (p ->> 'birthdate')::date, p ->> 'gender', wants,
          (p ->> 'age_min')::int, (p ->> 'age_max')::int, trim(p ->> 'city'),
          round((p ->> 'lat')::numeric, 1), round((p ->> 'lon')::numeric, 1),
          (p ->> 'max_km')::int, p ->> 'children',
          exists (select 1 from public.reports r join public.users u on u.email = r.reported_email
                  where u.id = me and not r.resolved));
end $$;

create function public.approve_portrait(p_me uuid) returns void
language sql as $$
  update public.profiles set status = 'ready', ready_since = coalesce(ready_since, now())
  where user_id = p_me and status = 'review'
$$;

create function public.set_paused(p_me uuid, p_paused boolean) returns void
language sql as
$$ update public.profiles set paused = p_paused where user_id = p_me $$;

create function public.send_message(p_me uuid, p_body text) returns void
language plpgsql as $$
begin
  insert into public.messages (match_id, sender, body)
  select id, p_me, trim(p_body) from public.matches
  where p_me in (user_a, user_b) and ended_at is null;
  if not found then raise exception 'This match has ended'; end if;
end $$;

-- Ends the match if it is still open, and records why it didn't work for you.
create function public.reflect(p_me uuid, p_match uuid, p_reason text, p_unsafe boolean) returns void
language plpgsql as $$
declare
  me uuid := p_me;
  m public.matches;
  other uuid;
begin
  select * into m from public.matches where id = p_match and me in (user_a, user_b) for update;
  if not found then raise exception 'No such match'; end if;
  if not p_unsafe and char_length(trim(p_reason)) < 40 then
    raise exception 'Please write a little more about why it didn''t work';
  end if;
  other := case when m.user_a = me then m.user_b else m.user_a end;

  update public.matches set ended_at = coalesce(ended_at, now()) where id = m.id;
  insert into public.reflections (match_id, user_id, reason) values (m.id, me, trim(p_reason));

  if p_unsafe then
    -- Nobody has to explain themselves to leave someone who scared them.
    insert into public.reports (reporter, reported_email, details)
    select me, email, trim(p_reason) from public.users where id = other;
    update public.profiles set held = true where user_id = other;
  else
    insert into public.interview_messages (user_id, role, content)
    values (me, 'user', 'My last match here ended. Why it didn''t work: ' || trim(p_reason));
    update public.profiles set status = 'interviewing', can_finish = false where user_id = me;
  end if;
end $$;

-- Everything the app shows, in one call. Null until the profile exists.
create function public.my_state(p_me uuid) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'profile', to_jsonb(p) - 'held' - 'user_id',
    'portrait', (select jsonb_build_object('shared', t.shared, 'private', t.private)
                 from public.portraits t where t.user_id = p.user_id),
    'interview', (select coalesce(jsonb_agg(jsonb_build_object('role', i.role, 'content', i.content) order by i.id), '[]')
                  from public.interview_messages i where i.user_id = p.user_id),
    'match', (
      select jsonb_build_object(
        'id', m.id, 'ended', m.ended_at is not null, 'why', m.why, 'opener', m.opener,
        'first_name', o.first_name, 'age', public.age_years(o.birthdate), 'city', o.city,
        'about', t.shared,
        'messages', (select coalesce(jsonb_agg(jsonb_build_object('mine', x.sender = p.user_id, 'body', x.body, 'at', x.created_at) order by x.id), '[]')
                     from (select * from public.messages where match_id = m.id order by id desc limit 300) x))
      from public.matches m
      join public.profiles o on o.user_id = case when m.user_a = p.user_id then m.user_b else m.user_a end
      join public.portraits t on t.user_id = o.user_id
      where p.user_id in (m.user_a, m.user_b)
        and not exists (select 1 from public.reflections r where r.match_id = m.id and r.user_id = p.user_id)
      order by m.created_at desc limit 1))
  from public.profiles p where p.user_id = p_me
$$;
