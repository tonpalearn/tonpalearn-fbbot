-- กันลูกค้ากดปุ่ม/ส่งข้อความซ้อนกันในวินาทีเดียว → Meta ยิง webhook 2 ตัวพร้อมกัน → บอตคิด 2 รอบจากสถานะเดิม (แชทจริง 11 ธ.ค. 69)
-- ล็อกต่อห้อง (page:psid) ตัวที่มาทีหลังรอจนตัวแรกตอบเสร็จ แล้วค่อยอ่านสถานะล่าสุด · ล็อกหมดอายุเองกันค้าง
create table if not exists conversation_locks (
  lock_key     text primary key,
  holder       text not null,
  locked_until timestamptz not null
);
alter table conversation_locks enable row level security;

create or replace function try_lock_conversation(p_key text, p_holder text, p_ttl_seconds int)
returns boolean
language sql
set search_path = public
as $$
  insert into conversation_locks as l (lock_key, holder, locked_until)
  values (p_key, p_holder, now() + make_interval(secs => p_ttl_seconds))
  on conflict (lock_key) do update
    set holder = excluded.holder, locked_until = excluded.locked_until
    where l.locked_until < now()
  returning true;
$$;

create or replace function unlock_conversation(p_key text, p_holder text)
returns void
language sql
set search_path = public
as $$
  delete from conversation_locks where lock_key = p_key and holder = p_holder;
$$;

revoke all on function try_lock_conversation(text, text, int) from public, anon, authenticated;
revoke all on function unlock_conversation(text, text) from public, anon, authenticated;
grant execute on function try_lock_conversation(text, text, int) to service_role;
grant execute on function unlock_conversation(text, text) to service_role;
