# Phoopify: deploy อะไร ไว้ที่ไหน ทำยังไง

> สถานะ ณ 7 ธ.ค. 2569 · เว็บและ API: https://phoopify.onrender.com (โดเมนเดียวกัน)
>
> อ่านคู่กับ `phoopify-api/BACKEND_WORKFLOW.md` (โค้ดฝั่ง API) และ `phoopify-web/FRONTEND_WORKFLOW.md` (โค้ดฝั่งเว็บ)

## 1. ภาพรวม

ต่างจาก WorkPay และ ExpenseFlow ที่แยกหน้าเว็บไว้บน Vercel และ API ไว้บน Render โปรเจกต์นี้รวมทั้งสองส่วนเป็น **container เดียว** บน Render
Express ตอบทั้ง `/api/*` และไฟล์ React ที่ build แล้ว หน้าเว็บจึงเรียก `/api` บนโดเมนเดียวกันได้เลย ไม่ต้องตั้ง CORS และไม่มีปัญหา cookie ข้ามโดเมน

```mermaid
flowchart LR
    U[Browser] -->|HTTPS| R["Render web service: Phoopify<br/>Docker · Singapore · Free<br/>Express: /api/* + ไฟล์ React"]
    R -->|SQL| DB[(PostgreSQL<br/>DATABASE_URL)]
    R --> C[Clerk<br/>ตรวจ login]
    R --> P[Polar<br/>สร้าง checkout]
    R --> S[Stream<br/>token แชท/วิดีโอ]
    R --> I[ImageKit<br/>ลายเซ็นอัปโหลดรูป]
    C -.->|webhook /webhooks/clerk| R
    P -.->|webhook /webhooks/polar| R
    U -.->|อัปโหลดรูปตรง| I
    U -.->|แชท/วิดีโอตรง| S
```

| ชิ้น | อยู่ที่ | หมายเหตุ |
|---|---|---|
| เว็บ + API | Render `Phoopify` (`srv-dbs2ribbc2fs73adr7s0`) | Docker, region Singapore, plan Free, 1 instance |
| PostgreSQL | ตาม `DATABASE_URL` ที่ตั้งใน Render | `.env` บนเครื่องชี้ไป Neon (`ap-southeast-1`) ส่วนของ production ให้ดูใน Render dashboard |
| Login | Clerk | ใช้ instance แบบ development (`pk_test_...` อยู่ใน bundle ที่ deploy) |
| จ่ายเงิน | Polar | `.env` บนเครื่องใช้ sandbox ส่วน production ดูได้จาก `POLAR_API_BASE` ใน Render |
| แชท/วิดีโอ, รูป, error | Stream, ImageKit, Sentry | ทุกตัวใช้ key จาก env |

## 2. Push แล้วเกิดอะไรขึ้น

Render ตั้ง Auto-Deploy = **On Commit** ที่ branch `main` ของ `Phsithzz/Phoopify`

1. push ขึ้น `main`
2. Render รัน `docker build` จาก `./Dockerfile` ที่ root (context = ทั้ง repo) และส่ง env ของ service เข้าไปเป็น build arg ด้วย
3. start container ด้วย `CMD` ใน Dockerfile (ไม่ได้ตั้ง Docker Command ทับไว้ใน Render)
4. ถ้า container ขึ้นไม่สำเร็จ Render จะใช้เวอร์ชันเก่าต่อ ไม่ล่ม

ไม่ได้ตั้ง Health Check Path ไว้ Render จึงดูแค่ว่ามี process ฟัง port อยู่หรือไม่ ถ้าอยากให้ตรวจละเอียดขึ้น ให้ตั้งเป็น `/health`

## 3. Dockerfile ทำอะไรบ้าง (3 stage)

```mermaid
flowchart LR
    A["Stage 1: frontend-build<br/>npm install + vite build<br/>VITE_API_URL = ค่าว่าง<br/>รับ VITE_CLERK_PUBLISHABLE_KEY, VITE_SENTRY_DSN"] --> C
    B["Stage 2: backend-build<br/>npm install + tsc → dist/"] --> C
    C["Stage 3: runner<br/>npm install --omit=dev<br/>dist/ + public/ (จาก stage 1)<br/>USER node"]
```

- **`VITE_API_URL` เป็นค่าว่าง** หน้าเว็บจึงเรียก `/api/...` แบบ path สัมพัทธ์ ไปที่ host เดียวกับหน้าเว็บ
- **ค่า `VITE_*` ถูกฝังลงไฟล์ JS ตอน build** ถ้าเปลี่ยนค่าใน Render ต้อง deploy ใหม่ ค่าถึงจะเปลี่ยน ค่าพวกนี้เป็นค่าสาธารณะอยู่แล้ว (publishable key, DSN) ห้ามใส่ secret ในตัวแปรที่ขึ้นต้นด้วย `VITE_`
- **คำสั่งรัน:** `node --require ./dist/instrument.js dist/index.js` ไฟล์ `instrument.js` จะเรียก `Sentry.init` ก่อนโหลดแอป
- รันด้วย user `node` (ไม่ใช่ root) และ image สุดท้ายมีแค่ dependency ที่ใช้ตอนรัน

## 4. Environment variables บน Render

ค่าจริงอยู่ใน Render dashboard → Phoopify → Environment ไม่มีใน repo

| ตัวแปร | ใช้ตอน | หมายเหตุ |
|---|---|---|
| `NODE_ENV` | run | ตั้งใน Dockerfile เป็น `production` แล้ว |
| `PORT` | run | Render ตั้งให้เอง (ค่าเริ่มต้นในโค้ดคือ 3001) |
| `DATABASE_URL` | run | PostgreSQL |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET` | run | ใน Clerk dashboard ต้องตั้ง webhook ให้ชี้มาที่ `https://phoopify.onrender.com/webhooks/clerk` |
| `FRONTEND_URL` | run | `https://phoopify.onrender.com` ใช้ทำ URL กลับหลังจ่ายเงินและลิงก์วิดีโอ |
| `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_API_BASE`, `POLAR_CHECKOUT_PRODUCT_ID` | run | ใน Polar ต้องตั้ง webhook ให้ชี้มาที่ `https://phoopify.onrender.com/webhooks/polar` (event `order.paid`) |
| `STREAM_API_KEY`, `STREAM_API_SECRET` | run | |
| `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` | run | |
| `SENTRY_DSN` | run | ถ้าไม่ตั้ง API จะไม่ส่ง error เข้า Sentry ห้ามตั้งเป็นค่าว่าง เพราะ zod จะ reject แล้ว server ไม่ขึ้น |
| `KEEP_ALIVE` | run | ค่าเริ่มต้น `false` ดูข้อ 6 |
| `VITE_CLERK_PUBLISHABLE_KEY` | build | ฝังลงหน้าเว็บ |
| `VITE_SENTRY_DSN` | build | ฝังลงหน้าเว็บ ถ้าไม่ตั้ง Sentry ฝั่งเว็บจะไม่ทำงาน |

## 5. Sentry ก่อนและหลังวันที่ 7 ธ.ค. 2569

ตรวจแล้วพบว่า Sentry ไม่ทำงานบน production ทั้งสองฝั่ง แม้โค้ดจะมีครบ

| ฝั่ง | ปัญหา | แก้ |
|---|---|---|
| API | `Sentry.init` อยู่ใน `src/instrument.ts` แต่ `index.ts` ไม่ได้ import และ Dockerfile รัน `node dist/index.js` เฉยๆ | `CMD` และ script `start` โหลด `--require ./dist/instrument.js` ก่อน |
| เว็บ | Dockerfile ส่งแค่ `VITE_CLERK_PUBLISHABLE_KEY` เข้า build ใน bundle ที่ deploy อยู่จึงไม่มี DSN | เพิ่ม `ARG VITE_SENTRY_DSN` ใน stage 1 |

หลังแก้ ต้องมี `SENTRY_DSN` และ `VITE_SENTRY_DSN` ใน Render env ด้วย Sentry ถึงจะทำงาน
วิธีเช็ค: เปิด `/demo-sentry` บนเว็บ แล้วกดปุ่มยิง error ดูว่ามี event เข้า Sentry ไหม

## 6. ข้อจำกัดของ Render Free

- **หลับเมื่อไม่มีคนใช้ 15 นาที** request แรกหลังจากนั้นต้องรอประมาณ 1 นาที ระหว่างนั้นจะเห็นหน้าโหลดของ Render
- **ชั่วโมงฟรี 750 ชั่วโมงต่อเดือน ใช้ร่วมกันทั้ง workspace** ตอนนี้มี 6 service (Phoopify, WorkPay, ExpenseFlow, Adidus, taskboard, StoreBoard)
- **ปิด cron กันหลับไว้แล้ว** (`KEEP_ALIVE=false`, commit `b61435b`) ถ้าเปิดไว้ service นี้จะตื่นตลอดเดือน และใช้ไปประมาณ 744 ชั่วโมง เหลือให้ service อื่นแทบไม่มี
  ถ้าต้องการให้เว็บตื่นก่อนสัมภาษณ์ ให้เปิดลิงก์ทิ้งไว้สักนาทีก่อนส่งให้คนอื่นดู
- **ไม่มี disk ถาวร** ไฟล์ที่เขียนลงเครื่องจะหายทุกครั้งที่ deploy แต่โปรเจกต์นี้เก็บรูปไว้ที่ ImageKit และข้อมูลไว้ใน PostgreSQL อยู่แล้ว

## 7. งานดูแลที่ทำบ่อย

| อยากทำ | ทำยังไง |
|---|---|
| deploy ใหม่ | push ขึ้น `main` หรือกด Manual Deploy ใน Render |
| เปลี่ยน env | Render → Environment → Save, rebuild and deploy (ถ้าเป็น `VITE_*` ต้อง rebuild) |
| ดู log | Render → Logs หรือ Sentry (หลังตั้ง DSN แล้ว) |
| สร้างตาราง / เพิ่ม column | แก้ `phoopify-api/src/db/schema.ts` แล้วรัน `npm run db:push` บนเครื่อง โดยใช้ `DATABASE_URL` ของ production (Dockerfile ไม่ได้รัน migration ให้) |
| เติมสินค้าตัวอย่าง | `npm run db:seed` ใน `phoopify-api` |
| ทดสอบก่อน push | `cd phoopify-api && npm test` (14 เทสต์ รันบน PGlite ไม่ต้องต่อ database จริง) |
| build image บนเครื่อง | `docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=... --build-arg VITE_SENTRY_DSN=... -t phoopify .` แล้ว `docker run -p 3001:3001 --env-file phoopify-api/.env phoopify` |

## 8. สิ่งที่เปลี่ยนเพื่อ deploy

| commit | เรื่อง |
|---|---|
| `b61435b` | ทำให้ cron กันหลับเป็นแบบเลือกเปิด (`KEEP_ALIVE`) ค่าเริ่มต้นคือปิด |
| branch `fix/sentry-in-docker` | ให้ Docker โหลด `instrument.js` และส่ง `VITE_SENTRY_DSN` เข้า build (ดูข้อ 5) |
