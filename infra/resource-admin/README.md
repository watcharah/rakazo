# Resource admin

เว็บแอดมินภาษาไทยสำหรับดู computer ที่ผู้ใช้ใช้งานจริงผ่าน backend หลัก
แสดงชื่อคอนเทนเนอร์ เจ้าของเครื่อง (ชื่อและอีเมล) พื้นที่ และ RAM / CPU ที่ Docker จัดสรร
เครื่องที่ใช้ร่วมกันในพื้นที่มีป้ายระบุแยกจากเครื่องส่วนตัว

การปรับใช้ Docker update กับคอนเทนเนอร์เดิม ไม่มีการ restart, recreate หรือเปลี่ยน image
เพิ่ม RAM และปรับ CPU ได้ขณะทำงาน ส่วนการลด RAM ต้องให้ผู้ใช้หยุด computer จากแอปก่อน
ค่าที่ปรับเก็บอยู่ใน Docker และคงอยู่เมื่อบริการ API หรือ supervisor รีสตาร์ต
หากลบและสร้างคอนเทนเนอร์ใหม่จะใช้ค่าเริ่มต้นของ supervisor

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
และอัปเดตเฉพาะ service `api` กับ `supervisor` (ใช้กับ source deployment ที่มี runtime dependencies ตรงกัน)
สคริปต์ปฏิเสธถ้ามี computer ทำงานอยู่ ไม่หยุดเครื่องเพื่อ deploy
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

## Resource access

- แอดมินอ่านและปรับทรัพยากรผ่าน `/api/deployment-admin/computers` บน API หลัก ด้วย token server-to-server เดียวกับการจัดการบัญชี
- backend หลักจับคู่ `Computer.providerRef`, `homeKey` และ `spaceId` กับเครื่องที่ supervisor ดูแล และอ่านเจ้าของจากฐานข้อมูล
- supervisor ตรวจ identity ของคอนเทนเนอร์อีกครั้ง และอนุญาตเฉพาะ RAM / CPU ไม่รับ Docker options อื่นจาก browser
- ความจุที่แสดงมาจาก Docker Engine จริง ไม่ใช่โควตาคงที่ของแอดมิน การรวมขีดจำกัดของคอนเทนเนอร์ไม่ใช่การวัด RAM ที่ใช้จริง และ Docker อาจมีบริการอื่นใช้ทรัพยากรด้วย
- Docker events ส่งสัญญาณที่ไม่มีข้อมูลเครื่องผ่าน supervisor, API และแอดมินให้ browser อ่านรายการใหม่ ไม่มี polling
- แอดมินไม่มี Docker socket และไม่เชื่อมฐานข้อมูลหลักโดยตรง หน้า `/admin` ใช้การเข้าสู่ระบบแยกจากผู้ใช้ทั่วไป
- เปิดด้วย `node infra/resource-admin/run.mjs` หลังเชื่อม backend หลักแล้ว หากยังไม่เชื่อมจะแสดงข้อผิดพลาดแทนรายการว่าง
- Compose จัดการเฉพาะ `resource-admin` ไม่สร้างหรือใช้งาน Docker-in-Docker `resource-engine` อีกต่อไป และไม่ลบ engine หรือ volume เดิมโดยอัตโนมัติ

ใช้สคริปต์ `run.mjs` สำหรับเปิด/ปิดแอดมิน เพื่อให้บริการหลักและ computer เดิมทำงานต่อได้
เมื่ออัปเดต API และ supervisor ให้ใช้ขั้นตอน deploy ปกติของบริการนั้น โดยไม่ recreate computer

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

ทดสอบ authentication การอ่านรายการจริง การตรวจข้อมูล และ notification stream โดยไม่เปลี่ยน computer:

```sh
node infra/resource-admin/smoke.mjs
```

หากเปลี่ยนรหัสผ่านแล้ว ให้ระบุไฟล์รหัสผ่านปัจจุบันที่อยู่นอก Git เป็นอาร์กิวเมนต์ถัดจาก URL
Dev server ใช้ port 5184 และ proxy API ไป 3184 จึงต้องหยุด Compose admin ก่อน
สำหรับ development ให้เชื่อม backend ทดสอบและ supervisor ทดสอบผ่านการตั้งค่าเดิมของบริการ

## Design

ใช้ [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) ค้นหา
`admin infrastructure resource dashboard --design-system --density 8`
และ `dialog form accessibility --stack react` ร่วมกับ `.agents/skills/ui-design`
ผลที่นำมาใช้คือ app shell, แถบค้นหา, การ์ดสรุป, ตาราง และฟอร์มแก้ไขที่เปิดเมื่อจำเป็น
ใช้ semantic tokens และ controls ของโปรเจกต์ รวมถึงแสดงข้อความสถานะควบคู่สี
ธีมสว่างยึดภาพอ้างอิงของผู้ใช้ และรองรับธีมมืดด้วย tokens ชุดเดียวกัน

แอดมินนี้แยกจากระบบบัญชีของแอปหลักโดยตั้งใจ ยังไม่มีหน้าพนักงานหรือ Expo mobile
จึงไม่มีการเปลี่ยนสิทธิ์ผู้ใช้เดิม Electron และ mobile เปิดเว็บแอดมินนี้ผ่าน browser ได้
