# Isolated resource admin

เว็บแอดมินภาษาไทยสำหรับจัดสรรคอนเทนเนอร์ Docker บน branch `codex/main`:
เพิ่มเครื่อง ค้นหา/กรองแผนก ปรับ RAM/CPU ขณะทำงาน เปิด/หยุด และลบเครื่องที่หยุดแล้ว
พร้อมภาพรวมแยกตามแผนกและธีมสว่าง/มืด

```sh
node infra/resource-admin/run.mjs
```

เปิด <http://localhost:5184/admin> แล้วใช้รหัสผ่านจากไฟล์
`infra/resource-admin/.local/admin-password` ซึ่งสร้างแบบสุ่มครั้งแรกและถูก Git ignore
ไฟล์นี้ใช้ตั้งรหัสผ่านครั้งแรกเท่านั้น หลังเริ่มใช้งานให้เข้าเมนู **เปลี่ยนรหัสผ่าน**
ในหน้าแอดมิน แล้วใส่รหัสผ่านเดิม รหัสผ่านใหม่ และยืนยันรหัสผ่านใหม่ (16–256 ตัวอักษร)
เมื่อบันทึกสำเร็จ ทุกอุปกรณ์จะต้องเข้าสู่ระบบอีกครั้งด้วยรหัสใหม่
ระบบเก็บเฉพาะ salted scrypt hash ใน volume `resource-admin-auth` และคงค่าไว้หลังรีสตาร์ต
รหัสใหม่จะไม่ถูกเขียนลงไฟล์ bootstrap ห้ามนำไฟล์รหัสผ่านหรือ hash เข้า Git

```sh
node infra/resource-admin/run.mjs status
node infra/resource-admin/run.mjs down
```

## User management

เมนู **จัดการผู้ใช้งาน** อ่าน/เพิ่ม/แก้ไข/ลบบัญชีที่ใช้เข้าสู่เว็บ Rakazo หลัก
บัญชีเหล่านี้ไม่มีสิทธิ์เข้าแอดมิน: `/admin` ยังใช้รหัสผ่านและ session แยกต่างหาก

สำหรับ source deployment ที่อยู่ใน Compose project `rakazo` และมี service `api`:

```sh
node infra/resource-admin/connect-users.mjs
node infra/resource-admin/run.mjs
```

คำสั่งแรก bundle API ด้วย pnpm ของ workspace แล้วสร้าง image ต่อจาก image ที่ใช้อยู่
และอัปเดตเฉพาะ service `api` (ใช้กับ source deployment ที่มี runtime dependencies ตรงกัน)
โดยคง Compose overlays และ environment เดิมไว้ จากนั้นคำสั่งที่สองอัปเดตแอดมิน
ไม่ต้องเปลี่ยน schema หรือย้ายข้อมูลผู้ใช้งาน

API หลักเปิดเส้นทางนี้เมื่อกำหนด `RAKAZO_DEPLOYMENT_ADMIN_TOKEN_FILE` เท่านั้น
ใช้ token สำหรับ server-to-server แยกจากรหัสผ่านแอดมิน เก็บใน `.local/users-token`
และ mount เป็น Compose secret ให้ API และแอดมินผ่าน network ภายในแยกชุด
ตัว browser ไม่ได้รับ token และบัญชีผู้ใช้ปกติเรียก API นี้ไม่ได้
เมื่อติดตั้ง API จาก source ตามปกติ สามารถใช้ `compose.api-users.yml` โดยกำหนด
`RAKAZO_ADMIN_API_IMAGE` และ `RAKAZO_ADMIN_TOKEN_PATH` แทนการ build image ต่อได้

- บัญชีใหม่มีพื้นที่ส่วนตัวและใช้วิธี hash รหัสผ่านเดียวกับระบบหลัก
- เปลี่ยนอีเมลหรือรหัสผ่านจะยกเลิก session เดิม; เปลี่ยนชื่ออย่างเดียวไม่กระทบ session
- บัญชีที่จัดการจาก directory ต้องแก้ไขที่ต้นทาง
- ลบต้องพิมพ์อีเมลยืนยัน ใช้ขั้นตอนลบบัญชีเดิม รวมถึงข้อมูลส่วนตัวและ session
  หากยังเป็นเจ้าขององค์กรที่มีสมาชิกอื่น ระบบจะปฏิเสธจนจัดการสมาชิกก่อน
- การลบถาวรไม่ได้ห้ามสมัครใหม่ หากการลงทะเบียนของเว็บหลักยังเปิดอยู่

## Isolation

- อยู่ใน Compose project `rakazo` เดียวกับแอปหลัก ใช้ชื่อบริการ `resource-admin` และ `resource-engine`
- ใช้ network เฉพาะของแอดมิน และคง volume `rakazo-admin-codex_engine-data` เดิมไว้เพื่อรักษาข้อมูล
- ใช้ Docker-in-Docker engine ของตัวเอง ไม่มีการ mount Docker socket ของ host
- ตัวแอดมินไม่อ่าน `.env` หรือเชื่อมฐานข้อมูลหลักโดยตรง และไม่เปลี่ยน branch หรือ remote
- หน้าเว็บเปิดบน loopback port 5184 เท่านั้น Engine API ไม่ publish port ออกสู่ host
- Engine ใช้ `privileged` ตามข้อกำหนดของ Docker-in-Docker จึงเหมาะกับการพัฒนาในเครื่องที่เชื่อถือได้
  การแยกนี้ไม่ใช่ขอบเขตความปลอดภัยสำหรับโค้ดที่ไม่น่าเชื่อถือ
- งบจัดสรรเริ่มต้น 4 GB RAM / 4 vCPU ตั้งใน service `resource-admin`; engine ถูกจำกัด 5 GB / 4 CPU
  เผื่อ RAM ให้ daemon และปรับทั้งสองส่วนใน Compose เมื่อเปลี่ยนงบ
- จองงบให้เครื่องที่หยุดอยู่ด้วย เพื่อเปิดใหม่ได้โดยไม่จองเกินทั้งหมด
- รายการและค่าทรัพยากรเก็บใน Docker engine volume และคงอยู่หลัง `down` / `up`
- รหัสผ่านที่เปลี่ยนผ่านหน้าเว็บเก็บใน auth volume ของแอดมิน แยกจากข้อมูลเครื่องและบัญชีแอปหลัก
- เครื่องใหม่เริ่มในสถานะหยุด ใช้ Alpine แบบอ่านอย่างเดียว ไม่มี network, host mount หรือสิทธิ์ root
  เป็นคอนเทนเนอร์สำหรับจัดสรรทรัพยากร ไม่ใช่ VM หรือเดสก์ท็อป Rakazo

คำสั่ง `run.mjs down` หยุดและลบเฉพาะสองบริการแอดมิน โดยเก็บ network และ volume ไว้
ใช้สคริปต์นี้สำหรับเปิด/ปิดแอดมิน เพื่อให้บริการหลักในกลุ่ม `rakazo` ทำงานต่อได้
ต้องมี Docker Compose v2 และอินเทอร์เน็ตครั้งแรกสำหรับ build/pull image
พอร์ตนี้เป็น HTTP สำหรับ localhost; หากจะให้เข้าจากภายนอก ต้องวาง HTTPS reverse proxy
และตั้ง `ADMIN_SECURE_COOKIE=true` ก่อน

## HTTPS on the existing web origin

ไฟล์ของแอดมินใช้ `/admin/assets/` เพื่ออยู่ร่วมกับไฟล์ของเว็บหลักได้
สำหรับเว็บหลักที่รันด้วย `vite preview` ให้เพิ่ม `compose.web-proxy.yml` เป็น override
ในคำสั่ง Compose เดิมของเว็บ โดยตั้ง `RESOURCE_ADMIN_DIRECTORY` เป็น absolute path
ของโฟลเดอร์นี้ แล้วอัปเดตเฉพาะ service `web` ด้วย `up -d --no-deps --no-build web`
ตัว proxy รักษา API routes เดิม และส่งเฉพาะ `/admin`, `/admin/`, `/admin/api/`
และ `/admin/assets/` ไปยัง `resource-admin:3184` โดยเก็บ Host เดิมไว้

ให้ `resource-admin` เข้าถึง network ของเว็บหลักผ่านไฟล์ `.local/https.json`:

```json
{ "network": "rakazo_app" }
```

คำสั่ง `run.mjs` จะอ่านไฟล์นี้และเพิ่ม `compose.https.yml` ให้อัตโนมัติ
ต้องใช้ network ที่มีอยู่แล้วและเป็น network เดียวกับ service `web`
โหมดนี้บังคับ HTTPS Origin และ Secure cookie สำหรับโดเมนภายนอก
ส่วนพอร์ต loopback ยังใช้ HTTP ได้ตามเดิม ไม่เปิด engine API ออกสู่ network ของเว็บ
ไม่ต้องนำ hostname จริงหรือข้อมูล tunnel เข้า Git

ทดสอบผ่านโดเมน HTTPS ของคุณได้ด้วย:

```sh
node infra/resource-admin/smoke.mjs https://app.example.com
```

## Development

```sh
pnpm --filter @rakazo/resource-admin check
pnpm --filter @rakazo/resource-admin build
ADMIN_PASSWORD_FILE="$PWD/infra/resource-admin/.local/admin-password" ADMIN_AUTH_FILE="$PWD/infra/resource-admin/.local/admin-auth.json" pnpm --filter @rakazo/resource-admin dev:server
pnpm --filter @rakazo/resource-admin dev
```

ทดสอบวงจรสร้าง/เปิด/ปรับ/หยุด/ลบและ session กับ Compose ที่เปิดอยู่:

```sh
node infra/resource-admin/smoke.mjs
```

สคริปต์สร้างเครื่องชั่วคราวของตัวเองและล้างหลังทดสอบ โดยไม่เปลี่ยนเครื่องเดิม
หากเปลี่ยนรหัสผ่านแล้ว ให้ระบุไฟล์รหัสผ่านปัจจุบันที่อยู่นอก Git เป็นอาร์กิวเมนต์ถัดจาก URL ของสคริปต์

Dev server ใช้ port 5184 และ proxy API ไป 3184 จึงต้องหยุด Compose admin ก่อน
ถ้ารัน API นอก Compose ต้องกำหนด `RESOURCE_ENGINE_URL` ไปยัง engine ทดสอบของตัวเอง
ห้ามใช้ Docker engine ที่มีทรัพยากรจริง

## Design

ใช้ [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) ค้นหา
`admin infrastructure resource dashboard --design-system --density 8`
และ `dialog form accessibility --stack react` ร่วมกับ `.agents/skills/ui-design`
ผลที่นำมาใช้คือ app shell, แถบค้นหา, การ์ดสรุป, ตาราง และฟอร์มแก้ไขที่เปิดเมื่อจำเป็น
ใช้ semantic tokens และ controls ของโปรเจกต์ รวมถึงแสดงข้อความสถานะควบคู่สี
ธีมสว่างยึดภาพอ้างอิงของผู้ใช้ และรองรับธีมมืดด้วย tokens ชุดเดียวกัน

แอดมินนี้แยกจากระบบบัญชีของแอปหลักโดยตั้งใจ ยังไม่มีหน้าพนักงานหรือ Expo mobile
จึงไม่มีการเปลี่ยนสิทธิ์ผู้ใช้เดิม Electron และ mobile เปิดเว็บแอดมินนี้ผ่าน browser ได้
