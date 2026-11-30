-- =====================================================================
-- NexusBoard NexusBoard - MemFire Cloud / Supabase 一键初始化 SQL
-- 说明：在 MemFire 控制台 -> SQL 编辑器 中粘贴并执行整段脚本即可
-- =====================================================================

-- 1. 创建核心看板数据表（带乐观锁 version）
create table if not exists public.board_store (
  key text primary key,
  data jsonb not null default '[]'::jsonb,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- 2. 初始化 projects 与 todos 两条记录（若已存在则跳过）
insert into public.board_store (key, data, version)
values
  ('projects', '[]'::jsonb, 1),
  ('todos', '[]'::jsonb, 1)
on conflict (key) do nothing;

-- 3. 开启行级安全策略（RLS）：匿名请求完全拒绝，仅已登录团队成员可读写
alter table public.board_store enable row level security;

drop policy if exists "authenticated_can_read_board_store" on public.board_store;
create policy "authenticated_can_read_board_store"
  on public.board_store
  for select
  to authenticated
  using (true);

drop policy if exists "authenticated_can_insert_board_store" on public.board_store;
create policy "authenticated_can_insert_board_store"
  on public.board_store
  for insert
  to authenticated
  with check (true);

drop policy if exists "authenticated_can_update_board_store" on public.board_store;
create policy "authenticated_can_update_board_store"
  on public.board_store
  for update
  to authenticated
  using (true)
  with check (true);

-- 4. 创建私有图片存储桶（Private：未登录匿名请求完全拒绝，仅已登录用户可签发限时预览链接及上传）
insert into storage.buckets (id, name, public)
values ('project-images', 'project-images', false)
on conflict (id) do update set public = false;

drop policy if exists "public_read_project_images" on storage.objects;
drop policy if exists "authenticated_read_project_images" on storage.objects;
create policy "authenticated_read_project_images"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'project-images');

drop policy if exists "authenticated_upload_project_images" on storage.objects;
create policy "authenticated_upload_project_images"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'project-images');

drop policy if exists "authenticated_update_project_images" on storage.objects;
create policy "authenticated_update_project_images"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'project-images')
  with check (bucket_id = 'project-images');
