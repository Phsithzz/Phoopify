# Phoopify API: การทำงานของ Backend

เอกสารนี้อธิบายว่า backend (`phoopify-api`) ทำงานอย่างไร ตั้งแต่ server เริ่มทำงาน จนถึงตอนที่ลูกค้าจ่ายเงินแล้วได้ order
อ่านจากบนลงล่างได้เลย แต่ละหัวข้อจะบอกไฟล์ที่เกี่ยวข้องไว้ด้วย จะได้เปิดโค้ดดูตามได้

---

## 1. ภาพรวม

โปรเจกต์นี้เป็นร้านค้าออนไลน์ แบ่งเป็น 2 ส่วน

| ส่วน | โฟลเดอร์ | เทคโนโลยี |
|---|---|---|
| Frontend | `phoopify-web` | React + Vite |
| Backend | `phoopify-api` | Express 5 + TypeScript + Drizzle ORM + PostgreSQL |

Backend ไม่ได้ทำทุกอย่างเอง แต่ส่งงานบางส่วนให้บริการภายนอก

| บริการ | หน้าที่ | ไฟล์ที่ใช้ |
|---|---|---|
| **Clerk** | ระบบ login/สมัครสมาชิก เก็บ user | `@clerk/express`, `src/webhooks/clerk.ts` |
| **Polar** | หน้าชำระเงิน | `src/lib/polar.ts`, `src/webhooks/polar.ts` |
| **Stream** | แชทซัพพอร์ตต่อ order และ video call | `src/lib/stream.ts` |
| **ImageKit** | เก็บรูปสินค้า | `src/lib/imagekit.ts` |
| **Sentry** | เก็บ error และวัด performance | `src/instrument.ts` |
| **PostgreSQL** | ฐานข้อมูลหลัก | `src/db/` |

```mermaid
flowchart LR
    Browser["Browser<br/>(phoopify-web)"] -->|"/api/*"| API["Express API<br/>(phoopify-api)"]
    API --> DB[(PostgreSQL)]
    API --> Polar
    API --> Stream
    API --> ImageKit
    API --> Sentry
    Clerk -->|"webhook /webhooks/clerk"| API
    Polar -->|"webhook /webhooks/polar"| API
    Browser -->|login| Clerk
    Browser -->|จ่ายเงิน| Polar
    Browser -->|แชท/วิดีโอ| Stream
    Browser -->|อัปโหลดรูปตรง| ImageKit
```

---

## 2. โครงสร้างโฟลเดอร์

```
phoopify-api/src
├── instrument.ts        ← โหลดก่อนทุกอย่าง: เปิดใช้ Sentry
├── index.ts             ← จุดเริ่ม server: ตั้ง middleware + ผูก route
├── routes/              ← บอกว่า URL ไหนไป controller ไหน
├── controllers/         ← business logic จริง
├── webhooks/            ← รับ event จาก Clerk และ Polar
├── middleware/          ← middleware เพิ่มเติม (ใส่ user id ให้ Sentry)
├── lib/                 ← helper: env, role, polar, stream, imagekit, cron
└── db/
    ├── index.ts         ← สร้าง connection pool + drizzle
    └── schema.ts        ← นิยามตารางทั้งหมด
```

**รูปแบบการทำงาน:** `Request → index.ts (middleware) → routes/*.ts → controllers/*.ts → db / บริการภายนอก → Response`

---

## 3. ตอน server เริ่มทำงาน

```mermaid
flowchart TD
    A["npm run dev / start / Docker"] --> B["โหลด instrument ก่อน<br/>.env + Sentry.init()"]
    B --> C["index.ts: getEnv()<br/>ตรวจ env ด้วย zod"]
    C -->|ผิด| X["throw: Invalid environment variables<br/>server ไม่ขึ้น"]
    C -->|ผ่าน| D["ลงทะเบียน webhook routes<br/>(ใช้ raw body)"]
    D --> E["express.json() → cors(FRONTEND_URL) → clerkMiddleware() → sentryClerkUser"]
    E --> F["ผูก /health และ /api/*"]
    F --> G{"มีโฟลเดอร์ public/?"}
    G -->|มี (production/Docker)| H["เสิร์ฟไฟล์ React + fallback ไป index.html"]
    G -->|ไม่มี (dev)| I
    H --> I["Sentry error handler + error handler กลาง (500)"]
    I --> J["app.listen(PORT)"]
    J -->|NODE_ENV=production และ KEEP_ALIVE=true| K["เริ่ม cron ยิง /health ทุก 14 นาที"]
```

สิ่งที่ควรรู้

1. **`instrument.ts` ต้องโหลดก่อน** Sentry ถึงจะดักทุก request ได้ `index.ts` ไม่ได้ import ไฟล์นี้เอง จึงต้องสั่งโหลดจากคำสั่งรัน: `dev` ใช้ `--import ./src/instrument.ts` ส่วน `start` และ `CMD` ใน Dockerfile ใช้ `--require ./dist/instrument.js` (ก่อน 7 ธ.ค. 2569 Dockerfile รัน `node dist/index.js` เฉยๆ ทำให้ API บน Render ไม่ส่งอะไรเข้า Sentry เลย)
2. **`lib/env.ts`** ใช้ zod ตรวจ env ทุกตัวตอนเริ่ม ถ้าขาดตัวที่บังคับ (เช่น `FRONTEND_URL`, `POLAR_CHECKOUT_PRODUCT_ID`) server จะไม่ขึ้นเลย
3. **ลำดับ middleware มีผล:** ต้องลงทะเบียน webhook **ก่อน** `express.json()` เพราะการตรวจลายเซ็น webhook ต้องใช้ body ดิบ (`express.raw`) ถ้าให้ `express.json()` parse ก่อน ลายเซ็นจะไม่ตรง
4. **`clerkMiddleware()`** อ่าน session token ที่ frontend ส่งมา แล้วให้ทุก controller เรียก `getAuth(req)` เพื่อดู `userId` ได้
5. **CORS** รับเฉพาะ origin ของ `FRONTEND_URL` (หน้าเว็บบน Vercel) เดิมเป็น `cors()` ที่รับทุก origin request จากสำเนาหน้าเว็บที่ Express เสิร์ฟเองเป็น origin เดียวกัน จึงไม่ต้องใช้ CORS
6. **Cron (`lib/cron.ts`)** ยิง `GET /health` ของ API เอง (`KEEP_ALIVE_URL` ถ้าตั้งไว้ ไม่งั้นใช้ `RENDER_EXTERNAL_URL` ที่ Render ตั้งให้) ทุก 14 นาที เพื่อไม่ให้ host ฟรี (เช่น Render) ปิด server ตอนไม่มีคนใช้ ปิดไว้เป็นค่าเริ่มต้น จะทำงานเมื่อ `NODE_ENV=production` และ `KEEP_ALIVE=true` เท่านั้น เพราะถ้าเปิดตลอดจะกินชั่วโมงฟรีของ Render เกือบหมด (ประมาณ 744 จาก 750 ชั่วโมงต่อเดือน)

---

## 4. ฐานข้อมูล (`src/db/schema.ts`)

```mermaid
erDiagram
    users ||--o{ orders : "มีหลาย"
    users ||--o{ checkout_sessions : "มีหลาย"
    orders ||--o{ order_items : "มีหลาย"
    products ||--o{ order_items : "ถูกสั่งใน"

    users {
        uuid id PK
        text clerk_user_id UK "id จาก Clerk"
        text email
        text display_name
        text role "customer | support | admin"
    }
    products {
        uuid id PK
        text slug UK "ใช้ใน URL"
        text name
        text category
        int price_cents "ราคาเป็นหน่วยย่อย"
        text image_url
        text image_kit_file_id "ไว้ลบรูป"
        bool active "ปิดขายแทนการลบ"
    }
    checkout_sessions {
        uuid id PK
        uuid user_id FK
        text polar_checkout_id UK
        jsonb lines "ตะกร้าที่ล็อกราคาแล้ว"
        int total_cents
    }
    orders {
        uuid id PK
        uuid user_id FK
        text status "pending | paid | failed"
        text polar_checkout_id
        text polar_order_id UK
        int total_cents
    }
    order_items {
        uuid id PK
        uuid order_id FK
        uuid product_id FK "onDelete: restrict"
        int quantity
        int unit_price_cents "ราคา ณ ตอนซื้อ"
    }
```

ประเด็นสำคัญ

- **`users` เป็นสำเนาของ Clerk** ไม่มีใครสร้าง user ผ่าน API ตรงๆ แถวในตารางนี้มาจาก Clerk webhook เท่านั้น (ดูข้อ 5)
- **`checkout_sessions` เป็นตารางพักข้อมูลชั่วคราว** เก็บตะกร้าระหว่างที่ลูกค้าอยู่หน้าจ่ายเงินของ Polar พอจ่ายสำเร็จจะย้ายข้อมูลไปเป็น `orders` + `order_items` แล้วลบ session ทิ้ง
- **`order_items.unit_price_cents`** เก็บราคา ณ ตอนซื้อไว้ ถ้าภายหลังแก้ราคาสินค้า order เก่าจะไม่เปลี่ยน
- **`product_id` ใช้ `onDelete: restrict`** จึงลบสินค้าที่เคยถูกสั่งไปแล้วไม่ได้ ต้องตั้ง `active = false` แทน
- แก้ schema แล้วสั่ง `npm run db:push` เพื่ออัปเดตฐานข้อมูล

---

## 5. Flow: ผู้ใช้สมัครสมาชิกหรือแก้ข้อมูล (Clerk webhook)

ไฟล์: `src/webhooks/clerk.ts`

```mermaid
sequenceDiagram
    participant U as ผู้ใช้
    participant C as Clerk
    participant API as /webhooks/clerk
    participant DB as users

    U->>C: สมัคร / แก้โปรไฟล์ / ลบบัญชี
    C->>API: POST event (มีลายเซ็น svix)
    API->>API: verifyWebhook(CLERK_WEBHOOK_SECRET)
    alt ลายเซ็นผิด
        API-->>C: 400 Invalid webhook
    else user.created / user.updated
        API->>API: ดึง email หลัก, ชื่อ, role จาก public_metadata.role
        API->>DB: INSERT ... ON CONFLICT (clerk_user_id) DO UPDATE
        API-->>C: 200 ok
    else user.deleted
        API->>DB: DELETE WHERE clerk_user_id = id
        API-->>C: 200 ok
    end
```

- **ตั้ง role ที่ไหน:** ไปที่ Clerk Dashboard → User → Public metadata ใส่ `{ "role": "admin" }` Clerk จะส่ง `user.updated` มา แล้ว DB จะอัปเดตเอง ถ้าค่าไม่ถูกต้องหรือไม่ได้ใส่ จะได้ `customer` (`lib/roles.ts`)
- **"Account not synced yet" (503):** หลาย endpoint คืน error นี้เมื่อ login กับ Clerk แล้ว แต่ webhook ยังมาไม่ถึง จึงยังไม่มีแถวใน `users`

---

## 6. Flow: Request ทั่วไปผ่าน API

```mermaid
flowchart LR
    R["Request + Bearer token จาก Clerk"] --> M1["express.json()"]
    M1 --> M2["cors()<br/>เฉพาะ origin ของ FRONTEND_URL"]
    M2 --> M3["clerkMiddleware()<br/>ตรวจ token"]
    M3 --> M4["sentryClerkUser<br/>บอก Sentry ว่าใครเรียก"]
    M4 --> RT["Router"]
    RT --> CT["Controller"]
    CT -->|"getAuth(req)"| A{"login แล้ว?"}
    A -->|ไม่| E401["401"]
    A -->|ใช่| L["getLocalUser(clerkUserId)<br/>ดึง user + role จาก DB"]
    L --> BL["ทำงานตาม logic"]
    BL --> OK["res.json(...)"]
    BL -->|throw| N["next(err) → Sentry → 500 + sentryId"]
```

controller ส่วนใหญ่ใช้รูปแบบนี้

1. `getAuth(req)` ดูว่า login หรือยัง ถ้ายังคืน 401
2. `getLocalUser(userId)` ดึง user จาก DB เพื่อดู `role`
3. ตรวจ body ด้วย zod (`safeParse`) ถ้าผิดคืน 400
4. ทำงานกับ DB หรือบริการภายนอก
5. ห่อทั้งหมดด้วย `try/catch` แล้ว `next(e)` เพื่อให้ error handler กลางตอบ 500 และส่ง error ไป Sentry

---

## 7. รายการ Endpoint ทั้งหมด

### สาธารณะ (ไม่ต้อง login)

| Method | Path | ทำอะไร | Controller |
|---|---|---|---|
| GET | `/health` | เช็คว่า server ยังทำงานอยู่ | `index.ts` |
| GET | `/api/products?category=X` | สินค้าที่ `active` เรียงใหม่สุดก่อน กรองตามหมวดได้ | `productController.listProducts` |
| GET | `/api/products/categories` | รายชื่อหมวด (ไม่ซ้ำ เรียงตามตัวอักษร) | `productController.getCategories` |
| GET | `/api/products/:slug` | สินค้า 1 ชิ้น (404 ถ้าไม่มีหรือปิดขาย) | `productController.getProductBySlug` |

### ต้อง login

| Method | Path | ทำอะไร | Controller |
|---|---|---|---|
| GET | `/api/me` | ข้อมูล user ใน DB (รวม role) | `meRouter.ts` |
| POST | `/api/checkout` | สร้างหน้าจ่ายเงิน Polar | `checkoutController.createCheckout` |
| GET | `/api/orders` | order ของตัวเอง (staff เห็นทั้งหมด) + รูปตัวอย่างสินค้า | `orderController.listOrders` |
| GET | `/api/orders/:id` | รายละเอียด order + items | `orderController.getOrder` |
| POST | `/api/orders/:id/stream-channel` | เปิดห้องแชทซัพพอร์ตของ order (order ต้อง paid) | `orderController.createStreamChannel` |
| POST | `/api/orders/:id/video-invite` | staff ส่งลิงก์ video call เข้าห้องแชท | `orderController.createVideoInvite` |
| POST | `/api/stream/token` | ออก token ให้ frontend ต่อ Stream | `streamController.createStreamToken` |

### Admin เท่านั้น (`requireAdmin` ครอบทั้ง router)

| Method | Path | ทำอะไร |
|---|---|---|
| GET | `/api/admin/imagekit/auth` | ออก signature ให้ frontend อัปโหลดรูปไป ImageKit โดยตรง |
| GET | `/api/admin/products` | สินค้าทั้งหมด (รวมที่ปิดขาย) |
| POST | `/api/admin/products` | สร้างสินค้า |
| PATCH | `/api/admin/products/:id` | แก้สินค้าบางฟิลด์ |
| DELETE | `/api/admin/products/:id` | ลบสินค้า (409 ถ้าเคยถูกสั่ง) + ลบรูปใน ImageKit |

### Webhook (บริการภายนอกเรียก)

| Method | Path | ใครเรียก |
|---|---|---|
| POST | `/webhooks/clerk` | Clerk |
| POST | `/webhooks/polar` | Polar |

### สิทธิ์ตาม Role (`lib/roles.ts`)

| ทำได้ | customer | support | admin |
|---|:-:|:-:|:-:|
| ดู order ของตัวเอง | ✅ | ✅ | ✅ |
| ดู order ของทุกคน | ❌ | ✅ | ✅ |
| เปิดแชทของ order | เฉพาะของตัวเอง | ✅ | ✅ |
| ส่ง video invite | ❌ | ✅ | ✅ |
| จัดการสินค้า (`/api/admin`) | ❌ | ❌ | ✅ |

> หมายเหตุ: ถ้าไม่มีสิทธิ์ดู order ของคนอื่น API จะตอบ **404** ไม่ใช่ 403 เพื่อไม่ให้รู้ว่า order id นั้นมีอยู่จริง

---

## 8. Flow หลัก: ซื้อของจนได้ Order ⭐

ส่วนนี้สำคัญที่สุดของระบบ ใช้ 2 ไฟล์: `controllers/checkoutController.ts` และ `webhooks/polar.ts`

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend
    participant API as POST /api/checkout
    participant DB as Database
    participant P as Polar
    participant WH as POST /webhooks/polar

    FE->>API: { items: [{productId, quantity}] }
    API->>API: ตรวจ login, ตรวจ body ด้วย zod
    API->>DB: SELECT products WHERE id IN (...) AND active
    API->>API: คำนวณราคาจาก DB (ไม่เชื่อราคาที่ frontend ส่งมา)
    API->>DB: INSERT checkout_sessions (lines, totalCents, "thb")
    API->>P: สร้าง checkout (ราคา = totalCents,<br/>metadata.checkout_session_id = session.id)
    P-->>API: { id, url }
    API->>DB: UPDATE checkout_sessions SET polar_checkout_id
    API-->>FE: { checkoutUrl }
    FE->>P: redirect ไปหน้าจ่ายเงิน
    Note over FE,P: ลูกค้าจ่ายเงินบนหน้าของ Polar
    P-->>FE: redirect กลับ /checkout/return?checkout_id=...
    P->>WH: event "order.paid" (มีลายเซ็น)
    WH->>WH: ตรวจลายเซ็น (standardwebhooks)
    WH->>DB: alreadyPaid? (กันประมวลผลซ้ำ)
    alt ยังไม่เคยประมวลผล
        WH->>DB: TRANSACTION:<br/>1. SELECT session FOR UPDATE<br/>2. INSERT orders (status=paid)<br/>3. INSERT order_items จาก session.lines<br/>4. DELETE checkout_session
        WH-->>P: 200 ok
    else เคยประมวลผลแล้ว
        WH-->>P: 200 { duplicate: true }
    end
```

### เหตุผลของแต่ละขั้น

| ขั้น | ทำไมต้องทำ |
|---|---|
| คำนวณราคาจาก DB | ถ้าใช้ราคาที่ frontend ส่งมา ผู้ใช้แก้ราคาเองได้ |
| เช็ค `prodRows.length !== ids.length` | ถ้ามีสินค้าที่ไม่มีอยู่หรือปิดขาย จะไม่ให้ checkout |
| ใช้ Polar product ตัวเดียว (`POLAR_CHECKOUT_PRODUCT_ID`) แล้วกำหนดราคาเอง | ไม่ต้องสร้างสินค้าทุกชิ้นใน Polar ใช้ product กลางตัวเดียวแล้วใส่ยอดรวมแทน |
| เก็บ `checkout_session_id` ใน metadata | ตอน webhook มาถึง จะรู้ว่าการจ่ายเงินนี้เป็นของตะกร้าไหน |
| สร้าง order ตอน **webhook** ไม่ใช่ตอน redirect กลับ | redirect กลับปลอมได้หรือไม่เกิดเลย (เช่นผู้ใช้ปิดแท็บ) แต่ webhook มีลายเซ็นยืนยันจาก Polar |
| `alreadyPaid()` | Polar อาจส่ง webhook เดิมซ้ำ ต้องไม่สร้าง order ซ้ำ |
| `transaction` + `FOR UPDATE` | ถ้า webhook 2 ตัวมาพร้อมกัน ตัวหนึ่งต้องรอ และถ้าพังกลางทาง ข้อมูลทั้งหมดจะ rollback |
| ลบ `checkout_session` | ใช้เสร็จแล้ว และทำให้ webhook ที่มาซ้ำหา session ไม่เจอ (`return false`) |

> สังเกต: ไม่มีขั้นที่สร้าง order สถานะ `pending` หรือ `failed` ตอนนี้ order จะถูกสร้างเฉพาะตอนจ่ายสำเร็จ (`paid`) ส่วนตะกร้าที่ยังไม่จ่ายอยู่ใน `checkout_sessions`

---

## 9. Flow: แชทซัพพอร์ตและ Video Call (Stream)

ไฟล์: `controllers/streamController.ts`, `controllers/orderController.ts`, `lib/stream.ts`

```mermaid
sequenceDiagram
    participant C as ลูกค้า (FE)
    participant S as Staff (FE)
    participant API
    participant ST as Stream

    C->>API: POST /api/stream/token
    API->>ST: upsertUser("clerk_<id>", ชื่อ, รูป)
    API-->>C: { token, apiKey, userId }
    C->>API: POST /api/orders/:id/stream-channel
    API->>API: เช็คเจ้าของหรือ staff + order ต้อง paid
    API->>ST: สร้าง channel "order-<orderId>" + เพิ่มตัวเองเป็นสมาชิก
    API-->>C: { channelType, channelId }
    C->>ST: ต่อแชทด้วย token (ฝั่ง frontend)

    S->>API: POST /api/orders/:id/video-invite
    API->>API: ต้องเป็น staff + order paid
    API->>ST: upsert ลูกค้า + staff, เพิ่มทั้งคู่เข้า channel
    API->>ST: ส่งข้อความ (custom.video_invite, join_url)
    API-->>S: { joinUrl: FRONTEND_URL/orders/:id/call }
```

- Stream user id มีรูปแบบ `clerk_<clerkUserId>` (`streamUserId()`)
- ชื่อที่แสดงในแชทจะมีคำนำหน้าตาม role เช่น `Admin · Phoo`, `Support · ...` (`streamChatDisplayName()`)
- 1 order มี 1 ห้องแชท (`order-<orderId>`) และ `channel.create()` เรียกซ้ำได้ ไม่ error

---

## 10. Flow: Admin จัดการสินค้าและรูป (ImageKit)

```mermaid
sequenceDiagram
    participant A as Admin (FE)
    participant API
    participant IK as ImageKit
    participant DB

    A->>API: GET /api/admin/imagekit/auth
    API-->>A: { token, expire, signature, publicKey, urlEndpoint }
    A->>IK: อัปโหลดรูปตรง (ไม่ผ่าน server)
    IK-->>A: { url, fileId }
    A->>API: POST /api/admin/products { ..., imageUrl, imageKitFileId }
    API->>DB: INSERT products
    Note over A,DB: ตอนลบ
    A->>API: DELETE /api/admin/products/:id
    API->>DB: นับ order_items ที่ใช้สินค้านี้
    alt เคยถูกสั่งแล้ว
        API-->>A: 409 ให้ปิดขายแทน
    else ไม่เคย
        API->>IK: ลบไฟล์ด้วย imageKitFileId
        API->>DB: DELETE products
    end
```

ทำไมให้อัปโหลดรูปตรงไป ImageKit: server จะได้ไม่ต้องรับไฟล์ใหญ่ ส่วน private key ยังอยู่ที่ server และให้ frontend แค่ signature ที่ใช้ได้ช่วงสั้นๆ

---

## 11. Error Handling และ Monitoring

| สถานการณ์ | ผลลัพธ์ |
|---|---|
| ไม่ได้ login | `401 { error: "Unauthorized" }` |
| role ไม่พอ | `403` |
| body ผิดรูปแบบ | `400 { error, details }` (มาจาก zod) |
| หาไม่เจอ / ไม่มีสิทธิ์ดู order | `404` |
| ลบสินค้าที่เคยถูกสั่ง | `409` |
| ยังไม่ได้ตั้งค่า Polar / user ยังไม่ sync | `503` |
| error อื่นที่ไม่ได้ดักไว้ | `500 { error: "Internal server error", sentryId }` (ใช้ `sentryId` ค้นใน Sentry ได้) |

Sentry จะรู้ว่า error มาจาก user คนไหน เพราะ `middleware/sentryClerkUser.ts` ใส่ `userId` ให้ทุก request

---

## 12. Deploy (Dockerfile ที่ root)

```mermaid
flowchart LR
    S1["Stage 1<br/>build phoopify-web<br/>(VITE_API_URL ว่าง, รับ Clerk key + Sentry DSN เป็น build arg)"] --> S3
    S2["Stage 2<br/>tsc build phoopify-api"] --> S3
    S3["Stage 3 runtime<br/>dist/ + public/ (React)<br/>node --require ./dist/instrument.js dist/index.js"]
```

Docker image รวมทั้งสองส่วนเป็นแอปเดียว (monolith) Express เสิร์ฟทั้ง `/api/*` และไฟล์ React จาก `public/` ส่วน URL อื่นที่ไม่ใช่ API จะได้ `index.html` เพื่อให้ React Router ทำงาน

ตั้งแต่ 9 ธ.ค. 2569 เว็บจริงอยู่บน Vercel (`https://phoopify.vercel.app`) และเรียก API ข้ามโดเมนผ่าน `VITE_API_URL` เพื่อให้หน้าเว็บขึ้นทันทีแม้ API บน Render จะหลับอยู่ สำเนาในภาพนี้ยังเปิดได้ที่ `phoopify.onrender.com` ลิงก์เก่าจึงไม่เสีย รายละเอียดอยู่ใน `docs/DEPLOYMENT.md`

---

## 13. Environment Variables

| ตัวแปร | บังคับ | ใช้ทำอะไร |
|---|:-:|---|
| `DATABASE_URL` | ✅ | ต่อ PostgreSQL |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | ✅ | ตรวจ login |
| `CLERK_WEBHOOK_SECRET` | – | ตรวจลายเซ็น Clerk webhook (ถ้าไม่มี webhook จะตอบ 503) |
| `FRONTEND_URL` | ✅ | URL ของหน้าเว็บ ใช้สร้าง success/return URL, ลิงก์ video call และเป็น origin เดียวที่ CORS อนุญาต |
| `KEEP_ALIVE_URL` | – | URL ที่ cron ยิง `/health` ถ้าไม่ตั้งจะใช้ `RENDER_EXTERNAL_URL` |
| `KEEP_ALIVE` | – | `true` = เปิด cron กันหลับ (production เท่านั้น) ค่าเริ่มต้น `false` |
| `POLAR_ACCESS_TOKEN` | – | สร้าง checkout (ถ้าไม่มี checkout จะตอบ 503) |
| `POLAR_WEBHOOK_SECRET` | – | ตรวจลายเซ็น Polar webhook |
| `POLAR_CHECKOUT_PRODUCT_ID` | ✅ (UUID) | product กลางใน Polar |
| `POLAR_API_BASE` | – | ค่าเริ่มต้น `https://api.polar.sh` (เปลี่ยนเป็น sandbox ได้) |
| `STREAM_API_KEY`, `STREAM_API_SECRET` | ✅ | แชทและวิดีโอ |
| `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` | ✅ | รูปสินค้า |
| `SENTRY_DSN` | – | ถ้าไม่ใส่ จะไม่เปิด Sentry |
| `PORT`, `NODE_ENV` | – | ค่าเริ่มต้น `3001`, `development` |

> `.env.example` มีครบทุกตัวแล้ว แต่ต้องเติมค่าเอง ถ้าเว้น `FRONTEND_URL` หรือ `POLAR_CHECKOUT_PRODUCT_ID` ไว้ server จะไม่ขึ้น เพราะเป็นตัวบังคับ
> ระวัง `SENTRY_DSN=` แบบค่าว่าง: zod ถือว่าเป็น URL ผิดรูปแบบ แล้ว server จะไม่ขึ้น ถ้าไม่ใช้ Sentry ให้ลบบรรทัดนี้ทิ้ง

---

## 14. จุดที่ควรรู้ / อาจต้องแก้ภายหลัง

จุดเหล่านี้เจอระหว่างอ่านโค้ด (ตรวจซ้ำเมื่อ 7 ธ.ค. 2569)

1. ~~**`requireAdmin` (adminController.ts):** ถ้า user ยังไม่ sync โค้ด `user.role` จะพัง~~ (แก้แล้ว: เช็ค `!user` ก่อน และมีเทสต์คุมไว้)
2. **`createVideoInvite`:** ถ้าไม่เจอ `owner` (เช่น user ถูกลบ) `owner.clerkUserId` จะพังเหมือนกัน
3. ~~**ขั้นต่ำของยอดเงิน:** โค้ดกับข้อความ error ไม่ตรงกัน~~ (แก้แล้ว: ใช้ `MIN_CHECKOUT_SATANG = 2000` คือ ฿20 ตามขั้นต่ำของ Polar และมีเทสต์คุมไว้)
4. **สกุลเงิน:** (แก้แล้ว) ร้านใช้ `thb` อย่างเดียว ค่าเริ่มต้นของ `products.currency` และ seed เป็น `thb` และหน้าเว็บแสดงราคาเป็นบาทเสมอ แต่ checkout ยังไม่ได้อ่านค่า `products.currency`
5. **webhook Polar ที่ไม่มี `checkout_session_id`:** จะตอบ 200 แต่ไม่สร้าง order และไม่มี log
6. **`checkout_sessions` ที่ไม่ได้จ่าย:** ค้างอยู่ใน DB ตลอด ยังไม่มีงานลบทิ้ง

---

## ลำดับการอ่านโค้ดที่แนะนำ

1. `src/db/schema.ts` ดูว่ามีข้อมูลอะไรบ้าง
2. `src/index.ts` ดูว่า server ประกอบกันอย่างไร
3. `src/webhooks/clerk.ts` ดูว่า user เข้ามาในระบบอย่างไร
4. `src/controllers/productController.ts` controller ที่ง่ายที่สุด
5. `src/controllers/checkoutController.ts` → `src/webhooks/polar.ts` flow การซื้อ (สำคัญที่สุด)
6. `src/controllers/orderController.ts` + `streamController.ts` ดู order และแชท
7. `src/controllers/adminController.ts` หลังบ้าน admin
