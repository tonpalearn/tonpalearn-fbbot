/**
 * รายละเอียดคอร์สเริ่มต้น 2 ชม. / 4 ชม. + ต่อยอดสร้างเว็บ/แอป (ต้นสั่ง 9 ธ.ค. 69)
 *
 * ที่มาเนื้อหา (ห้ามแต่งเพิ่ม):
 *  - AI Basic:   AI Course/Course/01_AI_Basic/01_หลักสูตร_AI_Basic.md (4 Module · 120 นาที)
 *  - AI Agentic: ข้อความที่ต้นตอบลูกค้าเองใน Messenger (📋 หลักสูตร AI Agentic TPL-02 · ชม. 1–4)
 *  - Web/App Builder: MASTER.yaml คอร์ส 08 / 09 + ไฟล์หลักสูตรในโฟลเดอร์เดียวกัน
 *  - ราคา: TIER_PRICES (สำเนาของ MASTER) — ห้ามพิมพ์ตัวเลขราคาเองในไฟล์นี้
 */
import { TIER_PRICES, courseById } from "./courses";

const baht = (n: number) => n.toLocaleString("en-US");

function priceLine(id: string): string {
  const c = courseById(id);
  const p = c ? TIER_PRICES[c.tier] : null;
  if (!p) return "💰 ราคาตามขอบเขตงาน";
  return `💰 Online ${baht(p.online)} · Onsite ${baht(p.onsite)} · ท่านต่อไป ${baht(p.nextPerson)} บาท`;
}

function onlinePrice(id: string): string {
  const c = courseById(id);
  const p = c ? TIER_PRICES[c.tier] : null;
  return p ? `Online ${baht(p.online)} บาท` : "ราคาตามขอบเขตงาน";
}

export const AI_BASIC_DETAIL = [
  "📗 AI Basic · 2 ชม.",
  "\"จาก 0 ถึง AI ที่ใช้ได้จริง\" เหมาะกับคนที่เพิ่งเริ่ม ไม่ต้องมีพื้นฐาน",
  "• เข้าใจ AI แบบใช้งานจริง และรู้ว่า ChatGPT / Gemini / Claude ควรใช้ตัวไหนทำอะไร",
  "• ติดตั้งและตั้งค่า Claude ให้รู้จักตัวเรา ไม่ต้องอธิบายใหม่ทุกครั้ง",
  "• หลักเขียน Prompt ที่ได้ผล แล้วลองกับงานจริงของตัวเองในคลาส",
  "✅ ได้กลับไป: Claude ที่ตั้งค่าพร้อมใช้ + Prompt Template สำหรับงานตัวเอง",
].join("\n");

export const AI_AGENTIC_DETAIL = [
  "📘 AI Agentic · 4 ชม.",
  "\"จาก AI User สู่ AI Builder\" เหมาะกับคนที่อยากให้ AI ทำงานแทนได้จริง",
  "• ชม. 1 เข้าใจ AI ทั่วไป vs AI Agentic · เปลี่ยนจากสั่งทีละคำ เป็นมอบหมายงานทั้งชิ้น",
  "• ชม. 2 ตั้งค่า Agent ให้รู้จักงานเรา + เชื่อม Gmail · Calendar · Google Drive/Sheets",
  "• ชม. 3 สร้าง Skill จากงานที่ทำซ้ำบ่อย ให้เหลือคำสั่งเดียว",
  "• ชม. 4 Workshop งานจริง 1 ชิ้น + ตั้งให้ Agent ทำงานเองตามเวลา",
  "✅ ได้กลับไป: Agent ส่วนตัว + Skill จากงานจริง + งานอัตโนมัติ 1 อย่าง",
].join("\n");

/** ต่อยอดสร้างเว็บ/แอป — คำ "ต่อยอดเรียน Claude Code" ตามที่ต้นสั่ง */
export function buildTieIn(): string {
  return [
    "และหากต้องการพัฒนา Website หรือ Application ของตัวเอง สามารถต่อยอดเรียน Claude Code ได้เลยครับ ไม่ต้องเขียนโค้ดเป็น",
    `• Web Builder 4 ชม. สร้างเว็บไซต์ของตัวเอง ขึ้นออนไลน์ได้จริงพร้อมโดเมน (${onlinePrice("08")})`,
    `• App Builder 4 ชม. ต่อยอดจากเว็บเป็นแอป มีระบบ Login และเก็บข้อมูลลูกค้าได้ (${onlinePrice("09")})`,
  ].join("\n");
}

/** ข้อความรายละเอียดคอร์สเริ่มต้น แยก 3 ข้อความ (2 ชม. · 4 ชม. · ต่อยอดเว็บ/แอป) */
export function starterCourseDetailParts(): string[] {
  return [
    `รายละเอียด 2 คอร์สเริ่มต้นครับ\n\n${AI_BASIC_DETAIL}\n${priceLine("01")}`,
    `${AI_AGENTIC_DETAIL}\n${priceLine("02")}`,
    buildTieIn(),
  ];
}
