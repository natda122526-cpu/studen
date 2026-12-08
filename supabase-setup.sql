-- ฐานข้อมูลสำหรับข้อมูลสาธิตเท่านั้น: ห้ามเก็บข้อมูลนักเรียนจริงในตัวอย่างนี้
create table if not exists public.student_attendance_demo (
  id integer primary key check (id = 1),
  students jsonb not null default '[]'::jsonb,
  attendance jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.student_attendance_demo enable row level security;
grant usage on schema public to anon;

drop policy if exists "demo state readable by anyone" on public.student_attendance_demo;
create policy "demo state readable by anyone"
  on public.student_attendance_demo for select to anon using (true);

drop policy if exists "demo state writable by anyone" on public.student_attendance_demo;
create policy "demo state writable by anyone"
  on public.student_attendance_demo for all to anon using (true) with check (true);

grant select, insert, update, delete on public.student_attendance_demo to anon;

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
