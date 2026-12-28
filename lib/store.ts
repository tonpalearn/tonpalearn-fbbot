/**
 * ชั้นติดต่อฐานข้อมูล — โค้ดส่วนอื่นไม่ควรเรียก supabase ตรง ๆ
 */
import { db } from "./supabase";
import type { Rule } from "./matching";

export type ConversationState =
  | "bot_active"
  | "collecting_lead"
  | "awaiting_human"
  | "human_active"
  | "closed";

export interface Conversation {
  id: string;
  page_id: string;
  contact_id: string;
  state: ConversationState;
  lead_step: string | null;
  lead_draft: Record<string, unknown>;
  last_user_message_at: string | null;
}

/** ถ้างานเดิมค้างสถานะ processing นานเกินเท่านี้ ถือว่าเครื่องเดิมตายไปแล้ว ให้ลองใหม่ได้ */
const STALE_CLAIM_MS = 2 * 60 * 1000;

/**
 * กันประมวลผล event ซ้ำ — คืน false ถ้าเคยรับ key นี้แล้ว
 * ข้อยกเว้น: ถ้าครั้งก่อนค้างอยู่ที่ processing เกิน 2 นาที (เช่นฟังก์ชันถูกตัดจบกลางทาง)
 * ให้ยอมรับรอบใหม่ ไม่งั้นข้อความนั้นจะหายถาวรทั้งที่ Facebook ยิงซ้ำมาให้แล้ว
 */
/**
 * ล็อกห้องแชท (page:psid) ให้ประมวลผลทีละข้อความ — ตัวที่มาทีหลังรอ
 * รอเกิน maxWaitMs แล้วยังไม่ได้ = ทำต่อเลย (ตอบช้า/ซ้อนดีกว่าไม่ตอบ) · คืน holder ไว้ปลดล็อก หรือ null ถ้าไม่ได้ล็อก
 */
export async function lockConversation(key: string, maxWaitMs = 20_000, ttlSeconds = 45): Promise<string | null> {
  const holder = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const start = Date.now();
  for (;;) {
    const { data, error } = await db().rpc("try_lock_conversation", {
      p_key: key,
      p_holder: holder,
      p_ttl_seconds: ttlSeconds,
    });
    if (error) {
      console.error(`[lock] ล็อกห้องไม่ได้ ทำต่อแบบไม่ล็อก: ${error.message}`);
      return null;
    }
    if (data === true) return holder;
    if (Date.now() - start >= maxWaitMs) {
      console.error(`[lock] รอห้อง ${key} เกิน ${maxWaitMs}ms ทำต่อแบบไม่ล็อก`);
      return null;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

export async function unlockConversation(key: string, holder: string | null): Promise<void> {
  if (!holder) return;
  const { error } = await db().rpc("unlock_conversation", { p_key: key, p_holder: holder });
  if (error) console.error(`[lock] ปลดล็อกไม่สำเร็จ (หมดอายุเอง): ${error.message}`);
}

export async function claimEvent(eventKey: string): Promise<boolean> {
  const { error } = await db().from("webhook_events").insert({ event_key: eventKey });
  if (!error) return true;
  if (error.code !== "23505") throw error;

  const { data } = await db()
    .from("webhook_events")
    .select("status,received_at")
    .eq("event_key", eventKey)
    .maybeSingle();

  if (!data || data.status !== "processing") return false;

  const age = Date.now() - new Date(data.received_at as string).getTime();
  if (!Number.isFinite(age) || age < STALE_CLAIM_MS) return false;

  await db()
    .from("webhook_events")
    .update({ received_at: new Date().toISOString(), error_note: "รอบก่อนค้าง จึงลองใหม่" })
    .eq("event_key", eventKey);
  return true;
}

export async function markEventDone(eventKey: string, errorNote?: string): Promise<void> {
  await db()
    .from("webhook_events")
    .update({ status: errorNote ? "error" : "done", error_note: errorNote ?? null })
    .eq("event_key", eventKey);
}

export async function upsertContact(params: {
  pageId: string;
  psid: string;
  firstName?: string;
  lastName?: string;
  profilePic?: string;
}): Promise<string> {
  const { data, error } = await db()
    .from("contacts")
    .upsert(
      {
        page_id: params.pageId,
        psid: params.psid,
        // ไม่ส่งช่องที่ไม่รู้ค่า — upsert จะได้ไม่ล้างชื่อ/รูปที่เก็บไว้แล้วให้เป็นค่าว่าง (บั๊กเดิม: ชื่อหายทุกข้อความ)
        ...(params.firstName !== undefined ? { first_name: params.firstName } : {}),
        ...(params.lastName !== undefined ? { last_name: params.lastName } : {}),
        ...(params.profilePic !== undefined ? { profile_pic: params.profilePic } : {}),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "page_id,psid" },
    )
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

export async function getOrCreateConversation(
  pageId: string,
  contactId: string,
): Promise<Conversation> {
  const existing = await db()
    .from("conversations")
    .select("id,page_id,contact_id,state,lead_step,lead_draft,last_user_message_at")
    .eq("contact_id", contactId)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data as Conversation;

  const created = await db()
    .from("conversations")
    .insert({ page_id: pageId, contact_id: contactId })
    .select("id,page_id,contact_id,state,lead_step,lead_draft,last_user_message_at")
    .single();
  if (created.error) throw created.error;
  return created.data as Conversation;
}

export async function updateConversation(
  id: string,
  patch: Partial<{
    state: ConversationState;
    lead_step: string | null;
    lead_draft: Record<string, unknown>;
    last_user_message_at: string;
    last_bot_message_at: string;
    unread_for_admin: boolean;
    /** migration 0004 */
    followup_sent_at: string | null;
    followup_variant: string | null;
    followup_draft: string | null;
    followup_draft_at: string | null;
  }>,
): Promise<void> {
  const { error } = await db()
    .from("conversations")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function getContactName(contactId: string): Promise<string | null> {
  const { data } = await db().from("contacts").select("first_name,last_name").eq("id", contactId).maybeSingle();
  const r = (data ?? {}) as { first_name?: string | null; last_name?: string | null };
  return `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || null;
}

/** ชื่อ/รูปของผู้ทัก — ดึงจาก Facebook เมื่อยังไม่มี หรือรูปเก่าเกิน 3 วัน (ลิงก์รูปของ Facebook หมดอายุ) */
export async function ensureProfile(
  contactId: string,
  fetchProfile: () => Promise<{ first_name?: string; last_name?: string; profile_pic?: string }>,
): Promise<{ name: string | null; pic: string | null }> {
  const { data } = await db()
    .from("contacts")
    .select("first_name,last_name,profile_pic,profile_fetched_at")
    .eq("id", contactId)
    .maybeSingle();
  const row = (data ?? {}) as {
    first_name?: string | null;
    last_name?: string | null;
    profile_pic?: string | null;
    profile_fetched_at?: string | null;
  };
  const nameOf = (f?: string | null, l?: string | null) => `${f ?? ""} ${l ?? ""}`.trim() || null;
  const fetchedAt = row.profile_fetched_at ? new Date(row.profile_fetched_at).getTime() : 0;
  const fresh = Date.now() - fetchedAt < 3 * 24 * 3600_000;
  if (row.first_name && fresh) return { name: nameOf(row.first_name, row.last_name), pic: row.profile_pic ?? null };
  // ลองใหม่ไม่บ่อยกว่าชั่วโมงละครั้ง ถ้าครั้งก่อนไม่ได้อะไรเลย
  if (!row.first_name && Date.now() - fetchedAt < 3600_000) return { name: null, pic: null };

  const p = await fetchProfile().catch(() => ({}) as { first_name?: string; last_name?: string; profile_pic?: string });
  const patch: Record<string, unknown> = { profile_fetched_at: new Date().toISOString() };
  if (p.first_name) patch.first_name = p.first_name;
  if (p.last_name) patch.last_name = p.last_name;
  if (p.profile_pic) patch.profile_pic = p.profile_pic;
  await db().from("contacts").update(patch).eq("id", contactId);
  return {
    name: nameOf(p.first_name ?? row.first_name, p.last_name ?? row.last_name),
    pic: p.profile_pic ?? row.profile_pic ?? null,
  };
}

export async function saveMessage(params: {
  conversationId: string;
  pageId: string;
  mid?: string | null;
  direction: "in" | "out";
  sender: "user" | "bot" | "admin" | "system";
  content?: string | null;
  attachments?: unknown;
  answerSource?: string | null;
  confidence?: number | null;
}): Promise<void> {
  const { error } = await db()
    .from("messages")
    .insert({
      conversation_id: params.conversationId,
      page_id: params.pageId,
      mid: params.mid ?? null,
      direction: params.direction,
      sender: params.sender,
      content: params.content ?? null,
      attachments: params.attachments ?? null,
      answer_source: params.answerSource ?? null,
      confidence: params.confidence ?? null,
    });
  // ข้อความซ้ำ (mid เดิม) ไม่ถือเป็นข้อผิดพลาด
  if (error && error.code !== "23505") throw error;
}

/** ข้อความลูกค้า 2 อันล่าสุด (ใหม่สุดก่อน) — ใช้จับการกดปุ่มซ้ำรัว ๆ */
export async function recentUserMessages(
  conversationId: string,
): Promise<{ content: string; created_at: string }[]> {
  const { data, error } = await db()
    .from("messages")
    .select("content,created_at")
    .eq("conversation_id", conversationId)
    .eq("direction", "in")
    .eq("sender", "user")
    .order("created_at", { ascending: false })
    .limit(2);
  if (error) throw error;
  return (data ?? []).map((m) => ({ content: String(m.content ?? ""), created_at: String(m.created_at) }));
}

export async function getHistory(
  conversationId: string,
  turns: number,
): Promise<{ role: "user" | "assistant"; content: string }[]> {
  const { data, error } = await db()
    .from("messages")
    .select("direction,content")
    .eq("conversation_id", conversationId)
    // ข้อความจากระบบ (เช่น สรุปผู้สนใจที่มีเบอร์ลูกค้า) เป็นของแอดมิน ห้ามหลุดเข้าโมเดล
    .neq("sender", "system")
    .not("content", "is", null)
    .order("created_at", { ascending: false })
    .limit(turns);
  if (error) throw error;

  const raw = (data ?? []).reverse().map((m) => ({
    role: (m.direction === "in" ? "user" : "assistant") as "user" | "assistant",
    content: String(m.content ?? "").trim(),
  }));

  return normalizeHistory(raw);
}

/**
 * จัดประวัติให้อยู่ในรูปที่โมเดลรับได้ ไม่งั้นจะโดนปฏิเสธทั้งคำขอ
 * (`lib/ai.ts` จะแปลง role `assistant` เป็น `model` ให้ตรงกับที่ Gemini ใช้อีกที)
 *  1. ทิ้งข้อความว่าง (เช่น postback ที่ไม่มีข้อความ)
 *  2. ยุบข้อความฝั่งเดียวกันที่ติดกันให้เป็นก้อนเดียว (บทบาทต้องสลับกัน)
 *  3. ตัดหัวทิ้งจนกว่าตัวแรกจะเป็นฝั่งผู้ใช้
 * เขียนเป็นฟังก์ชันแยกเพื่อให้เขียนเทสต์ได้โดยไม่ต้องแตะฐานข้อมูล
 */
export function normalizeHistory(
  items: { role: "user" | "assistant"; content: string }[],
): { role: "user" | "assistant"; content: string }[] {
  const merged: { role: "user" | "assistant"; content: string }[] = [];

  for (const item of items) {
    const content = item.content.trim();
    if (content === "") continue;
    const last = merged[merged.length - 1];
    if (last && last.role === item.role) {
      last.content = `${last.content}\n${content}`;
    } else {
      merged.push({ role: item.role, content });
    }
  }

  while (merged.length > 0 && merged[0].role !== "user") merged.shift();
  return merged;
}

/**
 * สวิตช์เปิด/ปิดบอตทั้งเพจ
 * ถ้ายังไม่มีแถวของเพจนี้ในตาราง ให้ถือว่าเปิด — จะได้ไม่ต้องตั้งค่าอะไรก่อนใช้ครั้งแรก
 */
export async function isBotEnabled(pageId: string): Promise<boolean> {
  const { data, error } = await db()
    .from("fb_pages")
    .select("bot_enabled")
    .eq("page_id", pageId)
    .maybeSingle();
  if (error || !data) return true;
  return data.bot_enabled !== false;
}

export async function getActiveRules(pageId: string): Promise<Rule[]> {
  const { data, error } = await db()
    .from("rules")
    .select("id,name,match_type,pattern,action,reply_text,quick_replies,priority")
    .eq("page_id", pageId)
    .eq("is_active", true)
    .order("priority", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Rule[];
}

export async function searchFaq(
  pageId: string,
  query: string,
  limit = 3,
): Promise<{ id: string; question: string; answer: string; score: number }[]> {
  const { data, error } = await db().rpc("search_faq", {
    p_page_id: pageId,
    p_query: query,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as { id: string; question: string; answer: string; score: number }[];
}

export async function searchKb(
  pageId: string,
  query: string,
  limit = 5,
): Promise<{ id: string; title: string; content: string; score: number }[]> {
  const { data, error } = await db().rpc("search_kb", {
    p_page_id: pageId,
    p_query: query,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as { id: string; title: string; content: string; score: number }[];
}

export async function getSetting(key: string, fallback: string): Promise<string> {
  const { data, error } = await db().from("settings").select("value").eq("key", key).maybeSingle();
  if (error || !data) return fallback;
  const v = data.value as { text?: string };
  return typeof v?.text === "string" && v.text.trim() !== "" ? v.text : fallback;
}

export async function saveLead(params: {
  pageId: string;
  conversationId: string;
  contactId: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  interest?: string | null;
  leadType: "individual" | "corporate";
  consentAt?: string | null;
  note?: string | null;
  /** ช่องด้านล่างมีเฉพาะหลังรัน migration 0003 — ส่งเฉพาะโฟลว์คัดลูกค้าจากแอด */
  source?: string;
  segment?: string;
  lineId?: string | null;
  qualification?: Record<string, unknown>;
}): Promise<void> {
  const row: Record<string, unknown> = {
    page_id: params.pageId,
    conversation_id: params.conversationId,
    contact_id: params.contactId,
    name: params.name ?? null,
    phone: params.phone ?? null,
    email: params.email ?? null,
    interest: params.interest ?? null,
    lead_type: params.leadType,
    consent_at: params.consentAt ?? null,
  };
  if (params.note !== undefined) row.note = params.note;
  if (params.source !== undefined) row.source = params.source;
  if (params.segment !== undefined) row.segment = params.segment;
  if (params.lineId !== undefined) row.line_id = params.lineId;
  if (params.qualification !== undefined) row.qualification = params.qualification;
  const { error } = await db().from("leads").insert(row);
  if (error) throw error;
}

export async function logHandoff(
  conversationId: string,
  action: "pass" | "take" | "auto_release",
  reason: string,
  actor: "bot" | "admin",
): Promise<void> {
  await db()
    .from("handoff_events")
    .insert({ conversation_id: conversationId, action, reason, actor });
}

export async function logUsage(params: {
  pageId: string;
  conversationId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}): Promise<void> {
  await db().from("usage_log").insert({
    page_id: params.pageId,
    conversation_id: params.conversationId,
    model: params.model,
    input_tokens: params.inputTokens,
    output_tokens: params.outputTokens,
    latency_ms: params.latencyMs,
  });
}

/** เที่ยงคืนของ "วันนี้" ตามเวลาไทย — ไม่ใช่ตามเขตเวลาของเซิร์ฟเวอร์ (Vercel รันเป็น UTC) */
export function startOfThaiDay(now = new Date()): Date {
  const bangkokOffsetMs = 7 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + bangkokOffsetMs);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - bangkokOffsetMs);
}

/**
 * นับจำนวนครั้งที่เรียกโมเดลวันนี้ — ใช้คุมเพดานค่าใช้จ่าย
 * ถ้าอ่านไม่ได้ ให้ถือว่า "เต็มเพดาน" ไว้ก่อน (fail-closed)
 * เพราะเพดานที่หายไปเงียบ ๆ ตอนฐานข้อมูลสะดุด อันตรายกว่าการโยนหาคนเกินจำเป็น
 */
/** นับเฉพาะ Gemini · Claude มีเพดานแยก (countClaudeCallsToday) ไม่ให้ร่างโหมดทดลองกินโควตาบอตหลัก */
export async function countAiCallsToday(pageId: string): Promise<number> {
  const { count, error } = await db()
    .from("usage_log")
    .select("id", { count: "exact", head: true })
    .eq("page_id", pageId)
    .not("model", "ilike", "claude%")
    .gte("created_at", startOfThaiDay().toISOString());
  if (error) return Number.MAX_SAFE_INTEGER;
  return count ?? 0;
}

export async function countClaudeCallsToday(pageId: string): Promise<number> {
  const { count, error } = await db()
    .from("usage_log")
    .select("id", { count: "exact", head: true })
    .eq("page_id", pageId)
    .ilike("model", "claude%")
    .gte("created_at", startOfThaiDay().toISOString());
  if (error) return Number.MAX_SAFE_INTEGER;
  return count ?? 0;
}

/** ห้องนี้มี lead แล้วหรือยัง (กันบันทึกซ้ำ/แจ้ง LINE ซ้ำ) */
export async function hasLead(conversationId: string): Promise<boolean> {
  const { count, error } = await db()
    .from("leads")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conversationId);
  if (error) return false;
  return (count ?? 0) > 0;
}

export async function bumpHit(table: "rules" | "faq_entries", id: string): Promise<void> {
  await db().rpc("increment_hit", { p_table: table, p_id: id }).then(
    () => undefined,
    async () => {
      // ถ้ายังไม่มีฟังก์ชัน increment_hit ก็ข้ามไป ไม่ให้กระทบการตอบลูกค้า
    },
  );
}

/** แชทของห้องเรียงเก่า→ใหม่ สำหรับสมอง Claude · ไม่เอาข้อความระบบ (สรุปที่มีเบอร์ลูกค้า) */
export async function getChatLines(
  conversationId: string,
  limit: number,
): Promise<{ from: "customer" | "shop"; text: string }[]> {
  const { data, error } = await db()
    .from("messages")
    .select("sender,content")
    .eq("conversation_id", conversationId)
    .neq("sender", "system")
    .not("content", "is", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? [])
    .reverse()
    .filter((m) => typeof m.content === "string" && m.content.trim() !== "")
    .map((m) => ({ from: m.sender === "user" ? ("customer" as const) : ("shop" as const), text: m.content as string }));
}

/** ร่างของ Claude ในโหมดทดลองเงียบ (migration 0008) */
export async function saveAiDraft(p: {
  conversationId: string;
  customerText: string;
  scriptReply: string;
  aiAction?: string;
  aiMessages?: string[];
  aiBasis?: string;
  aiBlocked?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}): Promise<void> {
  const { error } = await db().from("ai_drafts").insert({
    conversation_id: p.conversationId,
    customer_text: p.customerText,
    script_reply: p.scriptReply,
    ai_action: p.aiAction ?? null,
    ai_messages: p.aiMessages ?? null,
    ai_basis: p.aiBasis ?? null,
    ai_blocked: p.aiBlocked ?? null,
    input_tokens: p.inputTokens ?? null,
    output_tokens: p.outputTokens ?? null,
    error: p.error ?? null,
  });
  if (error) throw error;
}
