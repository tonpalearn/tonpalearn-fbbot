-- สมอง Claude โหมดทดลองเงียบ: เก็บร่างของ Claude ไว้เทียบกับคำตอบจากบทเดิม (28 ธ.ค. 69)
create table if not exists public.ai_drafts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_at timestamptz not null default now(),
  customer_text text,
  script_reply text,
  ai_action text,
  ai_messages jsonb,
  ai_basis text,
  ai_blocked text,
  input_tokens int,
  output_tokens int,
  error text
);
create index if not exists ai_drafts_conversation_idx on public.ai_drafts (conversation_id, created_at desc);
alter table public.ai_drafts enable row level security;
-- ไม่มี policy: อ่าน/เขียนได้เฉพาะ service role ฝั่งเซิร์ฟเวอร์
