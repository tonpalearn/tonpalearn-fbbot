/**
 * สมอง Claude (ยกแนวคิดจาก angybot · ต้นสั่ง 28 ธ.ค. 69)
 * Claude อ่านแชทล่าสุด 30 ข้อความ + บทพูด TONPALEARN (lib/claude/tonpalearn.ts) แล้วเสนอคำตอบหรือส่งต่อคน
 * โค้ดคุมอีกชั้น: ตัวเลขต้องมีในข้อมูล · ข้อส่งต่อคนใช้คำที่อนุมัติแล้ว · พังเมื่อไร = กลับไปใช้บทเดิม
 *
 * โหมด (ตั้งค่า settings.ai_brain_mode):
 * - off    ไม่เรียก Claude
 * - shadow (ค่าเริ่มต้น) ลูกค้าได้คำตอบจากบทเดิม · Claude ร่างเก็บไว้ในตาราง ai_drafts ให้ต้นเทียบ
 * - live   Claude ตอบลูกค้าเอง ยกเว้นข้อความแรกที่กดปุ่มจากแอด (ใช้บทเดิม)
 */
import Anthropic from "@anthropic-ai/sdk";
import * as store from "../store";
import { draftReply, type ChatLine, type Reply } from "./reply";
import { TONPALEARN } from "./tonpalearn";

export type AiMode = "off" | "shadow" | "live";

/** ค่าเดียวกับ angybot (lib/engine.ts REPLY_MODEL) · เปลี่ยนได้ด้วย env CLAUDE_REPLY_MODEL */
export const DEFAULT_REPLY_MODEL = "claude-sonnet-5-6";
export const replyModel = () => process.env.CLAUDE_REPLY_MODEL?.trim() || DEFAULT_REPLY_MODEL;

let client: Anthropic | null = null;
function claude(): Anthropic {
  const apiKey = process.env.CHATBOT_CLAUDE_API_KEY?.trim();
  if (!apiKey) throw new Error("ยังไม่ได้ตั้ง CHATBOT_CLAUDE_API_KEY");
  if (!client) client = new Anthropic({ apiKey, authToken: null, maxRetries: 0, timeout: 20_000 }) // ต้องเหลือเวลาให้บทเดิมตอบแทนในฟังก์ชัน 60 วินาที;
  return client;
}

export async function aiMode(): Promise<AiMode> {
  if (!process.env.CHATBOT_CLAUDE_API_KEY?.trim()) return "off";
  const v = (await store.getSetting("ai_brain_mode", "shadow")).trim();
  return v === "live" || v === "off" ? v : "shadow";
}

export type Decision =
  | { ok: true; reply: Reply; model: string; input: number; output: number; ms: number }
  | { ok: false; error: string };

/** เพดาน Claude ต่อวัน แยกจาก Gemini (env CLAUDE_DAILY_CAP ค่าเริ่มต้น 300) */
const claudeCap = () => Number(process.env.CLAUDE_DAILY_CAP) || 300;

/**
 * ให้ Claude อ่านแชทของห้องนี้แล้วตัดสิน · ไม่โยน error ออกไป (คืน ok:false แทน)
 * uptoLastCustomer: ตัดข้อความร้านหลังข้อความลูกค้าล่าสุดทิ้ง (โหมดทดลองเงียบ ร่างหลังบทเดิมส่งไปแล้ว ต้องเทียบจังหวะเดียวกัน)
 */
export async function decide(pageId: string, conversationId: string, opts: { uptoLastCustomer?: boolean } = {}): Promise<Decision> {
  try {
    if ((await store.countClaudeCallsToday(pageId)) >= claudeCap()) return { ok: false, error: "ถึงเพดาน Claude ของวันนี้" };
    let chat: ChatLine[] = await store.getChatLines(conversationId, 30);
    if (opts.uptoLastCustomer) {
      let last = chat.length - 1;
      while (last >= 0 && chat[last].from !== "customer") last--;
      chat = chat.slice(0, last + 1);
    }
    if (!chat.some((c) => c.from === "customer")) return { ok: false, error: "ไม่มีข้อความลูกค้า" };
    const model = replyModel();
    const t0 = Date.now();
    const { reply, usage } = await draftReply(claude(), model, TONPALEARN, chat);
    const ms = Date.now() - t0;
    await store.logUsage({ pageId, conversationId, model, inputTokens: usage.input, outputTokens: usage.output, latencyMs: ms });
    return { ok: true, reply, model, input: usage.input, output: usage.output, ms };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

/** โหมดทดลองเงียบ: เก็บร่างของ Claude ไว้เทียบกับสิ่งที่บทเดิมตอบไป */
export async function recordShadow(params: {
  pageId: string;
  conversationId: string;
  customerText: string;
  scriptReply: string;
}): Promise<void> {
  const d = await decide(params.pageId, params.conversationId, { uptoLastCustomer: true });
  await store.saveAiDraft({
    conversationId: params.conversationId,
    customerText: params.customerText,
    scriptReply: params.scriptReply,
    ...(d.ok
      ? {
          aiAction: d.reply.action,
          aiMessages: d.reply.messages,
          aiBasis: d.reply.basis,
          aiBlocked: d.reply.blocked ?? null,
          inputTokens: d.input,
          outputTokens: d.output,
        }
      : { error: d.error }),
  });
}
