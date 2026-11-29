# InvoiceFlow — Freelancer Invoicing & Payment Tracker

## A. Problem Statement
Freelancer invoicing often fails with spreadsheets or simple apps:
- **No audit trail**: editable balances, duplicate payments, lost invoices
- **No overdue visibility**: clients don't know what's outstanding, freelancers chase unpaid invoices

## B. Solution & Tech Stack
**Core innovation**: Append-only ledger. Every money event is a permanent entry (CHARGE, PAYMENT, REVERSAL). Balance = sum of ledger entries. Cannot edit or delete entries.

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18, Vite, Tailwind | Fast dev, modern UI |
| Backend | Node.js, Express | Simple, familiar |
| Database | MongoDB + Mongoose | Documents match our domain (invoices, ledgers) |
| Auth | JWT + HttpOnly cookie | Secure, standard |
| Money | Integer paise | Avoid floating-point errors |

## C. How to Run
```bash
# Prerequisites
- Node.js 18+
- MongoDB (local or Atlas)

# Install
npm install

# Setup environment
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# Seed demo data
npm run seed

# Run
npm run dev        # Runs both backend:3000 and frontend:5173
npm run test       # Run tests

# Demo credentials
Admin: admin@invoiceflow.test / admin123
Freelancer: alice@invoiceflow.test / freelancer123
Client: bob@invoiceflow.test / client123
```

## D. Actors & Roles
| Role | Responsibilities | Restrictions |
|---|---|---|
| Freelancer | Create clients, invoices, record payments | Cannot access other freelancers' data |
| Client | View/download own invoices, see balance | Cannot create/edit invoices |
| Admin | Platform audit (users, invoices, stats) | Cannot modify financial data |
| Public | View landing page | No access to data |

## E. API Docs
See `docs/API.md`

## Assumptions
- Void policy: An invoice with completed payments cannot be voided. Refund flow is out of scope.
- Client login: Freelancer may create client login, password shown once.
- Currency: INR, stored as paise (integers).