# QR Based Auto Print System - Complete Project Analysis

## Project Structure Overview

```
auto printing/
├── backend/
│   ├── src/
│   │   ├── server.js         # Main Express server with all routes
│   │   ├── config.js         # Configuration from env vars
│   │   ├── models.js         # Model exports
│   │   ├── security.js       # Authentication middleware
│   │   ├── services.js       # Business logic services
│   │   ├── models.test.mjs   # Model tests
│   │   └── services.test.mjs # Service tests
│   ├── models/
│   │   ├── Order.js          # PrintOrder & PrintJob schemas
│   │   ├── Settings.js       # Settings & Pricing schemas
│   │   ├── orderController.js # Unused legacy controller
│   │   └── security.js       # Unused legacy security
│   ├── .env                  # Environment variables (SECRETS PRESENT!)
│   ├── package.json
│   └── README.md
├── frontend/
│   ├── customer/
│   │   ├── index.html        # Customer portal UI
│   │   ├── app.js            # Customer portal logic
│   │   ├── config.js         # API configuration
│   │   ├── style.css         # Customer styles
│   │   └── payment-qr.png    # Fixed UPI QR image
│   └── admin/
│       ├── index.html        # Admin dashboard UI
│       ├── app.js            # Admin dashboard logic
│       ├── config.js         # API configuration
│       └── style.css         # Admin styles
├── print-agent/
│   ├── agent.js              # Windows print agent
│   ├── package.json
│   └── README.md
├── docs/
│   └── API.md
├── render.yaml               # Render deployment config
├── docker-compose.yml
├── package.json              # Root package.json
└── README.md
```

## Current Architecture Analysis

### Backend (Node.js + Express + MongoDB)
- **Single-tenant** architecture - all data stored without tenant isolation
- **Authentication**: HTTP Basic Auth for admin, X-Agent-Token for print agent
- **Models**: PrintOrder, PrintJob, Settings, Pricing
- **API Routes**: `/api/public/*`, `/api/orders/*`, `/api/admin/*`, `/api/agent/*`
- **File Storage**: Local filesystem (or persistent disk on Render)
- **PDF Processing**: pdf-lib for page counting
- **QR Generation**: qrcode library

### Frontend - Customer Portal
- PDF upload with drag-and-drop
- Browser PDF preview via iframe
- Print options: type, paper size, orientation, sides, copies, page range
- Live price calculation via `/api/orders/quote`
- UPI payment with static QR image + UTR entry
- Cash at shop option
- Order tracking by order ID
- Local storage order history

### Frontend - Admin Dashboard
- HTTP Basic Auth login
- Dashboard with stats: today revenue, total orders, pending, completed
- Order management with filters (search, payment status, print status)
- Order actions: approve, reject, cancel, print, download PDF
- Pricing management
- Daily CSV report export
- Auto-refresh every 10 seconds
- Shop QR code display

### Print Agent (Windows)
- Polls `/api/agent/jobs/next` for queued jobs
- Downloads PDF via `/api/agent/jobs/:id/file`
- Prints using `pdf-to-printer` (Windows print driver)
- Reports result via `/api/agent/jobs/:id/result`
- Exponential backoff on errors
- Signal handling for graceful shutdown

---

## IDENTIFIED ISSUES AND PROBLEMS

### 1. CRITICAL - Multi-Tenant Architecture Missing
- **No tenant isolation**: All orders, settings, pricing, agents share single database
- **No tenant model**: No Tenant/CyberCafe collection
- **Cross-tenant data access possible**: Any admin/agent can access all data
- **Single admin account**: Only one admin for entire system
- **Single agent token**: One token for all print agents
- **Single UPI ID**: One UPI for all shops
- **Order codes not tenant-scoped**: SP001 could collide across tenants

### 2. CRITICAL - Security Vulnerabilities
- **Secrets in .env file committed**: Live MongoDB URI, admin password, agent token in repo
- **No password hashing**: Admin password stored in plaintext in env, compared via timingSafeEqual
- **No JWT/session management**: Basic auth sent on every request
- **No rate limiting on auth endpoints**: Brute force possible
- **CORS allows localhost only in dev**: Production origins from env but no validation
- **No input validation on page range**: Could cause DoS via large ranges
- **File upload**: No virus scanning, only MIME type check
- **PDF downloads**: No authorization check on `/admin/orders/:id/file` beyond admin auth

### 3. HIGH - Data Model Issues
- **OrderCode unique index but sparse**: Can have null values, potential duplicates
- **No tenantId field** on any model
- **PrintJob unique orderId**: Prevents reprinting same order (intentional but limiting)
- **Settings/Pricing use hardcoded `_id: 'default'`**: Single global settings
- **No indexes** on frequently queried fields (customerMobile, paymentStatus, printStatus, createdAt)
- **No createdAt/updatedAt timestamps** on Order schema (timestamps: false)
- **No soft delete**: Orders permanently deleted on reject/cancel

### 4. HIGH - Business Logic Issues
- **Race condition in orderCode generation**: `countDocuments + 1` not atomic
- **No payment verification**: Admin "approves" UPI without bank verification
- **No duplicate order prevention**: Customer can submit same quote multiple times
- **Print job status not atomic**: Multiple agents could claim same job (but unique orderId prevents)
- **No order expiration**: Quotes stay forever
- **No pagination** on `/admin/orders` - loads all 500 orders

### 5. MEDIUM - Frontend Issues
- **Customer app.js minified/obfuscated**: Hard to maintain
- **No PDF page thumbnails**: Only iframe preview
- **No page selection UI**: Text input for page range only
- **Static UPI QR image**: Not dynamic per tenant/order amount
- **No loading states** on some actions
- **Admin app.js**: Some inline event handlers, could be cleaner
- **No mobile-first responsive testing evident**
- **No accessibility attributes** on many interactive elements

### 6. MEDIUM - Print Agent Issues
- **No tenant awareness**: Single agent token for all tenants
- **No printer status monitoring**: Assumes printer always available
- **No job prioritization**: FIFO only
- **Temp files in OS temp dir**: Could accumulate on crashes
- **No print quality/settings persistence**: Uses driver defaults
- **Single-threaded**: One job at a time

### 7. LOW - Code Quality
- **Duplicate code**: orderController.js and security.js in models/ unused
- **Inconsistent error handling**: Some try/catch, some not
- **No API versioning**
- **No request validation middleware** (Joi/Zod)
- **No structured logging**
- **No health check dependencies** (MongoDB, disk space)
- **Frontend config.js**: Different patterns in customer vs admin

### 8. DEPLOYMENT - Render Issues
- **render.yaml**: Only 3 services (API, Admin, Customer) - no Super Admin
- **Persistent disk**: Only 1GB for uploads
- **Environment variables**: Many sync: false but no documentation
- **No Super Admin service** defined
- **Frontend origins hardcoded** in render.yaml

---

## REQUIRED CHANGES FOR SAAS UPGRADE

### Phase 1: Foundation & Multi-Tenant Core
1. **Create Tenant model** with: tenantId, name, slug, domain, settings, subscription, status
2. **Add tenantId to ALL models**: PrintOrder, PrintJob, Settings, Pricing, AgentToken
3. **Create SuperAdmin model** with separate authentication
4. **Implement tenant middleware** to derive tenant from:
   - Subdomain (tenant.saas.com)
   - Custom domain (shop.com → tenant lookup)
   - Header (X-Tenant-ID for API)
   - Authenticated user context
5. **Fix unique indexes**: Compound indexes with tenantId
6. **Migrate existing data**: Assign current data to default tenant

### Phase 2: Authentication & Authorization
1. **Replace Basic Auth with JWT** for admin/superadmin
2. **Implement refresh tokens** with httpOnly cookies
3. **Add password hashing** (bcrypt/argon2)
4. **Role-based access**: SuperAdmin, TenantAdmin, PrintAgent
5. **Per-tenant agent tokens**: Unique token per tenant
6. **API rate limiting** per tenant/IP
7. **Session management** with secure flags

### Phase 3: Customer Portal Redesign
1. **Modern dark theme** with cyan/turquoise accents
2. **PDF.js integration** for page thumbnails
3. **Visual page selector** with checkboxes
4. **Select All / Deselect All** buttons
5. **Custom page range input** with validation
6. **Multiple PDF upload** support
7. **Live price calculator** with breakdown
8. **Dynamic UPI QR** per tenant/order amount
9. **Order tracking timeline** with status history
10. **Order history** with reorder
11. **Downloadable receipt** (PDF)
12. **WhatsApp integration** (configurable)
13. **Mobile-first responsive** design
14. **Accessibility** (ARIA, keyboard nav)
15. **Printing remaining time estimation** - Show estimated time to complete based on queue position, pages, and printer speed
16. **Payment refund option** - Allow customers to request refund for failed/cancelled orders with admin approval workflow **directly from customer dashboard**:

**Refund Eligibility (Auto-calculated):**
- Order paymentStatus = `PAID` or `CASH_PAID` **AND**
- Order printStatus = `REJECTED` OR `CANCELLED` OR `PRINT_FAILED` OR `AWAITING_APPROVAL` (before printing starts)
- NOT eligible if: `PRINTING` or `PRINTED` or `UPI_PENDING`/`CASH_PENDING` (payment not confirmed)

**Where Refund Option Appears:**
1. **Order Tracking Page** (after search): 
   - If refund-eligible → Green "Request Refund" button appears **below status badge** (next to "Reorder" button)
   - Shows estimated refund amount (full amount for REJECTED/CANCELLED, partial for PRINT_FAILED based on pages printed)

2. **Order History Table**: 
   - New **"Refund" column** → Shows button "Request" for eligible, badge for pending/approved/rejected/processed
   - Tooltip on hover shows eligibility reason

3. **Refund Modal** (clicking "Request Refund"):
   - Pre-filled: Order ID, Amount, Eligibility reason (e.g., "Order was rejected by admin")
   - Reason dropdown: Wrong file, Duplicate order, Payment failed, Quality issue, Admin rejected, Cancelled by me, Other
   - Optional text field for details
   - Submit → Shows ticket ID (e.g., `REF-SP042-001`)

4. **Refund Status Page** (link from history/tracking):
   - Timeline: Requested → Under Review → Approved/Rejected → Processed
   - Admin notes visible if rejected
   - Expected processing time shown

### Phase 4: Admin Dashboard Redesign
1. **Professional dashboard** with charts (Chart.js/Recharts)
   - Daily/Weekly/Monthly revenue charts
   - Order statistics
   - Payment statistics
2. **Advanced order management**
   - Search by Order ID, Customer, Mobile, UTR, Filename
   - Filters: payment, print status, date range
   - Pagination
   - Bulk actions (approve, reject, cancel, delete)
   - **Delete order** button per row (with confirmation modal): Soft delete by default (marks `deletedAt`, hides from lists), hard delete option for SuperAdmin only. Restricted: cannot delete if order is PRINTING or PRINTED
3. **Dedicated Print Queue page**
   - Queue position, priority
   - Reorder, pause, resume, remove, retry
   - Real-time updates
4. **Payment Management**
   - UPI QR display per order
   - UTR verification workflow
   - Payment pending/approved/rejected lists
   - Verification timestamps
5. **Refund Management**
   - Customer refund requests list
   - Refund approval/rejection workflow
   - Partial/full refund options
   - Refund history with audit trail
6. **Settings management** per tenant
7. **Reports** with CSV/Excel/PDF export

### Phase 5: Super Admin Panel
1. **Separate authentication** (superadmin.saas.com)
2. **Tenant management**
   - List all tenants with status
   - Approve/reject registrations
   - Create/edit/suspend/activate tenants
3. **Subscription management**
   - Monthly/Yearly plans
   - Manual payment tracking
   - Expiry management
4. **Global analytics**
   - Total shops, active, pending, suspended
   - Revenue metrics
   - Usage statistics
5. **Activity logs**

### Phase 6: Print Agent Improvements
1. **Per-tenant agent** with unique token
2. **Agent registration** with tenant
3. **Online/offline status** with heartbeat
4. **Job acknowledgment** protocol
5. **Failure detection** and retry
6. **Duplicate prevention** (idempotency keys)
7. **Printing logs** with timestamps
8. **Printer monitoring** (status, paper, ink - if supported)
9. **Multi-printer support** per tenant

### Phase 7: Notifications
1. **In-app notification system**
2. **Admin notifications**: new order, payment, failed print, agent offline, low stock
3. **Customer notifications**: submitted, verified, approved, printing, completed, rejected
4. **WhatsApp integration** (modular, configurable)

### Phase 8: Inventory & Business Management
1. **Inventory tracking**: Paper stock, inks (CMYK)
2. **Purchase records**: Paper, ink purchases
3. **Expense tracking**: Repairs, other expenses
4. **Low-stock alerts**
5. **Profit calculations** using actual costs

### Phase 9: Reports
1. **Daily/Weekly/Monthly sales reports**
2. **Printing history**
3. **Payment history**
4. **Customer history**
5. **Cancelled/Rejected reports**
6. **CSV, Excel, PDF export**

### Phase 10: Security Hardening
1. **Helmet CSP** configuration
2. **File upload validation**: Magic bytes, size, password protection
3. **Secure file downloads**: Signed URLs, expiration
4. **Audit logging** for sensitive actions
5. **Secrets management**: Remove from repo, use Render secrets
6. **Dependency scanning**

---

## DATABASE SCHEMA CHANGES

### New Collections
```javascript
// Tenant (Cyber Cafe)
{
  _id: ObjectId,
  tenantId: String (unique, slug),
  name: String,
  slug: String (unique, for subdomain),
  customDomain: String (optional),
  adminEmail: String,
  adminPasswordHash: String,
  shopName: String,
  upiId: String,
  upiName: String,
  agentToken: String (unique, per tenant),
  settings: {
    pricing: { bwSingle, bwDouble, colorSingle, colorDouble, minOrder },
    paperSizes: [String],
    printTypes: [String],
    maxFileMb: Number,
    maxCopies: Number
  },
  subscription: {
    plan: 'monthly'|'yearly'|'trial',
    status: 'active'|'expired'|'suspended'|'pending',
    startedAt: Date,
    expiresAt: Date,
    paymentHistory: [{ amount, date, method, reference }]
  },
  branding: {
    logo: String,
    primaryColor: String,
    theme: 'dark'|'light'
  },
  status: 'pending'|'active'|'suspended'|'rejected',
  createdAt: Date,
  updatedAt: Date
}

// SuperAdmin
{
  _id: ObjectId,
  email: String (unique),
  passwordHash: String,
  name: String,
  role: 'superadmin',
  lastLogin: Date,
  createdAt: Date
}

// Notification
{
  _id: ObjectId,
  tenantId: ObjectId,
  userId: ObjectId (admin/customer),
  type: 'order_new'|'payment_submitted'|'payment_verified'|'print_started'|'print_completed'|'print_failed'|'order_rejected'|'agent_offline'|'low_stock',
  title: String,
  message: String,
  data: Object,
  read: Boolean,
  readAt: Date,
  createdAt: Date
}

// Inventory
{
  _id: ObjectId,
  tenantId: ObjectId,
  itemType: 'paper'|'ink_black'|'ink_cyan'|'ink_magenta'|'ink_yellow'|'other',
  name: String,
  unit: String,
  currentStock: Number,
  minStock: Number,
  costPerUnit: Number,
  purchases: [{ qty, cost, date, supplier }],
  usage: [{ qty, orderId, date }],
  createdAt: Date,
  updatedAt: Date
}

// Expense
{
  _id: ObjectId,
  tenantId: ObjectId,
  category: 'repair'|'ink'|'paper'|'electricity'|'rent'|'other',
  description: String,
  amount: Number,
  date: Date,
  receipt: String (file path),
  createdAt: Date
}
```

### Modified Collections
```javascript
// PrintOrder - ADD tenantId, CHANGE orderCode to compound unique, ADD time estimation & refund fields, ADD soft delete
{
  tenantId: ObjectId (required, index),
  orderCode: String (unique per tenant: compound index {tenantId: 1, orderCode: 1}),
  // ... existing fields
  // Printing time estimation
  estimatedPrintTime: Number, // in seconds
  estimatedCompletionAt: Date,
  queuePosition: Number,
  // Refund tracking
  refundRequested: Boolean,
  refundRequestedAt: Date,
  refundReason: String,
  refundStatus: String, // 'none', 'requested', 'approved', 'rejected', 'processed'
  refundAmount: Number,
  refundProcessedAt: Date,
  refundApprovedBy: ObjectId, // SuperAdmin/TenantAdmin reference
  // Soft delete
  deletedAt: Date,
  deletedBy: ObjectId, // Admin who deleted
  deleteReason: String,
  createdAt: Date,
  updatedAt: Date
}

// PrintJob - ADD tenantId, ADD timing fields
{
  tenantId: ObjectId (required, index),
  orderId: ObjectId (ref PrintOrder, unique per tenant),
  // ... existing fields
  // Printing time estimation
  estimatedDuration: Number, // in seconds
  actualDuration: Number, // in seconds
  startedAt: Date,
  completedAt: Date,
  printerSpeed: Number, // pages per minute
}

// Settings/Pricing - ADD tenantId, REMOVE hardcoded _id
{
  tenantId: ObjectId (unique),
  // ... existing fields
}
```

### Indexes Required
```javascript
// PrintOrder
db.printorders.createIndex({ tenantId: 1, orderCode: 1 }, { unique: true })
db.printorders.createIndex({ tenantId: 1, customerMobile: 1 })
db.printorders.createIndex({ tenantId: 1, paymentStatus: 1, printStatus: 1 })
db.printorders.createIndex({ tenantId: 1, createdAt: -1 })
db.printorders.createIndex({ tenantId: 1, customerSubmitted: 1, printStatus: 1 })

// PrintJob
db.printjobs.createIndex({ tenantId: 1, status: 1, createdAt: 1 })
db.printjobs.createIndex({ tenantId: 1, orderId: 1 }, { unique: true })

// Tenant
db.tenants.createIndex({ slug: 1 }, { unique: true })
db.tenants.createIndex({ customDomain: 1 }, { unique: true, sparse: true })
db.tenants.createIndex({ agentToken: 1 }, { unique: true })
db.tenants.createIndex({ adminEmail: 1 }, { unique: true })

// Notification
db.notifications.createIndex({ tenantId: 1, userId: 1, read: 1, createdAt: -1 })

// Inventory
db.inventory.createIndex({ tenantId: 1, itemType: 1 })
```

---

## API CHANGES

### New Endpoints

#### Super Admin
```
POST   /api/superadmin/auth/login
POST   /api/superadmin/auth/refresh
GET    /api/superadmin/dashboard
GET    /api/superadmin/tenants
POST   /api/superadmin/tenants
GET    /api/superadmin/tenants/:id
PUT    /api/superadmin/tenants/:id
POST   /api/superadmin/tenants/:id/approve
POST   /api/superadmin/tenants/:id/suspend
POST   /api/superadmin/tenants/:id/activate
GET    /api/superadmin/tenants/:id/usage
GET    /api/superadmin/subscriptions
POST   /api/superadmin/subscriptions/:id/payment
GET    /api/superadmin/analytics
GET    /api/superadmin/activity-logs
```

#### Tenant Admin (scoped to tenant)
```
POST   /api/auth/login
POST   /api/auth/refresh
POST   /api/auth/logout
GET    /api/dashboard
GET    /api/analytics/revenue?range=daily|weekly|monthly
GET    /api/orders?page=&limit=&search=&paymentStatus=&printStatus=&dateFrom=&dateTo=
GET    /api/orders/:id
POST   /api/orders/:id/approve
POST   /api/orders/:id/reject
POST   /api/orders/:id/cancel
POST   /api/orders/:id/print
POST   /api/orders/:id/verify-payment
POST   /api/orders/:id/reject-payment
GET    /api/orders/:id/file
DELETE   /api/orders/:id              # Soft delete (admin), hard delete (superadmin)
GET    /api/print-queue
POST   /api/print-queue/reorder
POST   /api/print-queue/:jobId/pause
POST   /api/print-queue/:jobId/resume
POST   /api/print-queue/:jobId/remove
POST   /api/print-queue/:jobId/retry
GET    /api/payments?status=&page=&limit=
GET    /api/payments/:id/qr
GET    /api/refunds?status=&page=&limit=
GET    /api/refunds/:id
POST   /api/refunds/:id/approve
POST   /api/refunds/:id/reject
GET    /api/settings
PUT    /api/settings
GET    /api/pricing
PUT    /api/pricing
GET    /api/reports/daily?date=
GET    /api/reports/weekly?weekStart=
GET    /api/reports/monthly?month=
GET    /api/reports/export?type=csv|excel|pdf&range=
GET    /api/inventory
POST   /api/inventory
PUT    /api/inventory/:id
POST    /api/inventory/:id/purchase
GET    /api/expenses
POST    /api/expenses
GET    /api/notifications
POST    /api/notifications/:id/read
```

#### Customer (public, tenant-scoped via subdomain/domain)
```
GET    /api/public/config
GET    /api/public/qr.png
GET    /api/public/upi-qr?amount=&orderId=
POST   /api/orders/quote
GET    /api/orders/:id
POST   /api/orders/submit/:id
GET    /api/orders/:id/receipt
GET    /api/orders/history
POST   /api/orders/:id/reorder
POST   /api/orders/:id/cancel
GET    /api/orders/:id/estimated-completion
POST   /api/orders/:id/refund-request
GET    /api/orders/:id/refund-status
GET    /api/orders/refundable           # List orders eligible for refund
```

#### Print Agent (tenant-scoped via token)
```
GET    /api/agent/jobs/next
GET    /api/agent/jobs/:id/file
POST   /api/agent/jobs/:id/result
POST   /api/agent/heartbeat
GET    /api/agent/printers
```

---

## ENVIRONMENT VARIABLE CHANGES

### New Required Variables
```bash
# Super Admin
SUPER_ADMIN_EMAIL=superadmin@saas.com
SUPER_ADMIN_PASSWORD_HASH=<bcrypt hash>

# JWT
JWT_SECRET=<64-char random>
JWT_REFRESH_SECRET=<64-char random>
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d

# Multi-tenant
TENANT_SUBDOMAIN_ENABLED=true
DEFAULT_TENANT_SLUG=demo

# File Storage (optional - for S3)
AWS_S3_BUCKET=
AWS_S3_REGION=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=

# Notifications (optional)
WHATSAPP_API_URL=
WHATSAPP_API_TOKEN=
WHATSAPP_TEMPLATE_NAMESPACE=

# Frontend URLs (comma-separated per tenant)
# Set per-tenant in database instead
```

### Modified Variables (per-tenant in DB)
- `SHOP_NAME` → Tenant.shopName
- `UPI_ID` → Tenant.upiId
- `UPI_NAME` → Tenant.upiName
- `PRICE_BW` → Tenant.settings.pricing.bwSingle
- `PRICE_COLOR` → Tenant.settings.pricing.colorSingle
- `MIN_ORDER_AMOUNT` → Tenant.settings.pricing.minOrder
- `PRINT_AGENT_TOKEN` → Tenant.agentToken
- `FRONTEND_ORIGIN` → Tenant.customDomain or subdomain
- `SHOP_PUBLIC_URL` → Tenant custom domain or subdomain URL

---

## IMPLEMENTATION PLAN - PRIORITIZED

### Week 1: Foundation (Critical)
- [ ] Create Tenant model and SuperAdmin model
- [ ] Add tenantId to all existing models with migrations
- [ ] Create compound unique indexes
- [ ] Implement tenant resolution middleware
- [ ] Migrate existing data to default tenant
- [ ] Remove secrets from .env, use Render secrets
- [ ] Add password hashing for admin

### Week 2: Authentication & Core APIs
- [ ] Implement JWT authentication (access + refresh tokens)
- [ ] Create SuperAdmin auth endpoints
- [ ] Create TenantAdmin auth endpoints
- [ ] Add role-based authorization middleware
- [ ] Implement per-tenant agent tokens
- [ ] Update all existing routes to enforce tenant isolation

### Week 3: Customer Portal Redesign
- [ ] Design new dark theme with cyan accents
- [ ] Integrate PDF.js for thumbnails
- [ ] Build page selector component
- [ ] Implement live price calculator with breakdown
- [ ] Create dynamic UPI QR generation
- [ ] Build order tracking timeline
- [ ] Add order history with reorder
- [ ] Make fully mobile responsive

### Week 4: Admin Dashboard Redesign
- [ ] Build analytics dashboard with charts
- [ ] Create advanced order management with filters/pagination
- [ ] Build dedicated Print Queue page
- [ ] Implement Payment Management section
- [ ] Add Reports with export
- [ ] Create Settings management

### Week 5: Super Admin Panel
- [ ] Build Super Admin authentication
- [ ] Create Tenant management CRUD
- [ ] Implement Subscription management
- [ ] Build Global Analytics dashboard
- [ ] Add Activity Logs

### Week 6: Print Agent & Notifications
- [ ] Update Print Agent for multi-tenant
- [ ] Add agent registration/heartbeat
- [ ] Implement in-app notification system
- [ ] Add WhatsApp integration (modular)

### Week 7: Inventory, Expenses & Reports
- [ ] Build Inventory management
- [ ] Build Expense tracking
- [ ] Implement Profit calculations
- [ ] Complete Reports (CSV/Excel/PDF)

### Week 8: Security, Testing & Deployment
- [ ] Security audit and hardening
- [ ] End-to-end testing of all flows
- [ ] Load testing
- [ ] Update Render deployment (add Super Admin service)
- [ ] Documentation
- [ ] Production checklist

---

## TESTING SCENARIOS TO VALIDATE

1. **Multi-tenant isolation**: Tenant A cannot access Tenant B's orders, payments, files, agents
2. **SuperAdmin can manage all tenants**: CRUD, suspend, activate, subscriptions
3. **Customer flow**: Upload → Preview → Select pages → Calculate → Pay → Submit → Track → Receipt
4. **Admin flow**: Login → Dashboard → Verify payment → Approve → Print queue → Print → Complete
5. **Print Agent**: Poll → Claim job → Download → Print → Report result → Retry on failure
6. **Subscription**: Trial → Expired → Suspended → Payment → Active
7. **Concurrent prints**: Multiple agents, same tenant - no duplicate prints
8. **Failed print retry**: Agent reports failure → Admin retries → Agent reprints
9. **Order cancellation**: Customer cancels before approval → Admin cancels after approval (if not printed)
10. **Payment rejection**: Admin rejects UPI → Customer notified → Can resubmit
11. **File security**: Direct file URL access blocked without auth
12. **Rate limiting**: Auth endpoints protected
13. **Mobile responsive**: All panels work on 320px width
14. **Accessibility**: Keyboard navigation, screen readers
15. **Printing time estimation**: Accurate ETA shown based on queue position, page count, printer speed
16. **Refund workflow**: Customer requests refund → Admin reviews → Approves/Rejects → Amount processed → Notifications sent
17. **Customer dashboard refund**: Customer can view refundable orders, submit refund request with reason, track status from order tracking and history pages
18. **Admin order delete**: Admin can soft-delete orders (marks deletedAt, hides from lists) with confirmation modal; cannot delete PRINTING/PRINTED orders; SuperAdmin can hard-delete

---

## RENDER DEPLOYMENT UPDATES

### New render.yaml Structure
```yaml
services:
  # Backend API (multi-tenant)
  - type: web
    name: qr-print-api
    runtime: node
    plan: starter
    rootDir: backend
    buildCommand: npm install
    startCommand: npm start
    healthCheckPath: /api/health
    disk:
      name: qr-print-uploads
      mountPath: /var/data
      sizeGB: 2
    envVars:
      - key: NODE_ENV
        value: production
      # ... other vars from database per tenant

  # Super Admin Static Site
  - type: web
    name: qr-print-superadmin
    runtime: static
    rootDir: frontend/superadmin
    buildCommand: ''
    staticPublishPath: .

  # Tenant Admin (dynamic - created per tenant or single multi-tenant)
  # Option A: Single multi-tenant admin at admin.qrprint.com
  - type: web
    name: qr-print-admin
    runtime: static
    rootDir: frontend/admin
    buildCommand: ''
    staticPublishPath: .

  # Tenant Customer (dynamic - created per tenant or single multi-tenant)
  # Option A: Single multi-tenant customer at qrprint.com
  - type: web
    name: qr-print-customer
    runtime: static
    rootDir: frontend/customer
    buildCommand: ''
    staticPublishPath: .
```

### Per-Tenant Deployment Options
1. **Single multi-tenant frontend**: Admin at admin.saas.com, Customer at saas.com/tenant-slug
2. **Per-tenant subdomains**: tenant1.saas.com, admin.tenant1.saas.com (requires wildcard DNS)
3. **Per-tenant custom domains**: shop1.com, admin.shop1.com (configured in tenant settings)

---

## FILES TO MODIFY / CREATE

### Backend - New Files
```
backend/
├── src/
│   ├── middleware/
│   │   ├── tenant.js           # Tenant resolution middleware
│   │   ├── auth.js             # JWT authentication
│   │   ├── rbac.js             # Role-based access control
│   │   └── validation.js       # Request validation
│   ├── models/
│   │   ├── Tenant.js           # Tenant model
│   │   ├── SuperAdmin.js       # SuperAdmin model
│   │   ├── Notification.js     # Notification model
│   │   ├── Inventory.js        # Inventory model
│   │   └── Expense.js          # Expense model
│   ├── routes/
│   │   ├── superadmin.js       # SuperAdmin routes
│   │   ├── auth.js             # Auth routes
│   │   ├── admin.js            # Tenant admin routes
│   │   ├── customer.js         # Customer routes
│   │   ├── agent.js            # Print agent routes
│   │   ├── reports.js          # Reports routes
│   │   ├── inventory.js        # Inventory routes
│   │   └── notifications.js    # Notifications routes
│   ├── services/
│   │   ├── tenantService.js    # Tenant management
│   │   ├── authService.js      # Authentication logic
│   │   ├── notificationService.js
│   │   ├── reportService.js
│   │   ├── inventoryService.js
│   │   └── qrService.js        # Dynamic QR generation
│   ├── utils/
│   │   ├── jwt.js              # JWT utilities
│   │   ├── password.js         # Password hashing
│   │   ├── slug.js             # Slug generation
│   │   └── export.js           # CSV/Excel/PDF export
│   └── seeds/
│       └── defaultTenant.js    # Default tenant seed
├── migrations/
│   └── addTenantId.js          # Migration script
└── tests/
    └── multi-tenant.test.js
```

### Backend - Modified Files
```
backend/src/
├── server.js          # Add new routes, tenant middleware, JWT auth
├── config.js          # Remove per-tenant config, add JWT config
├── models.js          # Export new models
├── security.js        # Replace with JWT auth, keep agent auth
├── services.js        # Update for tenant scoping
```

### Frontend - Customer (Complete Redesign)
```
frontend/customer/
├── index.html         # New structure
├── app.js             # Complete rewrite (modular ES6)
├── config.js          # Updated for multi-tenant
├── style.css          # New dark theme with cyan accents
├── components/
│   ├── pdf-viewer.js      # PDF.js thumbnail viewer
│   ├── page-selector.js   # Visual page selection
│   ├── price-calculator.js
│   ├── upi-qr.js          # Dynamic QR
│   ├── order-tracker.js
│   └── notifications.js
└── utils/
    ├── api.js
    ├── format.js
    └── storage.js
```

### Frontend - Admin (Complete Redesign)
```
frontend/admin/
├── index.html
├── app.js             # Modular rewrite
├── config.js
├── style.css
├── pages/
│   ├── dashboard.js       # Analytics with charts
│   ├── orders.js          # Order management
│   ├── print-queue.js     # Dedicated queue page
│   ├── payments.js        # Payment management
│   ├── reports.js         # Reports with export
│   ├── settings.js        # Settings
│   └── inventory.js       # Inventory
├── components/
│   ├── chart.js
│   ├── data-table.js
│   ├── modal.js
│   └── toast.js
└── utils/
    ├── api.js
    ├── auth.js
    └── format.js
```

### Frontend - Super Admin (New)
```
frontend/superadmin/
├── index.html
├── app.js
├── config.js
├── style.css
├── pages/
│   ├── dashboard.js
│   ├── tenants.js
│   ├── subscriptions.js
│   ├── analytics.js
│   └── activity-logs.js
└── utils/
    ├── api.js
    └── auth.js
```

### Print Agent - Modified
```
print-agent/
├── agent.js           # Multi-tenant support, heartbeat, registration
├── package.json       # Updated dependencies
└── README.md
```

---

## SECURITY CHECKLIST

- [ ] Remove all secrets from repository (rotate MongoDB password, admin password, agent token)
- [ ] Implement bcrypt/argon2 for password hashing
- [ ] Use JWT with short expiry (15min) + refresh tokens (7 days)
- [ ] Store refresh tokens in httpOnly, secure, sameSite cookies
- [ ] Implement rate limiting on auth endpoints (5 attempts per 15 min)
- [ ] Add CSRF protection for state-changing operations
- [ ] Validate all file uploads (magic bytes, size, password protection)
- [ ] Use signed URLs for file downloads with expiry
- [ ] Implement audit logging for sensitive actions
- [ ] Add security headers (CSP, HSTS, X-Frame-Options)
- [ ] Sanitize all user inputs (XSS prevention)
- [ ] Use parameterized queries (Mongoose handles this)
- [ ] Implement request size limits
- [ ] Add dependency vulnerability scanning
- [ ] Enable MongoDB authentication and TLS
- [ ] Use Render managed MongoDB (Atlas) with IP whitelist
- [ ] Rotate JWT secrets periodically
- [ ] Implement backup and disaster recovery

---

## MIGRATION STRATEGY

### Step 1: Backup
- Export current MongoDB database
- Backup uploaded PDF files
- Document current environment variables

### Step 2: Deploy New Backend (Parallel)
- Deploy new multi-tenant backend to new Render service
- Run migration script to add tenantId to existing data
- Create default tenant with current settings
- Test all API endpoints with new tenant context

### Step 3: Deploy New Frontends
- Deploy new customer portal
- Deploy new admin dashboard
- Deploy super admin panel
- Test with default tenant

### Step 4: Migrate Print Agents
- Update print agent code for multi-tenant
- Generate new agent tokens per tenant
- Deploy updated agents to shop PCs
- Test printing flow

### Step 5: Cutover
- Update DNS for customer/admin domains
- Monitor for issues
- Rollback plan ready

### Step 6: Onboard New Tenants
- SuperAdmin creates new tenant
- Tenant configures settings, UPI, branding
- Tenant deploys print agent
- Go live

---

## ESTIMATED EFFORT

| Phase | Duration | Priority |
|-------|----------|----------|
| Foundation & Multi-tenant Core | 1 week | Critical |
| Authentication & Authorization | 1 week | Critical |
| Customer Portal Redesign | 1.5 weeks | High |
| Admin Dashboard Redesign | 1.5 weeks | High |
| Super Admin Panel | 1 week | High |
| Print Agent & Notifications | 1 week | High |
| Inventory, Expenses & Reports | 1 week | Medium |
| Security, Testing & Deployment | 1 week | Critical |
| **Total** | **~9 weeks** | |

---

## NEXT IMMEDIATE ACTIONS

1. **Rotate all secrets** in .env file immediately (MongoDB URI, admin password, agent token)
2. **Create migration branch** in git
3. **Set up new Render services** for testing
4. **Begin Phase 1 implementation** with Tenant model and middleware
5. **Write integration tests** for tenant isolation before coding

---

*Analysis completed: 2026-11-22*
*Project: QR Based Auto Print System - SaaS Upgrade*