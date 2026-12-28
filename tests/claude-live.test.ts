/** สมอง Claude โหมด live: ส่งต่อ/บันทึก lead/จบโฟลว์ (แก้ตาม code review 28 ธ.ค. 69) */
import { describe, it, expect, beforeEach, vi } from "vitest";

const calls = { saveLead: 0, notify: 0, finish: [] as string[], patches: [] as Record<string, unknown>[] };
let decision: unknown;
let leadExists = false;
vi.mock("@/lib/store", () => ({
  saveLead: vi.fn(async () => void calls.saveLead++),
  hasLead: vi.fn(async () => leadExists),
  updateConversation: vi.fn(async (_id: string, p: Record<string, unknown>) => void calls.patches.push(p)),
}));
vi.mock("@/lib/notify", () => ({ notifyOwner: vi.fn(async () => void calls.notify++), handoffAlert: () => "alert" }));
vi.mock("@/lib/qualifier-flow", () => ({
  finishQualifier: vi.fn(async (_c: unknown, _x: unknown, _d: unknown, reason: string) => (calls.finish.push(reason), { kind: "handoff", text: "x", reason, summary: "s" })),
}));
vi.mock("@/lib/claude/brain", () => ({ decide: vi.fn(async () => decision) }));

const { claudeLive } = await import("@/lib/claude/live");
const draft = (extra = {}) => ({ flow: "qualifier", segment: "big", fields: {}, pending: "task", ...extra });
const convo = (lead_draft: Record<string, unknown> = {}) =>
  ({ id: "c1", page_id: "P1", contact_id: "u1", state: lead_draft.flow ? "collecting_lead" : "bot_active", lead_step: null, lead_draft }) as never;
const ok = (action: string, basis: string, messages = ["ครับ"]) => ({ ok: true, reply: { action, basis, messages }, model: "m", input: 1, output: 1, ms: 1 });

beforeEach(() => {
  calls.saveLead = 0; calls.notify = 0; calls.finish = []; calls.patches = []; leadExists = false;
});

describe("claudeLive", () => {
  it("ตอบ → ส่งตามร่าง · ติด aiLive ในร่างคัดลูกค้า", async () => {
    decision = ok("reply", "learn", ["a", "b"]);
    const r = await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "อยากเรียน", null);
    expect(r).toEqual({ kind: "multi", parts: [{ text: "a" }, { text: "b" }], source: "claude:learn" });
    expect(calls.patches[0].lead_draft).toMatchObject({ aiLive: true });
  });
  it("ลูกค้าบอกไม่สนใจ → จบโฟลว์ ไม่ให้ข้อความตามลูกค้าส่งต่อ", async () => {
    decision = ok("reply", "not_interested");
    await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "ไม่สนใจครับ", null);
    expect(calls.patches[0]).toEqual({ state: "bot_active", lead_step: null, lead_draft: {} });
  });
  it("ให้เบอร์ + ส่งต่อในโฟลว์ → finishQualifier บันทึกเอง ไม่บันทึกซ้ำ", async () => {
    decision = ok("handoff", "ask_human");
    await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "0812345678", null);
    expect(calls.saveLead).toBe(0);
    expect(calls.finish).toHaveLength(1);
  });
  it("ให้เบอร์ระหว่างคุย → บันทึก + แจ้งครั้งเดียว · มี lead แล้วไม่ซ้ำ", async () => {
    decision = ok("reply", "ask_time");
    await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "0812345678", null);
    expect([calls.saveLead, calls.notify]).toEqual([1, 1]);
    leadExists = true;
    await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "0812345678", null);
    expect([calls.saveLead, calls.notify]).toEqual([1, 1]);
  });
  it("Claude ใช้ไม่ได้ · ห้องที่ Claude เคยตอบ → ส่งต่อต้น · ห้องที่ยังไม่เคย → คืน null ใช้บทเดิม", async () => {
    decision = { ok: false, error: "timeout" };
    expect(await claudeLive(convo(draft()), { contactId: "u1", psid: "p" }, "x", null)).toBeNull();
    const r = await claudeLive(convo(draft({ aiLive: true })), { contactId: "u1", psid: "p" }, "x", null);
    expect(r).toMatchObject({ kind: "handoff" });
    expect(calls.finish[0]).toContain("timeout");
  });
});
