<div align="center">

# 🛒 Smart Self-Checkout

### Scan it. Pay it. Walk out.

A full-stack retail self-checkout system: shoppers scan products with their phone camera and pay in seconds, while store staff manage inventory, sales, refunds and exit checks from one dashboard.

<br/>

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![JWT](https://img.shields.io/badge/Auth-JWT-FB015B?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![Razorpay](https://img.shields.io/badge/Payments-Razorpay-0C2451?style=for-the-badge&logo=razorpay&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Installable-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)

![Tests](https://img.shields.io/badge/tests-25%20passing-brightgreen?style=flat-square)
![Dependencies](https://img.shields.io/badge/dependencies-5-blue?style=flat-square)
![Build step](https://img.shields.io/badge/build%20step-none-lightgrey?style=flat-square)

### 🌐 [Live Demo → smart-self-checkout.onrender.com](https://smart-self-checkout.onrender.com)

<sub>Free hosting: the first visit after a quiet period can take ~50 seconds to wake up.</sub>

[Features](#-features) •
[Screenshots](#-screenshots) •
[Quick start](#-quick-start) •
[Demo](#-try-it-in-2-minutes) •
[API](#-rest-api) •
[How it works](#-how-it-works)

</div>

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### 🧑‍🛒 For shoppers
- 📷 **Scan barcodes** with the phone camera, or tap products
- 🛍️ Live cart with **GST breakdown**
- 💡 **"Frequently bought together"** suggestions
- 💳 Pay by **card, UPI or Razorpay**
- 🧾 **GST invoice** with a signed **QR exit pass**
- 📜 Order history
- 📱 Installable as an app (**PWA**)

</td>
<td width="50%" valign="top">

### 🏪 For store staff
- 📦 **Inventory**: add, edit, restock, product photos
- 🕓 **Stock history** for every change, and who made it
- 📊 **Dashboard**: sales, GST collected, refunds, failed payments
- 🔎 Sales history with filters and **CSV export**
- ↩️ **Refunds** that put the stock back automatically
- 🚪 **Exit check**: scan a receipt QR, which works once only
- 🏷️ Printable **barcode sheet** and **staff accounts**

</td>
</tr>
</table>

### 🛡️ Built to be reliable
| | |
|---|---|
| ⚛️ **No overselling** | Stock is reserved atomically. If two shoppers try to buy the last item, only one gets it. |
| ⏱️ **Payment timeout** | Unpaid orders expire after 10 minutes and their stock is released. |
| 🔐 **Tamper-proof** | Razorpay payments and receipt QR codes are verified with HMAC signatures. |
| 🚦 **Abuse protection** | Rate limits, login lockout, input validation, XSS and CSV-injection escaping. |

---

## 📸 Screenshots

<img src="docs/screenshots/login.jpg" alt="Login page" width="100%"/>

### 🧑‍🛒 Shopper
<table>
<tr>
<td width="50%"><b>Scan &amp; cart</b><br/><img src="docs/screenshots/shopper-cart.jpg" alt="Shopper cart with GST totals" width="100%"/></td>
<td width="50%"><b>Checkout</b><br/><img src="docs/screenshots/checkout.jpg" alt="Card payment form" width="100%"/></td>
</tr>
<tr>
<td width="50%"><b>Payment successful</b><br/><img src="docs/screenshots/payment-success.jpg" alt="Payment success with invoice number" width="100%"/></td>
<td width="50%"><b>GST invoice + QR exit pass</b><br/><img src="docs/screenshots/receipt-qr.jpg" alt="Receipt with CGST/SGST split and QR exit pass" width="100%"/></td>
</tr>
</table>

### 🏪 Store staff
<table>
<tr>
<td width="50%"><b>Dashboard</b><br/><img src="docs/screenshots/vendor-dashboard.jpg" alt="Vendor dashboard with revenue, sales chart and low stock" width="100%"/></td>
<td width="50%"><b>Inventory</b><br/><img src="docs/screenshots/inventory.jpg" alt="Inventory table with stock, GST and actions" width="100%"/></td>
</tr>
<tr>
<td width="50%"><b>Sales history</b><br/><img src="docs/screenshots/sales-history.jpg" alt="Sales history with filters, refunds and CSV export" width="100%"/></td>
<td width="50%"><b>Exit check</b><br/><img src="docs/screenshots/exit-check.jpg" alt="Exit check showing a verified receipt" width="100%"/></td>
</tr>
</table>

---

## 🧰 Tech stack

| Layer | Technology |
|---|---|
| 🎨 **Frontend** | Plain HTML + CSS + JavaScript (`fetch`), no framework and no build step |
| ⚙️ **Backend** | Node.js + Express (REST API) |
| 🗄️ **Database** | MongoDB + Mongoose |
| 🔑 **Auth** | JWT + bcrypt password hashing |
| 💰 **Payments** | Razorpay when keys are set, otherwise a built-in test gateway |
| 📷 **Scanner** | [`html5-qrcode`](https://github.com/mebjas/html5-qrcode), loaded from a CDN |
| 🧪 **Tests** | Node's built-in test runner (`node:test`) |

> Only **5 npm packages**: `express`, `mongoose`, `bcryptjs`, `jsonwebtoken`, `dotenv`.

---

## 🚀 Quick start

**You need:** [Node.js 18+](https://nodejs.org) and [MongoDB](https://www.mongodb.com/try/download/community) running locally, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) database.

```bash
# 1. Get the code
git clone https://github.com/Avinash-Singh-13/smart-self-checkout.git
cd smart-self-checkout

# 2. Install
npm install

# 3. Configure: copy the example settings, then edit .env
cp .env.example .env        # Windows PowerShell:  Copy-Item .env.example .env

# 4. Run
npm start
```

Open **http://localhost:5000**. The first run loads demo data automatically. 🎉

| Command | What it does |
|---|---|
| `npm start` | ▶️ Start the app |
| `npm run dev` | 🔁 Start and auto-restart when code changes |
| `npm run seed` | ♻️ Reset the database to the demo data |
| `npm test` | 🧪 Run the automated API tests (on a separate, temporary database) |

<details>
<summary><b>⚙️ Environment variables</b></summary>
<br/>

| Variable | Required | Description |
|---|:---:|---|
| `PORT` | | Port to listen on (default `5000`) |
| `NODE_ENV` | | `development` or `production` |
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `JWT_SECRET` | ✅ | Long random secret for login tokens (at least 16 characters) |
| `JWT_EXPIRES_IN` | | Login lifetime, e.g. `1d` |
| `STORE_NAME` / `STORE_ADDRESS` / `STORE_GSTIN` | | Printed on receipts |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | | Turns on Razorpay. Leave empty to use the test gateway. |
| `TEST_MONGODB_URI` | | Database used by `npm test` (default: a local `_test` database) |

</details>

<details>
<summary><b>🛠️ Troubleshooting</b></summary>
<br/>

- **`EADDRINUSE: address already in use :::5000`**: the app is already running. Open http://localhost:5000, or stop the other copy first.
- **`Could not start ... MongoDB`**: MongoDB isn't running, or `MONGODB_URI` is wrong.
- **Camera doesn't start**: browsers only allow the camera on `localhost` or `https`.

</details>

---

## 🎮 Try it in 2 minutes

### 👤 Demo accounts
| Role | Email | Password |
|---|---|---|
| 🧑‍🛒 Shopper | `shopper@demo.com` | `password123` |
| 🏪 Vendor (manager) | `vendor@demo.com` | `password123` |

### 💳 Test payment details

<table>
<tr><th>Built-in test gateway</th><th>Razorpay test mode</th></tr>
<tr><td valign="top">

| Input | Result |
|---|---|
| Card `4111 1111 1111 1111` | ✅ Success |
| Card `4000 0000 0000 0002` | ❌ Declined |
| Card `4000 0000 0000 9995` | ❌ Insufficient funds |
| UPI `anything@okbank` | ✅ Success |
| UPI `failure@upi` | ❌ Declined |

Use any future expiry date and any CVV.

</td><td valign="top">

| Input | Result |
|---|---|
| Card `4111 1111 1111 1111` | ✅ Success |
| UPI `success@razorpay` | ✅ Success |
| UPI `failure@razorpay` | ❌ Failure |

[More Razorpay test cards →](https://razorpay.com/docs/payments/payments/test-card-details/)

</td></tr>
</table>

### 🧭 Walkthrough
1. 🧑‍🛒 **Shopper:** tap or scan products, then **Checkout**, then pay with `4111 1111 1111 1111`.
2. 🧾 Open the **receipt**. It shows the GST invoice, the invoice number and the QR exit pass.
3. 🚪 **Vendor → Exit check:** scan the QR, or paste the code, and you get a green ✓. Scan it again and you get a red **"already used"**.
4. ↩️ **Vendor → Sales:** find the order and **Refund** it. The stock goes back. **Export CSV** opens in Excel.
5. 📦 **Vendor → Inventory:** add a product with a photo, restock it, and look at its **History**.
6. ❌ Try a **declined card**. The stock is released, the cart is kept, and the failed attempt shows in sales history.

> 🏷️ **Want to scan with the camera?** Go to Vendor → **Barcodes** to print barcodes for every product.

---

## 💰 Real payments with Razorpay

1. Create a free account at [dashboard.razorpay.com](https://dashboard.razorpay.com) and switch to **Test Mode**.
2. Go to **Account & Settings → API Keys → Generate Test Key**.
3. Add the keys to `.env`, then restart:
   ```env
   RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
   RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxx
   ```
4. Checkout now opens the real Razorpay window, and the server verifies each payment's signature.

> ⚠️ **Test keys** (`rzp_test_…`) never move real money. **Live keys** need Razorpay business verification (KYC).

---

## 📁 Project structure

```
📦 smart-self-checkout
├── 📂 backend
│   ├── server.js          # entry point: DB, web server, background job, clean shutdown
│   ├── app.js             # Express app: security headers, rate limit, routes, static files
│   ├── seed.js            # demo data
│   ├── 📂 config          # MongoDB connection
│   ├── 📂 models          # User, Product, Cart, Transaction, InventoryLog, Counter
│   ├── 📂 middleware      # auth (JWT + roles), errors, validation, rate limiter
│   ├── 📂 services        # business logic
│   │   ├── pricing.js     #   GST + totals
│   │   ├── inventory.js   #   atomic stock changes + history log
│   │   ├── orders.js      #   order life cycle, invoice numbers, receipt QR signing
│   │   └── payment.js     #   Razorpay + test gateway
│   └── 📂 routes          # auth, products, cart, checkout, transactions
├── 📂 frontend
│   ├── index.html         # login / sign-up
│   ├── shopper.html       # scanner, cart, checkout, orders
│   ├── vendor.html        # staff dashboard
│   ├── receipt.html       # printable GST invoice + QR
│   ├── barcodes.html      # printable product barcodes
│   ├── 📂 js              # api.js (shared helpers), shopper.js, vendor.js
│   ├── 📂 css             # "liquid glass" UI
│   └── manifest.json, sw.js, icon.svg   # PWA
├── 📂 docs/screenshots     # images used in this README
├── 📂 tests
│   └── api.test.js        # end-to-end API tests
└── .env.example           # settings template
```

---

## 🔌 REST API

JSON in, JSON out: `{ success: true, ... }` or `{ success: false, message }`.
Protected routes need the header `Authorization: Bearer <token>`.

<details>
<summary><b>🔑 Auth</b></summary>

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | public | Sign up (always as a shopper) |
| POST | `/api/auth/login` | public | Get a JWT (max 5 wrong tries per 15 min) |
| GET / PATCH | `/api/auth/me` | logged in | View / update profile |
| POST | `/api/auth/change-password` | logged in | Change password (logs out other devices) |
| GET / POST | `/api/auth/staff` | vendor | List / create vendor accounts |

</details>

<details>
<summary><b>📦 Products</b></summary>

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| GET | `/api/products?search=&category=` | logged in | List / search |
| GET | `/api/products/barcode/:code` | logged in | Look up by barcode |
| GET | `/api/products/categories` | logged in | Category list |
| POST / PUT / DELETE | `/api/products[/:id]` | vendor | Create / edit / delete |
| POST | `/api/products/:id/restock` | vendor | Atomic `+quantity` |
| POST / DELETE | `/api/products/:id/image` | vendor | Upload / remove photo |
| GET | `/api/products/logs?product=` | vendor | Stock history |

</details>

<details>
<summary><b>🛍️ Cart (shopper)</b></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/cart` | View cart with totals |
| POST | `/api/cart/scan` | Add by barcode |
| PATCH | `/api/cart/:productId` | Change quantity |
| DELETE | `/api/cart/:productId` | Remove an item |
| DELETE | `/api/cart` | Empty the cart |
| GET | `/api/cart/recommendations` | Suggestions |

</details>

<details>
<summary><b>💳 Checkout (shopper)</b></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/checkout/create` | Validate the cart, **reserve stock for 10 min**, create a pending order |
| POST | `/api/checkout/:id/pay` | Pay with the test gateway (card / UPI) |
| POST | `/api/checkout/:id/razorpay-verify` | Razorpay success callback (signature check) |
| POST | `/api/checkout/:id/cancel` | Failure callback / cancel (releases stock) |

</details>

<details>
<summary><b>📊 Orders & reports</b></summary>

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| GET | `/api/transactions/my` | shopper | My orders |
| GET | `/api/transactions/:id` | owner / vendor | One receipt (+ QR code) |
| GET | `/api/transactions?status=&from=&to=&search=&page=` | vendor | Sales history (paginated) |
| GET | `/api/transactions/export` | vendor | CSV download |
| GET | `/api/transactions/stats` | vendor | Dashboard numbers |
| POST | `/api/transactions/:id/refund` | vendor | Refund + restock |
| POST | `/api/transactions/exit-check` | vendor | Verify a receipt QR (once) |

</details>

<details>
<summary><b>🩺 Other</b></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health check (server + database) |
| GET | `/api/config` | Public settings for the frontend |

</details>

**Status codes:** `400` invalid input or empty cart · `401` not logged in · `402` payment failed · `403` wrong role · `404` not found · `409` out of stock, duplicate, or wrong state · `410` payment time ran out · `413` file too large · `429` duplicate scan or too many requests

---

## 🧠 How it works

### 🔄 Order life cycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Pending: create (stock reserved)
    Pending --> Paid: payment ok
    Pending --> Failed: declined (stock released, cart kept)
    Pending --> Expired: 10 min timeout (stock released)
    Paid --> Refunded: refund (stock returned)
```

Stock is reserved **before** payment, so nobody can pay for an item that someone else just bought. Every status change is a single atomic `findOneAndUpdate({ _id, status: 'pending' })`, so an order can't be paid twice, and an expired order can't be paid at all.

<details>
<summary><b>⚛️ No overselling (concurrency)</b></summary>
<br/>

```js
findOneAndUpdate({ _id, stock: { $gte: qty } }, { $inc: { stock: -qty } })
```
The check and the decrease happen in **one atomic step**. If two shoppers try to buy the last item, exactly one succeeds, and an automated test proves it.
</details>

<details>
<summary><b>💳 Payments</b></summary>
<br/>

- **Razorpay:** the server creates an order, the shopper pays in the Razorpay window, and the server checks `HMAC_SHA256(order_id|payment_id, secret)`. Without that check, a browser could fake a "success".
- **Test gateway:** validates card numbers with the **Luhn algorithm**, plus the expiry date, CVV and UPI ID format, and includes decline cards for testing.
</details>

<details>
<summary><b>🧾 GST invoices</b></summary>
<br/>

Each product has a GST rate (0 / 5 / 12 / 18 / 28%). The cart, order and invoice all show **subtotal + GST = total**, and the invoice splits GST into **CGST + SGST**. Name, price and tax are **copied into each order**, so old receipts never change. Invoice numbers (`INV-000001`, …) come from an atomic counter and are only given to paid orders, so there are no gaps.
</details>

<details>
<summary><b>🚪 Receipt QR / exit check</b></summary>
<br/>

The QR code holds `orderId + HMAC signature`. Anyone can read it, but only the server can create a valid one, so an edited QR fails. Each receipt can be used **once** at the exit, enforced by an atomic update on `exitVerifiedAt`.
</details>

<details>
<summary><b>🔐 Security</b></summary>
<br/>

- Passwords are hashed with **bcrypt**. Login tokens stop working after a password change.
- Public sign-up can only create shoppers. Vendor accounts are created by vendors.
- Login and payment attempts are rate-limited, plus a global API limit.
- Input is validated on every route. Regex is escaped in searches, HTML is escaped in the UI (stops XSS), and CSV cells are escaped (stops Excel formula injection).
- Photo uploads accept only PNG, JPEG or WEBP under 1 MB, saved under random file names.
- Security headers are set, and error details are hidden in production.
</details>

<details>
<summary><b>📈 More</b></summary>
<br/>

- **Inventory history:** every stock change is logged with who made it and why (sale, release, restock, edit, refund, delete).
- **Recommendations:** "frequently bought together" is worked out from past paid orders. Remaining slots are filled with in-stock products from the same categories.
- **Duplicate scans:** blocked in the frontend (debounce) and the backend (same code within 2 s returns `429`).
- **Scalability:** the API is stateless (JWT), so you can run several copies behind a load balancer. Indexes cover the common queries, lists are paginated, and business logic lives in services, separate from the routes.
</details>

---

## 🧪 Testing

```bash
npm test
```

The tests start the app against a **separate temporary database** (deleted afterwards), so your real data is never touched. To use a different database, set `TEST_MONGODB_URI`.

| Area | What's covered |
|---|---|
| 🔑 Auth & roles | sign-up rules, validation, login lockout, invalid tokens, role checks, staff accounts, password change |
| 📦 Products | create / edit / delete, unique barcodes, GST rate validation, restock history, photo upload checks |
| 🛍️ Cart | unknown barcode, out of stock, duplicate scans, stock limits, GST totals, recommendations |
| 💳 Checkout | empty cart, stock reservation and release, declined / invalid payments, successful payment, expiry |
| ⚛️ Concurrency | two shoppers racing for the last item |
| 🧾 Orders | receipt access rules, single-use exit check, forged QR codes, refunds |
| 📊 Reports | filters, pagination, CSV export, dashboard stats |

---

<div align="center">

Built with ❤️ using **Node.js**, **Express** and **MongoDB**

⭐ If you found this useful, consider giving it a star!

</div>
