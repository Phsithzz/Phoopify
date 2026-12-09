# Phoopify Web: การทำงานของ Frontend

เอกสารนี้อธิบายว่า frontend (`phoopify-web`) ทำงานอย่างไร ตั้งแต่เปิดเว็บ เลือกสินค้า จ่ายเงิน ไปจนถึงแชทและ video call กับซัพพอร์ต
ควรอ่านคู่กับ `phoopify-api/BACKEND_WORKFLOW.md` เพราะเกือบทุกหน้าเรียก API ฝั่งนั้น

---

## 1. ภาพรวมเทคโนโลยี

| เรื่อง | ใช้อะไร | ดูที่ไหน |
|---|---|---|
| UI | React 19 + Vite | `src/main.jsx`, `src/App.jsx` |
| Routing | `react-router` | `src/App.jsx` |
| ดึงข้อมูลจาก API | TanStack Query (`useQuery`, `useMutation`) | `src/hooks/*` |
| เรียก API | `fetch` ห่อด้วย `apiFetch()` | `src/lib/api.js` |
| ตะกร้าสินค้า | Zustand + `persist` (เก็บใน localStorage) | `src/store/cart.js` |
| Login | Clerk (`@clerk/react`) | `main.jsx`, `Navbar.jsx` |
| แชท | Stream Chat (`stream-chat-react`) | `useOrderChatPage.js` |
| Video call | Stream Video (`@stream-io/video-react-sdk`) | `useOrderVideoPage.js` |
| รูปสินค้า | ImageKit (อัปโหลดตรง + ย่อรูปผ่าน URL) | `src/lib/imagekit*.js` |
| Style | Tailwind CSS 4 + daisyUI | `src/index.css` |
| เก็บ error | Sentry (`@sentry/react`) | `main.jsx`, `lib/api.js` |

---

## 2. โครงสร้างโฟลเดอร์

```
phoopify-web/src
├── main.jsx        ← จุดเริ่ม: Sentry.init + ครอบ Provider ทั้งหมด
├── App.jsx         ← กำหนด route ทั้งหมด
├── pages/          ← 1 ไฟล์ = 1 หน้า (ส่วนใหญ่มีแค่ JSX)
├── hooks/          ← logic ของแต่ละหน้า (ดึงข้อมูล, state, เรียก API)
├── components/     ← ชิ้นส่วนที่ใช้ซ้ำ (Navbar, การ์ดสินค้า, skeleton, ฟอร์ม admin)
├── lib/            ← apiFetch, อัปโหลดรูป ImageKit, สร้าง URL รูปที่ย่อแล้ว
├── store/cart.js   ← state ของตะกร้า (Zustand)
└── utils/format.js ← จัดรูปแบบราคา (บาท) และวันที่
```

**รูปแบบที่ใช้ทั้งโปรเจกต์:** แยก logic ออกจาก UI
`pages/XxxPage.jsx` (แสดงผล) → `hooks/useXxxPage.js` (ดึงข้อมูล/จัดการ state) → `lib/api.js` → Backend

ตัวอย่าง: `OrdersPage.jsx` เรียก `useOrdersPage()` ได้ `{ orders, isLoading, error, staff }` แล้วนำไปแสดงผลอย่างเดียว

---

## 3. ตอนเปิดเว็บ (`main.jsx` → `App.jsx`)

```mermaid
flowchart TD
    A["เปิดเว็บ → index.html → main.jsx"] --> B["โหลดฟอนต์ IBM Plex + index.css"]
    B --> C["Sentry.init()<br/>เก็บ error, trace, session replay"]
    C --> D["render ชั้นของ Provider"]
    D --> P1["ClerkProvider<br/>(ระบบ login)"]
    P1 --> P2["SentryUserSync<br/>บอก Sentry ว่าใคร login"]
    P2 --> P3["QueryClientProvider<br/>(cache ข้อมูล API)"]
    P3 --> P4["BrowserRouter"]
    P4 --> P5["Sentry.ErrorBoundary<br/>(ถ้า render พังจะแสดง SentryErrorFallback)"]
    P5 --> APP["App.jsx"]
    APP --> Q{"Clerk โหลดเสร็จ?<br/>useAuth().isLoaded"}
    Q -->|ยัง| L["PageLoader"]
    Q -->|เสร็จ| R["Layout (Navbar + main + Footer)<br/>+ Routes"]
```

สิ่งที่ควรรู้

- **รอ Clerk โหลดก่อน:** `App.jsx` แสดง `PageLoader` จนกว่า `isLoaded` เป็น true ถ้าไม่รอ `isSignedIn` จะยังเป็น `undefined` และ route ที่ต้อง login จะ redirect ไปหน้าแรกผิดๆ
- **ลำดับ Provider มีผล:** ทุก hook ใช้ `useAuth()` (ต้องอยู่ใต้ `ClerkProvider`) และ `useQuery()` (ต้องอยู่ใต้ `QueryClientProvider`)
- **`tracePropagationTargets`:** Sentry จะแนบ trace header ไปกับ request ที่ยิงไป API เท่านั้น จึงต่อ trace จาก frontend ไป backend เป็นเส้นเดียวกันใน Sentry ได้

---

## 4. Routes ทั้งหมด (`App.jsx`)

| Path | หน้า | ต้อง login | หมายเหตุ |
|---|---|:-:|---|
| `/` | `HomePage` | – | รายการสินค้า กรองหมวดด้วย `?category=` |
| `/product/:slug` | `ProductDetailPage` | – | รายละเอียดสินค้า + ปุ่มใส่ตะกร้า |
| `/cart` | `CartPage` | – | ดูตะกร้าได้เลย แต่ต้อง login ก่อนกด checkout |
| `/checkout/return` | `CheckoutReturnPage` | – | Polar redirect กลับมาหน้านี้หลังจ่ายเงินสำเร็จ |
| `/orders` | `OrdersPage` | ✅ | รายการ order |
| `/orders/:id` | `OrderDetailPage` (layout) | –* | มี route ลูก 2 ตัว (ใช้ `<Outlet>`) |
| └ `/orders/:id` (index) | `OrderSummaryPage` | | สรุปรายการสินค้าใน order |
| └ `/orders/:id/chat` | `OrderChatPage` | | แชทซัพพอร์ต (order ต้อง paid) |
| `/orders/:id/call` | `OrderVideoPage` | ✅ | ห้อง video call |
| `/admin` | `AdminProductsPage` | ✅ + admin | จัดการสินค้า |
| `/demo-sentry` | `SentryDemoPage` | – | หน้าทดลองยิง event ไป Sentry |

\* `/orders/:id` ไม่ได้ครอบ `isSignedIn` ไว้ใน route ถ้ายังไม่ login API จะตอบ 401 และหน้าจะแสดง "Order not found"

**การกันหน้าที่ต้อง login:** ใช้ `isSignedIn ? <Page/> : <Navigate to="/" replace/>`
**การกันหน้า admin:** ทำ 2 ชั้น
1. Frontend: `AdminProductsPage` เช็ค `meData.user.role !== "admin"` แล้ว redirect กลับหน้าแรก (ช่วยแค่เรื่อง UX)
2. Backend: `requireAdmin` เป็นตัวกันจริง ถึงคนจะแก้โค้ดฝั่ง browser ก็เรียก API ของ admin ไม่ได้

---

## 5. การเรียก API (`lib/api.js`)

ทุก request ไป backend ผ่านฟังก์ชัน `apiFetch(path, { getToken, method, body })`

```mermaid
flowchart TD
    A["apiFetch('/api/orders', { getToken })"] --> B{"มี getToken?"}
    B -->|มี| C["await getToken() จาก Clerk<br/>ใส่ header Authorization: Bearer ..."]
    B -->|ไม่มี| D
    C --> D["fetch(VITE_API_URL + path)"]
    D -->|network error| E["Sentry.captureException + throw"]
    D --> F["res.json() + บันทึก breadcrumb ให้ Sentry"]
    F --> G{"res.ok?"}
    G -->|ใช่| H["return data"]
    G -->|ไม่| I["throw new Error(data.error)<br/>ถ้าเป็น 5xx ส่งเข้า Sentry ด้วย"]
```

- **`getToken`** มาจาก `useAuth()` ของ Clerk ส่งไปเฉพาะ endpoint ที่ต้อง login ส่วน endpoint สาธารณะ เช่น `/api/products` ไม่ต้องส่ง
- **`VITE_API_URL`**
  - ตอน dev: ใส่ URL ของ backend เช่น `http://localhost:3001`
  - บน Vercel (เว็บจริงตั้งแต่ 9 ธ.ค. 2569): `https://phoopify.onrender.com` API จึงอยู่คนละโดเมนกับหน้าเว็บ และ API ต้องเปิด CORS ให้ `FRONTEND_URL`
  - ใน Docker image: ตั้งเป็นค่าว่าง แล้ว frontend จะเรียก `/api/...` บนโดเมนเดียวกัน (Express เสิร์ฟทั้งเว็บและ API) สำเนานี้ยังเปิดได้ที่ `phoopify.onrender.com`
- **`Accept: application/json`** ทุก request ส่ง header นี้ เพราะตอน API บน Render หลับอยู่ request ที่ดูเหมือนการเปิดหน้าเว็บจะได้หน้า HTML "Application loading" ของ Render แทน ส่วน request ที่ขอ JSON จะถูกรอจน server ตื่น
- **`ServerWakeNotice`** (ใน `Layout`) ถ้ามี query ที่ยังโหลดไม่เสร็จเกิน 4 วินาที จะขึ้นข้อความบอกว่า server กำลังตื่น ใช้เวลาประมาณ 1 นาที
- เมื่อ API ตอบ error ข้อความใน `data.error` จะกลายเป็น `error.message` แล้ว `useQuery` จะเก็บไว้ใน `error`

---

## 6. การจัดการข้อมูล: TanStack Query และ Zustand

ข้อมูลในแอปแบ่งเป็น 2 แบบ

| แบบ | ตัวอย่าง | เครื่องมือ |
|---|---|---|
| **Server state** (ข้อมูลจริงอยู่ใน DB) | สินค้า, order, ข้อมูล user | TanStack Query |
| **Client state** (มีแค่ใน browser) | ตะกร้า | Zustand + localStorage |

### Query keys ที่ใช้

| queryKey | API | ใช้ที่ |
|---|---|---|
| `["me"]` | `GET /api/me` | Navbar, OrdersPage, OrderChat, AdminProducts |
| `["products", category]` | `GET /api/products?category=` | HomePage |
| `["products"]` | `GET /api/products` | CartPage (ใช้หาข้อมูลสินค้าในตะกร้า) |
| `["product-categories"]` | `GET /api/products/categories` | HomePage |
| `["product", slug]` | `GET /api/products/:slug` | ProductDetailPage |
| `["orders"]` | `GET /api/orders` | OrdersPage |
| `["order", id]` | `GET /api/orders/:id` | OrderDetailPage, OrderVideoPage |
| `["admin", "products"]` | `GET /api/admin/products` | AdminProductsPage |

- **`["me"]` ใช้ key เดียวกันหลายที่:** TanStack Query จะยิง request แค่ครั้งเดียวแล้วแชร์ cache ให้ทุก component ใช้ `role` จาก key นี้ตัดสินว่าจะแสดงเมนู Admin, ป้าย Support หรือปุ่มส่ง video invite หรือไม่
- **`enabled: isSignedIn`:** query ที่ต้อง login จะยังไม่ยิงจนกว่าจะ login แล้ว
- **`invalidateQueries`:** หลังแก้ข้อมูล (เช่น admin บันทึกสินค้า) จะสั่งให้ query ที่เกี่ยวข้องดึงข้อมูลใหม่ หน้าร้านจะได้แสดงข้อมูลล่าสุด

### ตะกร้า (`store/cart.js`)

```js
items: [{ productId, quantity }]   // เก็บแค่ id กับจำนวน ไม่เก็บราคา
addItem(productId, qty) / removeItem(productId) / setQty(productId, qty) / clear()
```

- `persist` เก็บตะกร้าไว้ใน `localStorage` (key `northwind-cart`) รีเฟรชหน้าแล้วตะกร้ายังอยู่
- **ไม่เก็บราคาในตะกร้า** เพราะราคาอาจเปลี่ยน ตอนแสดงผล `useCartPage` จะดึง `/api/products` มาจับคู่ด้วย `productId` ส่วนตอน checkout backend จะคำนวณราคาใหม่จาก DB เอง

---

## 7. Flow: เลือกซื้อสินค้า

```mermaid
sequenceDiagram
    participant U as ผู้ใช้
    participant Home as HomePage
    participant PD as ProductDetailPage
    participant Cart as Zustand cart
    participant API

    U->>Home: เปิด /
    Home->>API: GET /api/products/categories
    Home->>API: GET /api/products
    U->>Home: กดหมวด
    Home->>Home: setSearchParams(?category=X)
    Home->>API: GET /api/products?category=X (queryKey เปลี่ยน จึงดึงใหม่)
    U->>PD: กดสินค้า → /product/:slug
    PD->>API: GET /api/products/:slug
    U->>Cart: กด Add to cart → addItem(product.id)
    Cart-->>U: Navbar แสดงจำนวนชิ้นในตะกร้าทันที
```

- หมวดที่เลือกเก็บไว้ใน **URL** (`?category=`) ไม่ได้เก็บใน state จึงแชร์ลิงก์หรือกด back ได้
- ปุ่ม Add to cart มีทั้งใน `CatalogProductCard` (หน้าแรก) และ `ProductDetailPage`

---

## 8. Flow: Checkout และการจ่ายเงิน ⭐

```mermaid
sequenceDiagram
    autonumber
    participant U as ผู้ใช้
    participant CP as CartPage / useCartPage
    participant API as Backend
    participant P as Polar
    participant CR as CheckoutReturnPage

    U->>CP: เปิด /cart
    CP->>API: GET /api/products (หาชื่อ/ราคาของสินค้าในตะกร้า)
    CP-->>U: แสดงรายการ + subtotal (คำนวณฝั่ง browser ไว้แสดงเท่านั้น)
    alt ยังไม่ login
        U->>CP: กด "Sign in to checkout" → Clerk modal
    end
    U->>CP: กด "Checkout securely"
    CP->>API: POST /api/checkout { items: [{productId, quantity}] }
    API-->>CP: { checkoutUrl }
    CP->>P: window.location.href = checkoutUrl (ออกจากเว็บเรา)
    U->>P: กรอกข้อมูลจ่ายเงิน
    P-->>CR: redirect → /checkout/return?checkout_id=...
    CR->>CR: clearCart() + invalidate ["orders"]
    Note over P,API: ในเวลาเดียวกัน Polar ส่ง webhook order.paid ไปที่ backend<br/>backend จึงสร้าง order (ดู BACKEND_WORKFLOW ข้อ 8)
    U->>CR: กด View orders → /orders
```

ประเด็นสำคัญ

- **Frontend ไม่ได้สร้าง order เอง** หน้า `/checkout/return` แค่ล้างตะกร้าและบอกว่า "order จะถูกสร้างหลังยืนยันการจ่ายเงิน" order จริงเกิดจาก webhook ที่ Polar ส่งไป backend
- ถ้า webhook มาช้ากว่าที่ผู้ใช้เปิด `/orders` order อาจยังไม่ขึ้น ต้องรีเฟรชอีกครั้ง
- ถ้ากดยกเลิกบนหน้า Polar จะกลับไปที่ `/cart` (`return_url` ที่ backend ตั้งไว้) และตะกร้ายังอยู่ครบ

---

## 9. Flow: ดู Order

```mermaid
flowchart TD
    A["/orders<br/>useOrdersPage"] -->|"GET /api/orders"| B["แสดงรายการ + OrderPreview (รูปสินค้า)"]
    A -->|"GET /api/me"| S{"staff?"}
    S -->|ใช่| S1["ข้อความ: All store orders"]
    S -->|ไม่| S2["ข้อความ: order ของคุณ"]
    B -->|กด order| C["/orders/:id<br/>OrderDetailPage (layout)"]
    C -->|"GET /api/orders/:id"| D["header: เลข order, วันที่, สถานะ, ยอดรวม"]
    D --> T{"status === paid?"}
    T -->|ใช่| T1["แท็บ Summary + Support chat"]
    T -->|ไม่| T2["แท็บ chat ถูกล็อก + แจ้งเตือน"]
    T1 --> O["&lt;Outlet context={{ order, items, paid }}/&gt;"]
    O --> O1["index → OrderSummaryPage"]
    O --> O2["chat → OrderChatPage"]
```

`OrderDetailPage` ดึงข้อมูล order **ครั้งเดียว** แล้วส่งต่อให้หน้าลูกผ่าน `<Outlet context=...>` หน้าลูกอ่านด้วย `useOutletContext()` จึงไม่ต้องยิง API ซ้ำ

---

## 10. Flow: แชทซัพพอร์ต (`useOrderChatPage`)

```mermaid
sequenceDiagram
    participant Page as OrderChatPage
    participant API as Backend
    participant ST as Stream

    Page->>Page: อ่าน paid จาก useOutletContext()
    alt ยังไม่ paid
        Page-->>Page: แสดง "Complete payment..."
    else paid
        Page->>API: POST /api/orders/:id/stream-channel (สร้างห้อง + เพิ่มตัวเองเป็นสมาชิก)
        Page->>API: POST /api/stream/token
        API-->>Page: { token, apiKey, userId, name }
        Page->>ST: StreamChat.getInstance(apiKey).connectUser(user, token)
        Page->>ST: channel("messaging", "order-:id").watch()
        Page-->>Page: render <Chat><Channel><MessageList/><MessageInput/>
    end
    Note over Page: ออกจากหน้า → cleanup: disconnectUser()
```

- **ทำไมต้องขอ token จาก backend:** การสร้าง token ต้องใช้ `STREAM_API_SECRET` ซึ่งห้ามอยู่ใน browser backend จึงออก token ให้แทน
- **ปุ่ม "Send video call invite"** แสดงเฉพาะ `role` เป็น `support` หรือ `admin` (`canInvite`) กดแล้วจะเรียก `POST /api/orders/:id/video-invite` จากนั้น backend ส่งข้อความที่มีลิงก์ `/orders/:id/call` เข้าห้องแชท
- `useEffect` คืนฟังก์ชัน cleanup ที่ `disconnectUser()` เพื่อตัดการเชื่อมต่อเมื่อออกจากหน้า หรือเมื่อ `id` เปลี่ยน

---

## 11. Flow: Video Call (`useOrderVideoPage`)

```mermaid
sequenceDiagram
    participant Page as OrderVideoPage
    participant API as Backend
    participant SV as Stream Video

    Page->>API: GET /api/orders/:id (เช็คสิทธิ์ + paid)
    Page->>API: POST /api/stream/token
    Page->>SV: new StreamVideoClient({ apiKey, user, token })
    Page->>SV: call("default", "order-:id").join({ create: true })
    Page-->>Page: <StreamVideo><StreamCall> + ปุ่มควบคุม
    Note over Page: กดวางสาย → navigate กลับ /orders/:id/chat<br/>cleanup: call.leave() + disconnectUser()
```

- ใช้ **token ตัวเดียวกับแชท** เพราะ Stream Chat และ Stream Video ใช้ API key/secret ชุดเดียวกัน
- ห้องวิดีโอชื่อ `order-<id>` เหมือนห้องแชท ทุกคนที่เปิดลิงก์เดียวกันจะเข้าห้องเดียวกัน (`create: true` แปลว่าถ้ายังไม่มีห้องจะสร้างให้)

---

## 12. Flow: Admin จัดการสินค้า

```mermaid
sequenceDiagram
    participant A as Admin
    participant Form as AdminProductForm
    participant Hook as useAdminProductsPage
    participant API as Backend
    participant IK as ImageKit

    A->>Hook: เปิด /admin
    Hook->>API: GET /api/me → role ต้องเป็น admin
    Hook->>API: GET /api/admin/products (ยิงหลังรู้ว่าเป็น admin แล้วเท่านั้น)
    A->>Form: กด Add / Edit → เปิด modal
    A->>Form: เลือกรูป (ไม่เกิน 10MB)
    Form->>API: GET /api/admin/imagekit/auth
    API-->>Form: { signature, token, expire, publicKey }
    Form->>IK: POST upload.imagekit.io (FormData)
    IK-->>Form: { url, fileId } → เก็บไว้ใน state ของฟอร์ม
    A->>Form: กด Save
    Form->>Form: แปลงราคา: บาท × 100 = priceCents<br/>ถ้าเป็นการแก้ จะส่งเฉพาะฟิลด์ที่เปลี่ยน
    Form->>Hook: saveMutation.mutate({ body, id })
    Hook->>API: POST /api/admin/products หรือ PATCH /:id
    Hook->>Hook: invalidate ["admin","products"], ["products"], ["product-categories"]
```

- **ลบสินค้า:** `window.confirm` ถามก่อน แล้วเรียก `DELETE /api/admin/products/:id` ถ้าสินค้าเคยถูกสั่งไปแล้ว backend ตอบ 409 และหน้าจะแสดง alert ข้อความนั้น
- **slug แก้ไม่ได้** หลังสร้าง (input ถูก `disabled` ตอนแก้ไข) เพราะ slug ใช้เป็น URL ของสินค้า

---

## 13. รูปภาพ (`lib/imagekitUrl.js`)

DB เก็บ URL รูปต้นฉบับแค่ 1 อัน แล้ว frontend จะต่อ **transformation** เข้าไปใน URL ให้ ImageKit ย่อหรือแปลงรูปให้

```
ต้นฉบับ:  https://ik.imagekit.io/<id>/products/shoe.jpg
การ์ด:    https://ik.imagekit.io/<id>/tr:w-800,h-600,c-at_max,q-80,f-auto/products/shoe.jpg
```

ใช้ `imageKitOptimizedUrl(url, IK_PRESETS.catalogCard)` โดยมี preset แยกตามจุดที่แสดง (`catalogCard`, `productHero`, `cartThumb`, `adminThumb` ฯลฯ) ขนาดตั้งไว้ราว 2 เท่าของขนาดที่แสดงจริง เพื่อให้คมบนจอ retina ส่วน `f-auto` ให้ ImageKit เลือกฟอร์แมต เช่น WebP/AVIF ให้เอง ถ้า URL ไม่ใช่ของ ImageKit จะคืน URL เดิม

---

## 14. Sentry ฝั่ง Frontend

| จุด | ทำอะไร |
|---|---|
| `main.jsx` → `Sentry.init` | เก็บ error, performance trace และ session replay (อัดหน้าจอย้อนหลัง) |
| `SentryUserSync` | ใส่ `userId` ของ Clerk ให้ Sentry รู้ว่า error มาจากใคร |
| `Sentry.ErrorBoundary` | ถ้า component พังตอน render จะแสดง `SentryErrorFallback` แทนจอขาว |
| `lib/api.js` | บันทึก breadcrumb ทุก request และส่ง error เมื่อ network ล่มหรือ API ตอบ 5xx |
| `/demo-sentry` | หน้าทดลองยิง log/error ตัวอย่าง |

> ⚠️ ตอนนี้ replay ตั้ง `maskAllText: false`, `maskAllInputs: false` และ `replaysSessionSampleRate: 1.0` ทุก session จะถูกอัดพร้อมข้อความที่ผู้ใช้พิมพ์ เหมาะกับตอนเรียนหรือทดลอง แต่ถ้าใช้จริงควรเปิด mask และลด sample rate

---

## 15. Environment Variables (`phoopify-web/.env`)

| ตัวแปร | ใช้ทำอะไร |
|---|---|
| `VITE_CLERK_PUBLISHABLE_KEY` | ให้ `ClerkProvider` ต่อกับ Clerk |
| `VITE_API_URL` | URL ของ backend (บน Vercel = `https://phoopify.onrender.com`, ใน Docker image ตั้งเป็นค่าว่าง) |
| `VITE_SENTRY_DSN` | ส่ง error ไป Sentry |
| `VITE_IMAGEKIT_URL_ENDPOINT` | ใช้เช็คว่า URL รูปเป็นของ ImageKit หรือไม่ (กรณีใช้ custom domain) |

ตัวแปรที่ขึ้นต้นด้วย `VITE_` จะถูก **ฝังลงในไฟล์ JS ที่ build ออกมา** และใครก็เปิดดูได้ ห้ามใส่ secret

---

## 16. หน้าไหนเรียก API ตัวไหน

| หน้า / Component | API ที่เรียก |
|---|---|
| Navbar | `GET /api/me` |
| HomePage | `GET /api/products`, `GET /api/products/categories` |
| ProductDetailPage | `GET /api/products/:slug` |
| CartPage | `GET /api/products`, `POST /api/checkout` |
| OrdersPage | `GET /api/orders`, `GET /api/me` |
| OrderDetailPage | `GET /api/orders/:id` |
| OrderChatPage | `GET /api/me`, `POST /api/orders/:id/stream-channel`, `POST /api/stream/token`, `POST /api/orders/:id/video-invite` |
| OrderVideoPage | `GET /api/orders/:id`, `POST /api/stream/token` |
| AdminProductsPage | `GET /api/me`, `GET/POST/PATCH/DELETE /api/admin/products`, `GET /api/admin/imagekit/auth` |

---

## 17. จุดที่ควรรู้ / อาจต้องแก้ภายหลัง

จุดเหล่านี้เจอระหว่างอ่านโค้ด ยังไม่ได้แก้อะไรในโค้ด

1. **`useCartPage.checkout()` ไม่มี `try/catch`:** ถ้า `POST /api/checkout` error (เช่น ยอดต่ำกว่าขั้นต่ำ หรือมีสินค้าที่ปิดขายแล้ว) ปุ่มจะหมุน "Opening checkout…" ค้างไปตลอด และผู้ใช้ไม่เห็นข้อความ error
2. **`/orders/:id` ไม่ได้กันด้วย `isSignedIn`** ต่างจาก route อื่นของ order ถ้ายังไม่ login จะเห็น "Order not found" แทนการ redirect
3. **`apiFetch` เรียก `res.json()` ทุกครั้ง:** ถ้า server ตอบเป็น HTML (เช่น 502 จาก proxy) จะได้ error เป็น JSON parse error แทนข้อความที่อ่านเข้าใจ
4. **สกุลเงิน:** ฟอร์ม admin มีค่าเริ่มต้น currency = `usd` แต่ทั้งเว็บแสดงเป็นบาท และ backend เก็บเงินเป็น THB เสมอ (`formatPrice(x, "usd")` ใน OrderDetailPage ส่ง argument ที่ 2 ไปแต่ฟังก์ชันไม่ได้ใช้)
5. **ชื่อที่ตกค้างจาก template:** key ตะกร้าใน localStorage ชื่อ `northwind-cart` และรูปใหญ่ในหน้า `ProductDetailPage` มีลายน้ำเขียน "Northwind" ไม่ใช่ Phoopify (มาจาก `imageKitWatermarkedUrl`)
6. **สินค้าที่ถูกปิดขายแต่ยังอยู่ในตะกร้า** จะแสดงราคาเป็น "-" แต่ยังกด checkout ได้ แล้ว backend จะตอบ 400 (และไปเจอปัญหาข้อ 1)

---

## ลำดับการอ่านโค้ดที่แนะนำ

1. `src/main.jsx` → `src/App.jsx` ดูภาพรวมและ route
2. `src/lib/api.js` ดูว่าคุยกับ backend อย่างไร
3. `src/store/cart.js` ดู state ของตะกร้า
4. `src/hooks/useHomeCatalog.js` + `pages/HomePage.jsx` ตัวอย่างรูปแบบ hook + page ที่ง่ายที่สุด
5. `src/hooks/useCartPage.js` → `pages/CheckoutReturnPage.jsx` flow การซื้อ
6. `pages/OrderDetailPage.jsx` (ดู `<Outlet context>`) → `hooks/useOrderChatPage.js` → `hooks/useOrderVideoPage.js`
7. `hooks/useAdminProductsPage.js` + `components/AdminProductForm.jsx` + `lib/imagekitUpload.js`
