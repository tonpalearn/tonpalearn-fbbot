/** สมอง Claude (ยกจาก angybot 28 ธ.ค. 69) — ตัวตรวจคำตอบ + บทพูด TONPALEARN */
import { describe, it, expect } from "vitest";
import { draftReply, unsupportedNumbers, mask, type ChatLine } from "@/lib/claude/reply";
import { PresetSchema } from "@/lib/claude/preset";
import { TONPALEARN } from "@/lib/claude/tonpalearn";
import { pickFollowup, TALK_DETAIL_TEXT } from "@/lib/followup";
import type { QualDraft } from "@/lib/qualifier";

const NOW = Date.parse("2026-12-28T10:00:00+07:00");
const chat: ChatLine[] = [{ from: "customer", text: "อยากเรียน AI เอง ราคาเท่าไหร่ โทร 0812345678" }];
async function run(out: unknown, stop_reason = "end_turn", talk = chat) {
  if (typeof out === "object") out = { booking: null, ...(out as object) };
  const calls: { messages: unknown }[] = [];
  const create = async (body: { messages: unknown }) => (
    calls.push(body),
    { stop_reason, content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }], usage: { input_tokens: 1, output_tokens: 1 } }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { ...(await draftReply({ messages: { create } } as any, "m", TONPALEARN, talk, NOW)), calls };
}

describe("สมอง Claude: ตัวตรวจคำตอบ", () => {
  it("บทพูด TONPALEARN ผ่านตัวตรวจรูปแบบ", () => {
    expect(PresetSchema.safeParse(TONPALEARN).success).toBe(true);
  });
  it("ราคาที่มีในข้อมูล ตอบได้ · เบอร์ลูกค้าไม่ถูกส่งออกไปหา Claude", async () => {
    const { reply, calls } = await run({ basis: "learn", action: "reply", messages: ["AI Basic 2 ชม. Online 2,500 บาทครับ"] });
    expect(reply).toEqual({ action: "reply", messages: ["AI Basic 2 ชม. Online 2,500 บาทครับ"], basis: "learn" });
    expect(JSON.stringify(calls[0].messages)).not.toContain("0812345678");
  });
  it("ราคาที่แต่งขึ้น = ส่งต่อต้น", async () => {
    const { reply } = await run({ basis: "learn", action: "reply", messages: ["ลดเหลือ 1,990 บาทครับ"] });
    expect(reply.action).toBe("handoff");
    expect(reply.blocked).toMatch(/1990/);
  });
  it("ขอเอกสาร = ส่งต่อด้วยคำต้นเสมอ แม้ Claude จะร่างคำตอบเอง", async () => {
    const { reply } = await run({ basis: "docs", action: "reply", messages: ["ส่งให้เลยครับ"] });
    expect(reply).toEqual({ action: "handoff", messages: ["ยินดีครับ สักครู่ผมทำการส่งเอกสารเบื้องต้นให้นะครับ"], basis: "docs" });
  });
  it("ผิดรูปแบบ / อ้างข้อที่ไม่มี / หยุดก่อนจบ = ส่งต่อต้น", async () => {
    expect((await run("ไม่ใช่ json")).reply.action).toBe("handoff");
    expect((await run({ basis: "xyz", action: "reply", messages: ["ครับ"] })).reply.action).toBe("handoff");
    expect((await run({ basis: "learn", action: "reply", messages: ["ครับ"] }, "max_tokens")).reply.action).toBe("handoff");
  });
  it("เลขที่ลูกค้าพิมพ์เองไม่นับว่าแต่ง · ปิดเบอร์ก่อนส่งออก", () => {
    expect(unsupportedNumbers(["ได้ครับ 3 ท่าน"], TONPALEARN, [{ from: "customer", text: "เรียน 3 คน" }])).toEqual([]);
    expect(mask("โทร 081-234-5678")).toBe("โทร [ตัวเลข]");
  });
});

describe("สมอง Claude: ข้อความตามลูกค้า", () => {
  it("ห้องที่ Claude ตอบแล้ว → ข้อความกลางคำต้น ไม่อิงขั้นที่บทเดิมค้าง", () => {
    const d = { flow: "qualifier", aiLive: true, pending: "task", fields: {} } as unknown as QualDraft;
    expect(pickFollowup(d, [])).toEqual({ variant: "ai_live", parts: [{ text: TALK_DETAIL_TEXT }] });
  });
});
