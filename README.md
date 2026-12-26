# InvoiceFlow — Freelancer Invoicing & Payment Tracker

A full-stack web app where **freelancers** create and send invoices to **clients**, record payments, and track what is owed through an **append-only ledger**. **Clients** log in to view and download their invoices. **Admins** audit the platform (read-only over money).

## A. Problem Statement

Freelancers who track money in spreadsheets or simple apps hit the same failures:

- **Editable balances** — anyone (or a bug) can overwrite the "amount owed", and nobody can prove what was changed or when.
- **No audit trail** — when a client disputes a charge, there is no immutable history to point to.
- **Duplicate payments** — a double-click or a retried request records the same payment twice, corrupting the books.
- **Lost invoices** — no single place shows what is sent, partially paid, or overdue.

InvoiceFlow solves this by making every money event a **permanent ledger entry** and computing balances only as the sum of those entries.

## B. Solution & Tech Stack

**Core idea:** there is no editable "balance owed" field. Each event writes an immutable ledger entry:

| Event | Ledger entry |
|---|---|
| Invoice sent | `CHARGE` (DEBIT — client owes more) |
| Payment received | `PAYMENT` (CREDIT — client owes less) |
| Invoice voided | `REVERSAL` (cancels an earlier entry) |

Amount owed = sum of entries. Mongoose hooks protect ledger entries against ordinary model updates and deletes (covered by tests). Payment retries are idempotent and invoice mutations are serialized within one server process. This prototype is not ready for production financial data without durable transactions, operational backups and a separate security review.

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18, Vite, React Router v7 | Fast dev server, SPA routing with role-based guards |
| Styling | Hand-rolled CSS (design tokens in `:root`) | Zero dependencies, small bundle |
| Backend | Node.js, Express | Simple, ubiquitous, easy to reason about |
| Database | MongoDB + Mongoose | Documents fit the domain; schema hooks enforce ledger immutability |
| Auth | JWT in an HttpOnly cookie (+ Bearer fallback), bcryptjs | Cookie is unreadable to JS → XSS can't steal the session; `tokenVersion` revokes all sessions |
| Security | helmet, cors, express-rate-limit, cookie-parser | Standard hardening |
| Money | Integers in paise everywhere | No floating-point rounding errors; converted only at the API edge and in the UI |
| PDF | PDFKit | Streams invoice PDFs with totals, status stamp and payment history |
| Email | Nodemailer (optional) | Fails safely — logs and skips when not configured |
| Tests | Node built-in test runner + Supertest | Zero-config, fast integration tests over real HTTP + MongoDB |

**Architecture:**

```
React SPA (5173) ──proxy /api──> Express API (3000) ──> MongoDB
                                  │  auth middleware (JWT cookie, tokenVersion, suspension check)
                                  │  role middleware (FREELANCER / CLIENT / ADMIN)
                                  │  services: invoice, ledger, analytics, pdf, email
                                  │  utils: money (paise), lock (per-invoice mutex)
                                  └─ ledger writes are append-only; balances are computed, never stored
```

## C. How to Run

**Prerequisites:** Node.js 22.12+, MongoDB running locally (or an Atlas URI).

```bash
# 1. Install
npm install          # root (concurrently)
npm run install:all  # backend + frontend

# 2. Environment
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env   # only needed if not using the Vite proxy

# 3. Seed demo data
npm run seed         # idempotent; only for local development
# To wipe a disposable development database and reseed:
# INVOICEFLOW_ALLOW_DEMO_RESET=true npm run seed:reset

# 4. Run
npm run dev          # backend on :3000, frontend on :5173 (Vite proxies /api)

# 5. Tests (uses invoiceflow_test database)
npm test
```

**Demo credentials (after seeding, for local development only):**

Do not seed a public or production deployment with these credentials. Use a separate database for development and tests.

| Role | Email | Password |
|---|---|---|
| Admin | admin@invoiceflow.test | admin123 |
| Freelancer | alice@invoiceflow.test | freelancer123 |
| Client | bob@invoiceflow.test | client123 |

## D. Actors / Roles

| Role | Can | Cannot |
|---|---|---|
| **Freelancer** | Manage own clients (optional client logins), create/edit/delete/send/void own invoices, record payments, view statements & analytics, download own PDFs | See anyone else's data; edit anything after send; edit/delete ledger entries |
| **Client** | View own invoices (only `SENT` and later), download own PDFs, see balance & payment history | See drafts, other clients' invoices, or any data not addressed to them |
| **Admin** | Platform overview, user directory with search/filter, suspend/reactivate users, read-only invoice audit | Modify any invoice, payment, or ledger entry; suspend self or other admins |
| **Public** | Register as `FREELANCER` or `CLIENT`; log in | Reach any data endpoint without a valid, non-suspended session |

## E. Actor-wise API docs

All routes are prefixed `/api`. Auth uses the HttpOnly `token` cookie (or `Authorization: Bearer <jwt>`). Errors: `{ message, errors? }`.

### Public / Auth
| Method | Path | Role | Example body → response |
|---|---|---|---|
| POST | `/auth/register` | public | `{name,email,password,role:"FREELANCER"}` → `201 {user}` |
| POST | `/auth/login` | public | `{email,password}` → `200 {user}` + HttpOnly cookie |
| POST | `/auth/logout` | auth | → `200 {message}` |
| GET | `/auth/me` | auth | → `200 {user}` |
| POST | `/auth/logout-all` | auth | bumps `tokenVersion`, revoking all sessions |
| POST | `/auth/change-password` | auth | `{currentPassword,newPassword}` |

### Freelancer — Clients
| Method | Path | Purpose |
|---|---|---|
| POST | `/clients` | create client (`createLogin:true` → temp password, shown once) |
| GET | `/clients` | list own (`?archived`) |
| GET / PUT | `/clients/:id` | details / update |
| PATCH | `/clients/:id/archive` | archive/unarchive `{archived}` |
| GET | `/clients/:id/statement` | paginated ledger statement `?startDate&endDate&page&limit`, running balance per entry; date-only filters are UTC calendar days and include the full end date |

### Freelancer — Invoices & payments
| Method | Path | Purpose |
|---|---|---|
| POST | `/invoices` | create draft — server computes subtotal/tax/total from items |
| GET | `/invoices` | list own `?status&client&page&limit`, includes computed `isOverdue` |
| GET | `/invoices/:id` | detail + payments + ledger entries |
| PUT / DELETE | `/invoices/:id` | edit / delete — **DRAFT only** (else `409`) |
| POST | `/invoices/:id/send` | DRAFT→SENT, writes one `CHARGE`; re-send → `409` |
| POST | `/invoices/:id/void` | →VOID, writes `REVERSAL`; blocked if completed payments exist |
| POST | `/invoices/:id/payments` | `{amount,method,reference,idempotencyKey}` — idempotent, overpayment → `400`, concurrency-safe |
| GET | `/invoices/:id/pdf` | streams PDF (`application/pdf`, `INV-0001.pdf`) |

Example — record a ₹2,000.00 payment:
```
POST /api/invoices/<id>/payments
{ "amount": 200000, "method": "UPI", "reference": "TXN-1", "idempotencyKey": "uuid-1" }
→ 200 { payment, remainingBalance: 425400, invoiceStatus: "PARTIALLY_PAID" }
```
Replaying the same `idempotencyKey` returns the original payment with `200` and creates nothing.

### Freelancer — Analytics
| Method | Path | Purpose |
|---|---|---|
| GET | `/analytics/summary?months=6` | KPIs, monthlyRevenue, statusBreakdown, topClients, overdueInvoices (amounts in paise) |

### Client portal
| Method | Path | Purpose |
|---|---|---|
| GET | `/invoices` | own invoices, drafts hidden. Use `?page=1&limit=100&includePayments=true` for completed payments on that page only |
| GET | `/invoices/:id` | own invoice detail (draft → `403`) |
| GET | `/invoices/:id/pdf` | own PDF |

### Admin (read-only over money)
| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/overview` | users by role, invoices by status, total invoiced/collected (from ledger) |
| GET | `/admin/users` | `?search&role&status&page&limit` |
| PATCH | `/admin/users/:id/status` | `{status:"SUSPENDED"|"ACTIVE"}` — not self, not admins; suspension bumps `tokenVersion` so old tokens die immediately |
| GET | `/admin/invoices` | read-only audit list |

### Health
`GET /health` → `{status:"ok", db:"connected"}`

## Assumptions

- **Void policy:** an invoice with completed payments **cannot be voided** (refund flow is out of scope); a sent-but-unpaid invoice can be voided, which posts a `REVERSAL` for the charge.
- **Client login flow:** the freelancer may tick "create client login"; the backend creates a `CLIENT` user with a random temp password shown **once** to the freelancer (email if configured).
- **Currency:** INR only, stored as integer paise; conversion happens at the API edge and in the UI.
- **Overdue** is never stored — computed on read from `dueDate` vs today for `SENT`/`PARTIALLY_PAID` invoices.
- **Client "I've paid" note** is out of scope (ledger changes only via freelancer-recorded payments).

## Test coverage

`npm test` (backend integration and unit tests):

- **Auth** — register, login, wrong password, HttpOnly cookie, duplicate email, invalid role
- **Authorization** — cross-freelancer and cross-client access → `403`/`404`; non-admin on `/admin/*` → `403`
- **Invoices** — server-side total calculation with tax & rounding, gap-free sequential numbering, DRAFT-only edit/delete (`409`)
- **Payments** — partial/full, overpayment rejection, idempotency, append-only reversals and parallel payments in one process
- **Ledger** — update/delete attempts throw (immutability hooks); void creates `REVERSAL`; statement running balance matches invoice balances
- **Analytics** — KPIs match manual sums; drafts excluded; empty state for new freelancer
- **Admin** — overview, user filters, suspend → token immediately rejected, self/admin suspension guards

For frontend checks, run `npm --prefix frontend test -- --run` and `npm --prefix frontend run build`. Existing ledgers created before the reversal fixes require a separate reconciliation; upgrading code does not rewrite existing ledger entries.

## Contributing

Bug reports, reproducible examples, tests, and focused improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, safe test isolation, and pull request guidance.

## License

InvoiceFlow is released under the [MIT License](LICENSE). Third-party dependencies retain their own licenses.

## Invoice management

- In **Invoices**, search by client name or invoice number. Filters use inclusive UTC issue dates and invoice totals in rupees. Select rows on the current page to export CSV or a ZIP of PDFs. Changing pages or filters clears the selection.
- **Duplicate** starts a separate draft with a blank due date and no schedule. **My templates** stores reusable line items, rates, terms and branding. Uploaded PNG and JPEG images are resized on a white background for the PDF.
- Unsubmitted changes and named templates are stored in the current browser profile under the account ID. They can include signatures and persist after logout. Use a private device. **Discard changes** removes the current recovery copy. **Create draft** or **Save changes** saves the invoice on the server.
- The server rounds each line in paise, subtracts the percentage discount and applies tax to the discounted subtotal. Payment terms are printed instructions. The due date controls reminders.
- Weekly, monthly and yearly schedules start on first send. The server checks at startup and every minute, catching up one missed period per schedule per check. Months with fewer days use the last day and return to the original day when available. Each occurrence creates a draft with a fresh number and the original issue-to-due interval. Review and send each draft manually. Use **Active schedules** to open the original and stop future drafts. Voiding the original also stops the schedule.

## Clients and payments

Open **Payments** to search by invoice, method, reference or client and filter by payment status. Select a client name to see their contact information, invoice balances, monthly revenue, payments and statement. Both parties can download PDF receipts for completed payments. Reversed payments have no downloadable receipt.

The client portal offers **Outstanding** and **Overdue** filters. Open an invoice to see its remaining balance, payment instructions and timeline. The amount in a downloaded PDF is a snapshot. Check the portal before paying.

### Optional configuration

Configure these values in the local backend/.env and restart the backend. Leave them blank for the offline demo. Never commit credentials or put them in frontend variables.

- **Email** uses the existing Gmail transport with EMAIL_USER and EMAIL_PASS. When configured, the client receives an invoice email on send and a receipt for each new partial or full payment, including Razorpay captures. Duplicate confirmations do not resend receipts. Delivery is best effort. An email failure does not undo payment or trigger automatic retries. On an open invoice, select **Enable reminders** to opt in. The backend checks at startup and every 15 minutes. It sends at most one reminder per stage, starting three days before the due date, on the date, one day later and seven days later (UTC). If a stage was missed, only the current stage is eligible. Paid and void invoices, archived clients and suspended freelancers are skipped. New recurring drafts require separate opt-in.
- **Merchant** uses PAYMENT_FREELANCER_ID, the MongoDB User ID of the freelancer who owns the configured payment accounts. This installation supports one configured merchant. Other freelancers can still record payments manually.
- **UPI** uses UPI_ID for that freelancer's verified payment address. Open INR invoices show a QR code in the portal and PDF. Confirm the transfer independently before recording a manual UPI payment.
- **Razorpay** uses RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Start with test credentials and automatic capture. Configure payment.captured delivery to the public HTTPS endpoint at /api/razorpay/webhook and set the matching RAZORPAY_WEBHOOK_SECRET separately. See [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test/). Checkout uses the full remaining INR balance. The server checks order ownership, signatures, capture status, currency and amount before posting a payment. Signed webhooks allow confirmation if the checkout window closes. A provider payment ID is recorded only once.
- **Reconciliation** remains manual for refunds, disputes and captured amounts that exceed a changed balance. Check Razorpay before retrying an unconfirmed payment. A ledger reversal does not issue a gateway refund. Use test mode until you have reviewed reconciliation, webhook delivery, database durability and deployment security.

## Expenses and financial reports

- Choose a currency in the header. INR, USD, EUR, GBP, CAD, AUD, SGD and AED are kept separate in lists, totals and reports. No exchange rates are applied. Amounts are stored in hundredths of the invoice currency. The selected currency is saved per browser tab. Invoice detail pages always show the invoice's currency.
- Use Expenses to record purchases already paid. Filter by month, category or vendor, download the filtered CSV, and attach one PDF, JPEG or PNG up to 3 MB per expense. Removing an expense also removes its attachment.
- Reports uses UTC calendar months and years. The management profit estimate uses posted invoice charges excluding billed tax, less void reversals and expenses on their paid date. Collections include invoice tax and subtract payment reversals. Backdating a payment does not change its ledger posting date.
- Receivables ageing and the forecast always use current balances. The forecast groups unpaid amounts due in the next 90 days into three 30-day windows starting today. It assumes timely collection and spending at the rate of the last 90 complete days. It excludes overdue invoices, drafts, future recurring invoices and opening bank balances. Use Export CSV for the figures or Print / PDF for a printable report.
- The INR editor offers GST fields for a single HSN/SAC classification and rate, with either CGST plus SGST or IGST. Entries are format checked only. Confirm tax treatment and invoice details before sending. Reverse charge, multiple tax rates, e-invoicing and return filing are outside this feature. See [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html).

## Workspace features

- Open **Search** or press Ctrl+K / Command+K. Results are limited to the current role and workspace. Search pages, invoice numbers, descriptions and payment references. Freelancers can also find clients and expense vendors. Admins can search users.
- Open the bell to refresh recent events and mark them read. The dashboard **Customize** button saves visible widgets per person and workspace.
- Open the gear for your business name, address, phone, currency and payment defaults. New drafts snapshot business contact details. A new original invoice uses the selected currency and profile defaults. Previously saved drafts keep their own details.
- Under **Team access**, add another existing freelancer by account email. Access takes effect immediately without an email invitation. Every member can read all workspace records and download attachments. Billing, client management, payments and expense changes require separate grants. Only the owner can manage access or edit the profile. Members can reload to see the workspace picker. Revocation blocks further requests, but cannot recall downloaded files, local templates or previously viewed data.
- The admin **Audit history** shows the last 100 authenticated write requests and 24-hour activity counts, including denied actions. It records the actor, workspace, route, response status and time. It excludes draft suggestions, request bodies, reads, unauthenticated attempts and background jobs. This is an operational activity log, not a tamper-proof compliance archive.
- **Suggest description** in the editor and **Draft reminder** on an open invoice generate editable text. Without a model, the assistant ranks prior descriptions in this workspace and offers templates. For generative drafting, run Ollama on the backend host, set OLLAMA_MODEL to an installed local model in backend/.env, and restart the API. The server sends the context to the [Ollama generate endpoint](https://docs.ollama.com/api/generate) on 127.0.0.1:11434. Review before applying or copying. Drafting never sends email.
- For installation, serve the frontend production build over HTTPS or localhost and route /api to the backend. Use the browser's install option where supported. The production service worker caches only public icons, the manifest and reconnect page. Financial records require a connection. The draft editor and templates retain their own browser storage as described above.
