<p align="center"><img src="docs/agent-doctor.png" width="96" height="96" alt="Agent Doctor"></p>
<h1 align="center">Agent Doctor</h1>
<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <strong>ภาษาไทย</strong></p>

**ตรวจคำสั่งในคู่มือก่อนที่ AI จะทำตามคำแนะนำเก่า** รองรับ Codex, Claude Code, Cursor, Gemini และ GitHub Copilot

## เริ่มใช้งาน

ใช้ Node.js 22 ขึ้นไป เปิดเทอร์มินัลที่โฟลเดอร์รากของโปรเจกต์แล้วรัน

```sh
npx agentfile-doctor .
```

สมมติว่าคุณเปลี่ยนชื่อสคริปต์จาก `test:unit` เป็น `test` ใน `package.json` แต่ยังเขียน `npm run test:unit` ใน `AGENTS.md` ตัวตรวจจะแจ้ง `missing-script` พร้อมไฟล์และบรรทัด ให้แก้คู่มือเป็น `npm test` แล้วตรวจอีกครั้ง

![ตัวอย่างการแก้คำสั่งเก่าและลิงก์ที่เสียในโปรเจกต์จำลอง](docs/demo.gif)

การสแกนปกติอ่านไฟล์ในเครื่อง ไม่แก้ไขไฟล์ ไม่รันคำสั่งจากคู่มือ และไม่เปิดเซิร์ฟเวอร์ MCP ไม่ต้องใช้ API key ครั้งแรกที่ใช้ `npx` อาจต้องดาวน์โหลดแพ็กเกจจาก npm

## เลือกคำสั่งให้เหมาะกับงาน

| สิ่งที่อยากตรวจ                          | คำสั่ง                                                               |
| ------------------------------------ | ------------------------------------------------------------------ |
| ดูสาเหตุและวิธีแก้                        | `npx agentfile-doctor explain missing-script`                      |
| อ่านผลแบบ JSON                        | `npx agentfile-doctor . --json`                                    |
| ดูคู่มือที่ Codex อาจเลือกสำหรับโฟลเดอร์ปัจจุบัน | `npx agentfile-doctor inspect --agent codex --target .`            |
| หาข้อความซ้ำ                           | `npx agentfile-doctor optimize --agent codex`                      |
| ดูร่างคู่มือใหม่                           | `npx agentfile-doctor generate .`                                  |
| ดูตัวอย่างการคัดลอกคู่มือไปยัง Gemini        | `npx agentfile-doctor sync --agent gemini`                         |
| เขียนรายงาน HTML สำหรับหลายโปรเจกต์     | `npx agentfile-doctor workspace ../apps --deep --html report.html` |
| สร้างป้ายคะแนน SVG                     | `npx agentfile-doctor badge . --output badge.svg`                  |

`--deep` แยกเอกสารที่อาจเปิดอ่านเพิ่มออกจากคู่มือหลัก ส่วน `generate` และ `sync` แสดงร่างก่อน ใช้ `--write` เมื่อต้องการเขียนไฟล์จริง ตรวจพาธ ชื่อสคริปต์ และชื่อเซิร์ฟเวอร์ในรายงานก่อนแชร์

## ตั้งค่ารายโปรเจกต์

สร้างไฟล์ `.agentdoctor.json` ที่รากโปรเจกต์เมื่อต้องการปรับกฎ

```json
{
  "ignore": ["archive/**"],
  "respectGitignore": true,
  "maxTokens": 8000,
  "rules": {
    "missing-file": "error",
    "instruction-conflict": "warning"
  }
}
```

ค่าระดับกฎใช้ `error`, `warning` หรือ `off` ได้ ค่าเริ่มต้นจะใช้ `.gitignore` และจำกัดงบโทเคนต่อไฟล์ ค่าประมาณคิดจาก 4 ไบต์ต่อโทเคน ผลจริงขึ้นกับโมเดลและไฟล์ที่อ่าน

## ตรวจเมื่อเปิด Pull Request

บันทึกตัวอย่างนี้ที่ `.github/workflows/agent-doctor.yml` ในโปรเจกต์ของคุณ

```yaml
name: Agent Doctor
on: [pull_request]
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: settavut/agentfile-doctor@v0.5.0
        with:
          strict: true
```

หากต้องการให้ CI ตรวจเฉพาะปัญหาใหม่ ให้บันทึกผลจากเวอร์ชันที่ตรวจทานแล้ว เปรียบเทียบหลังแก้ไข และตรวจว่าไม่มีข้อมูลส่วนตัวในรายงานก่อนนำเข้า Git

```sh
npx agentfile-doctor . --save-baseline before.json
npx agentfile-doctor . --baseline before.json --strict
```

เพิ่ม `baseline: before.json` ใต้ `with` ใน workflow เมื่อต้องการใช้ไฟล์นี้ รหัสออก `0` หมายถึงผ่านหรือบันทึกผลแล้ว `1` หมายถึงพบข้อผิดพลาด (รวมคำเตือนเมื่อใช้ `--strict`) และ `2` หมายถึงคำสั่งหรือการเข้าถึงไฟล์มีปัญหา

## ขอบเขตและผลการศึกษา

โปรเจกต์ที่ไม่มีคู่มือพร้อมใช้งานจะแสดง `score: null` การตรวจแบบสถิตบอกได้ว่าไฟล์มีอยู่หรือสคริปต์ถูกประกาศไว้ แต่ยังต้องทดสอบเองว่าคำสั่งทำงานถูกต้อง

ใน [100 โปรเจกต์ TypeScript ที่ศึกษา](benchmark/README.md) มี 52 โปรเจกต์ที่มีไฟล์ `AGENTS.md` ปกติและมีเนื้อหาที่ราก ในจำนวนนี้ 36 โปรเจกต์มีการอ้างอิงที่ตรวจได้รวม 516 ครั้ง พบปลายทางครบทุกครั้ง ตัวเลขนี้นับการอ้างซ้ำด้วย

## ร่วมพัฒนา

หากพบการแจ้งเตือนผิดพลาด [ส่งตัวอย่างจำลอง](https://github.com/settavut/agentfile-doctor/issues/new/choose) พร้อมเวอร์ชันและผลที่คาดหวัง ลบข้อมูลบัญชี พาธส่วนตัว และค่าจากไฟล์ตั้งค่าก่อนส่ง

[ตัวเลือก CLI ทั้งหมด](README.md#cli) · [วิธีร่วมพัฒนา](CONTRIBUTING.md) · [แผนงาน](ROADMAP.md) · [แจ้งปัญหาความปลอดภัย](SECURITY.md) · [สัญญาอนุญาต MIT](LICENSE)
