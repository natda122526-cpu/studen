-- Public, fictional-data demo setup.
-- Do not use this policy with real student records.
create table if not exists public.student_attendance_demo (
  id integer primary key check (id = 1),
  students jsonb not null default '[]'::jsonb,
  attendance jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.student_attendance_demo enable row level security;

drop policy if exists "demo state readable by anyone" on public.student_attendance_demo;
drop policy if exists "demo state writable by anyone" on public.student_attendance_demo;
drop policy if exists "student state for approved users" on public.student_attendance_demo;

grant usage on schema public to anon;
grant select, insert, update, delete on public.student_attendance_demo to anon, authenticated;

create policy "demo state readable by anyone"
  on public.student_attendance_demo for select to anon, authenticated using (true);

create policy "demo state writable by anyone"
  on public.student_attendance_demo for all to anon, authenticated using (true) with check (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'student_attendance_demo'
  ) then
    alter publication supabase_realtime add table public.student_attendance_demo;
  end if;
end $$;
