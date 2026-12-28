/**
 * โหมด live: Claude ตอบลูกค้าเอง · คืน null = ใช้บทเดิมแทน (Claude พัง/ถึงเพดาน/ไม่มีคำตอบ)
 * - ตอบ → ส่งตามที่ Claude ร่าง (ผ่านตัวตรวจตัวเลขแล้ว) · ติดป้าย aiLive ในร่างคัดลูกค้า ให้ข้อความตามลูกค้าใช้แบบกลาง
 * - ส่งต่อคน → อยู่ในโฟลว์คัดลูกค้า = finishQualifier (บันทึก lead + สรุปเข้า LINE) · นอกโฟลว์ = handoff ปกติ
 * - ลูกค้าให้เบอร์/LINE/อีเมลในข้อความนี้ → บันทึก lead + แจ้งต้นทาง LINE
 */
import type { BotAction } from "../brain";
import * as store from "../store";
import type { Conversation } from "../store";
import { notifyOwner, handoffAlert } from "../notify";
import { contactToString, extractContact, isQualDraft } from "../qualifier";
import { finishQualifier, type QualCtx } from "../qualifier-flow";
import { decide } from "./brain";

const DEFAULT_HANDOFF_TEXT = "เดี๋ยวผมเข้ามาคุยต่อในแชทนี้ครับ";

export async function claudeLive(convo: Conversation, ctx: QualCtx, text: string, profileName: string | null): Promise<BotAction | null> {
  const draft = isQualDraft(convo.lead_draft) ? convo.lead_draft : null;
  const d = await decide(convo.page_id, convo.id);
  if (!d.ok) {
    console.error(`[claude] ใช้บทเดิมแทน: ${d.error}`);
    // Claude คุยห้องนี้มาแล้ว → ขั้นในร่างของบทเดิมไม่ตรงแชทจริง ส่งต่อต้นดีกว่าถามซ้ำ
    if (draft?.aiLive) return finishQualifier(convo, ctx, draft, `Claude ใช้ไม่ได้ (${d.error})`, [{ text: DEFAULT_HANDOFF_TEXT }]);
    return null;
  }
  const r = d.reply;
  const reason = `Claude: ${r.basis}${r.blocked ? ` (${r.blocked})` : ""}`;

  const contact = extractContact(text);
  const contactStr = contactToString(contact);
  // ส่งต่อในโฟลว์คัดลูกค้า → finishQualifier บันทึก lead + แจ้ง LINE เอง · ห้องที่มี lead แล้วไม่บันทึก/แจ้งซ้ำ
  const finishing = r.action === "handoff" && Boolean(draft);
  if (contactStr && !finishing && !(await store.hasLead(convo.id))) {
    try {
      await store.saveLead({
        pageId: convo.page_id,
        conversationId: convo.id,
        contactId: ctx.contactId,
        name: profileName,
        phone: contact.phone,
        email: contact.email,
        lineId: contact.line,
        interest: draft?.fields.task ?? null,
        leadType: "corporate",
        consentAt: new Date().toISOString(),
        note: "Claude: ลูกค้าให้ช่องทางติดต่อในแชท",
        source: "claude",
        segment: draft?.segment,
      });
      if (r.action !== "handoff") await notifyOwner(handoffAlert(profileName, `ลูกค้าให้ช่องทางติดต่อ: ${contactStr}`, convo.id));
    } catch (err) {
      console.error(`[claude] บันทึกช่องทางติดต่อไม่สำเร็จ: ${(err as Error).message}`);
    }
  }

  if (r.action === "handoff") {
    const parts = r.messages.map((t) => ({ text: t }));
    if (draft) return finishQualifier(convo, ctx, { ...draft, ...(contactStr ? { fields: { ...draft.fields, contact: contactStr } } : {}) }, reason, parts);
    return { kind: "handoff", text: r.messages.join("\n"), reason };
  }
  if (r.basis === "not_interested") {
    // ลูกค้าบอกไม่สนใจ → จบโฟลว์ ไม่ให้ข้อความตามลูกค้าส่งไปอีก
    await store.updateConversation(convo.id, { state: "bot_active", lead_step: null, lead_draft: {} });
  } else if (draft && !draft.aiLive) {
    await store.updateConversation(convo.id, { lead_draft: { ...convo.lead_draft, aiLive: true } });
  }
  return { kind: "multi", parts: r.messages.map((t) => ({ text: t })), source: `claude:${r.basis}` };
}
