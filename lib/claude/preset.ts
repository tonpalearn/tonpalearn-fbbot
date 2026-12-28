// บทพูดของแบรนด์ 1 ชุดสำหรับสมอง Claude · ยกจาก angybot (~/Desktop/Claude/Multi ChatBot/lib/preset.ts) 28 ธ.ค. 69
// ตัดเรื่องแท็กและจุดส่งต่อเรื่องสุขภาพ (ของคลินิก) ออก
import { z } from "zod";

const line = z.string().trim().min(1).max(2000);
const id = z.string().trim().regex(/^[a-z0-9_]{1,40}$/, "รหัสใช้ได้เฉพาะ a-z 0-9 และ _");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PresetSchema = z
  .object({
    brand: line,
    persona: line,
    style: z.array(line).max(30),
    never: z.array(line).max(30),
    /** until = วันสุดท้ายที่ใช้ได้ (เวลาไทย) */
    facts: z.array(z.object({ id, text: line, until: day.optional() })).max(200),
    playbook: z.array(z.object({ id, when: line, do: line, example: z.string().trim().max(2000).optional() })).max(100),
    handoff: z.array(z.object({ id, when: line, say: line })).max(60),
    handoffDefault: line,
    /** รับคำขอนัดไหม · say = ข้อความหลังลูกค้าบอกวันเวลา */
    booking: z.object({ on: z.boolean(), say: line, services: z.array(line).max(60), branches: z.array(line).max(60) }),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>([...LOCKED.map((h) => h.id), "no_info", "booking_request"]);
    for (const [k, items] of [["facts", p.facts], ["playbook", p.playbook], ["handoff", p.handoff]] as const)
      for (const x of items) {
        if (seen.has(x.id)) ctx.addIssue({ code: "custom", path: [k], message: `รหัส ${x.id} ซ้ำหรือสงวนไว้` });
        seen.add(x.id);
      }
  });

export type Preset = z.infer<typeof PresetSchema>;

/** จุดส่งต่อคนที่ทุกแบรนด์มีเสมอ ลบจากหน้าเว็บไม่ได้ */
export const LOCKED = [
  { id: "sys_human", when: "ลูกค้าขอคุยกับคนหรือแอดมิน" },
  { id: "sys_complaint", when: "ลูกค้าไม่พอใจ ร้องเรียน หรือขอเงินคืน" },
] as const;

export const bangkokDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

/** บทพูดที่ AI เห็นวันนี้: ตัดข้อมูลที่หมดอายุ และเติมจุดส่งต่อที่ลบไม่ได้ */
export function effective(p: Preset, now: number): Preset {
  const today = bangkokDay(now);
  return {
    ...p,
    facts: p.facts.filter((f) => !f.until || f.until >= today),
    handoff: [
      ...p.handoff,
      ...LOCKED.map((h) => ({ ...h, say: p.handoffDefault })),
      ...(p.booking.on ? [{ id: "booking_request", when: "ลูกค้าบอกวันหรือเวลาที่สะดวกนัดแล้ว หรือขอเลื่อนหรือยกเลิกนัด", say: p.booking.say }] : []),
    ],
  };
}
