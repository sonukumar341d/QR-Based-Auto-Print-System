# Phase 1: Foundation & Multi-Tenant Core - Safe Implementation Checklist

**Status:** READY FOR REVIEW - No code changes made yet
**Date:** 2026-11-22

---

## 1. EXISTING DATABASE MODELS VERIFICATION

### Current Collections (from code analysis)

| Collection | Model File | Key Fields | Current Indexes |
|------------|------------|------------|-----------------|
| `printorders` | `backend/models/Order.js` | `orderCode` (unique, sparse), `filename`, `customerName`, `customerMobile`, `paymentStatus`, `printStatus`, `storedName`, `createdAt` (implicit) | `orderCode` (unique, sparse), `_id` |
| `printjobs` | `backend/models/Order.js` | `orderId` (unique, ref PrintOrder), `status`, `claimedBy`, `claimedAt`, `completedAt`, `attempts` | `orderId` (unique), `createdAt` (timestamps) |
| `settings` | `backend/models/Settings.js` | `_id: 'default'`, `cafeName`, `upiId`, `rateBwSingle`, `rateBwDouble`, `rateColorSingle`, `rateColorDouble`, `minOrderAmount` | `_id` (hardcoded 'default') |
| `pricings` | `backend/models/Settings.js` | `_id: 'default'`, `bw`, `color`, `minimum` | `_id` (hardcoded 'default') |

### Current Relationships
```
PrintOrder (1) ──────< (1) PrintJob
PrintOrder ──> storedName (file on disk)
Settings/Pricing: Singleton (hardcoded _id: 'default')
```

### Data Types Used
- `orderCode`: String (format: `SP001`, `SP002`...)
- `_id`: ObjectId (MongoDB default)
- `storedName`: UUID + '.pdf' (e.g., `a1b2-c3d4.pdf`)
- `paymentStatus`: Enum ['NOT_SUBMITTED', 'UPI_PENDING', 'CASH_PENDING', 'PAID', 'CASH_PAID', 'REJECTED']
- `printStatus`: Enum ['QUOTE_READY', 'AWAITING_APPROVAL', 'READY_TO_PRINT', 'QUEUED', 'PRINTING', 'PRINTED', 'PRINT_FAILED', 'CANCELLED', 'REJECTED']

---

## 2. COLLECTIONS REQUIRING tenantId

### Must Add tenantId (Required for Isolation)

| Collection | New Field | Index Strategy | Reason |
|------------|-----------|----------------|--------|
| `printorders` | `tenantId: ObjectId` (required) | Compound: `{tenantId: 1, orderCode: 1}` unique | Orders belong to a shop |
| `printjobs` | `tenantId: ObjectId` (required) | Compound: `{tenantId: 1, orderId: 1}` unique | Jobs belong to a shop |
| `settings` | `tenantId: ObjectId` (required, unique) | `{tenantId: 1}` unique | Per-shop settings |
| `pricings` | `tenantId: ObjectId` (required, unique) | `{tenantId: 1}` unique | Per-shop pricing |

### New Collections (No Migration Needed)

| Collection | tenantId Strategy |
|------------|-------------------|
| `tenants` | Primary key (`_id` is tenantId) |
| `superadmins` | No tenantId (global) |
| `notifications` | `tenantId: ObjectId` + `userId: ObjectId` |
| `inventory` | `tenantId: ObjectId` (required) |
| `expenses` | `tenantId: ObjectId` (required) |

---

## 3. EXISTING DATA MIGRATION STRATEGY (Zero Data Loss)

### Step-by-Step Migration Plan

#### Pre-Migration Checklist
- [ ] **Backup production database** (mongodump)
- [ ] **Backup uploaded PDF files** (copy `/private-uploads` or Render disk)
- [ ] **Document current order count** and order codes
- [ ] **Verify no duplicate orderCodes** exist currently

#### Migration Script: `backend/migrations/addTenantId.js`

```javascript
// Migration steps (ALL REVERSIBLE):
// 1. Create default tenant record
// 2. Add tenantId field to all documents (nullable initially)
// 3. Update all documents with default tenantId
// 4. Make tenantId required
// 5. Create compound indexes
// 6. Drop old indexes
// 7. Verify data integrity
```

#### Detailed Steps

**Step 1: Create Default Tenant**
```javascript
const defaultTenant = await Tenant.create({
  tenantId: 'sonu-cyber-cafe',  // slug
  name: 'Sonu Cyber Cafe',
  slug: 'sonu-cyber-cafe',
  adminEmail: process.env.ADMIN_USERNAME,  // from current .env
  shopName: process.env.SHOP_NAME || 'Sonu Cyber Cafe',
  upiId: process.env.UPI_ID || '',
  upiName: process.env.UPI_NAME || 'Sonu Cyber Cafe',
  agentToken: process.env.PRINT_AGENT_TOKEN,
  settings: {
    pricing: {
      bwSingle: Number(process.env.PRICE_BW) || 2,
      bwDouble: Number(process.env.PRICE_BW) * 1.5 || 3,
      colorSingle: Number(process.env.PRICE_COLOR) || 10,
      colorDouble: Number(process.env.PRICE_COLOR) * 1.8 || 18,
      minOrder: Number(process.env.MIN_ORDER_AMOUNT) || 2
    },
    paperSizes: ['A4', 'A3', 'A5', 'LETTER', 'LEGAL'],
    printTypes: ['BW', 'COLOR'],
    maxFileMb: Number(process.env.MAX_FILE_MB) || 20,
    maxCopies: 50
  },
  subscription: {
    plan: 'yearly',
    status: 'active',
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 365*24*60*60*1000),
    paymentHistory: []
  },
  status: 'active'
});
```

**Step 2: Add tenantId to PrintOrder (Nullable First)**
```javascript
// Add field with default null - NO DATA LOSS
await db.collection('printorders').updateMany(
  { tenantId: { $exists: false } },
  { $set: { tenantId: defaultTenant._id } }
);
```

**Step 3: Add tenantId to PrintJob**
```javascript
await db.collection('printjobs').updateMany(
  { tenantId: { $exists: false } },
  { $set: { tenantId: defaultTenant._id } }
);
```

**Step 4: Migrate Settings/Pricing**
```javascript
// Read current singleton
const currentSettings = await Settings.findById('default');
const currentPricing = await Pricing.findById('default');

// Create per-tenant versions
await Settings.create({
  tenantId: defaultTenant._id,
  cafeName: currentSettings?.cafeName || 'Sonu Cyber Cafe',
  upiId: currentSettings?.upiId || '',
  rateBwSingle: currentSettings?.rateBwSingle || 2,
  rateBwDouble: currentSettings?.rateBwDouble || 3,
  rateColorSingle: currentSettings?.rateColorSingle || 10,
  rateColorDouble: currentSettings?.rateColorDouble || 18,
  minOrderAmount: currentSettings?.minOrderAmount || 5
});

await Pricing.create({
  tenantId: defaultTenant._id,
  bw: currentPricing?.bw || 2,
  color: currentPricing?.color || 10,
  minimum: currentPricing?.minimum || 2
});
```

**Step 5: Make tenantId Required + Create Compound Indexes**
```javascript
// Only after ALL documents have tenantId
await db.collection('printorders').createIndex(
  { tenantId: 1, orderCode: 1 },
  { unique: true, name: 'tenant_orderCode_unique' }
);

await db.collection('printjobs').createIndex(
  { tenantId: 1, orderId: 1 },
  { unique: true, name: 'tenant_orderId_unique' }
);

await db.collection('settings').createIndex(
  { tenantId: 1 },
  { unique: true, name: 'tenant_unique' }
);

await db.collection('pricings').createIndex(
  { tenantId: 1 },
  { unique: true, name: 'tenant_unique' }
);

// New feature indexes for time estimation and refunds
await db.collection('printorders').createIndex(
  { tenantId: 1, printStatus: 1, estimatedCompletionAt: 1 },
  { name: 'tenant_printStatus_estimatedCompletion' }
);

await db.collection('printorders').createIndex(
  { tenantId: 1, refundStatus: 1, refundRequestedAt: -1 },
  { name: 'tenant_refundStatus_requestedAt' }
);

await db.collection('printjobs').createIndex(
  { tenantId: 1, status: 1, startedAt: 1 },
  { name: 'tenant_status_startedAt' }
);
```

**Step 6: Drop Old Indexes (After Verification)**
```javascript
// ONLY after confirming compound indexes work
await db.collection('printorders').dropIndex('orderCode_1');  // old sparse unique
await db.collection('printjobs').dropIndex('orderId_1');      // old unique
```

---

## 4. REVERSIBILITY GUARANTEES

### Rollback Script: `backend/migrations/rollbackTenantId.js`

Each step is independently reversible:

| Step | Rollback Action |
|------|-----------------|
| 1. Create default tenant | `await Tenant.deleteOne({ _id: defaultTenant._id })` |
| 2. Add tenantId to orders | `await db.collection('printorders').updateMany({}, { $unset: { tenantId: '' } })` |
| 3. Add tenantId to jobs | `await db.collection('printjobs').updateMany({}, { $unset: { tenantId: '' } })` |
| 4. Migrate settings/pricing | `await Settings.deleteMany({ tenantId: defaultTenant._id })` + `await Pricing.deleteMany({ tenantId: defaultTenant._id })` |
| 5. Create compound indexes | `await db.collection('printorders').dropIndex('tenant_orderCode_unique')` etc. |
| 6. Drop old indexes | Re-create old indexes: `createIndex({orderCode:1}, {unique:true, sparse:true})` |

### Migration Safety Features
- **Dry-run mode**: Run with `--dry-run` to preview changes without committing
- **Transaction support**: Use MongoDB transactions for atomic multi-collection updates
- **Verification queries** after each step:
  ```javascript
  // Verify no null tenantId
  const nullCount = await PrintOrder.countDocuments({ tenantId: null });
  assert(nullCount === 0, 'Migration incomplete: null tenantId found');
  
  // Verify order count unchanged
  const totalOrders = await PrintOrder.countDocuments();
  assert(totalOrders === originalCount, 'Order count mismatch!');
  
  // Verify orderCodes unique per tenant
  const dupes = await PrintOrder.aggregate([
    { $group: { _id: { tenantId: '$tenantId', orderCode: '$orderCode' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }
  ]);
  assert(dupes.length === 0, 'Duplicate orderCodes found!');
  ```

---

## 5. PRESERVING EXISTING FUNCTIONALITY

### Customer Portal - Zero Breaking Changes

| Feature | Current API | After Migration | Compatibility |
|---------|-------------|-----------------|---------------|
| PDF Upload/Quote | `POST /api/orders/quote` | Same endpoint + tenant context | ✅ Preserved |
| Order Submit | `POST /api/orders/submit/:id` | Same + tenant scope | ✅ Preserved |
| Order Tracking | `GET /api/orders/:id` | Same + tenant scope | ✅ Preserved |
| History | LocalStorage | Same (client-side) | ✅ Preserved |
| Receipt Download | Client-generated | Same | ✅ Preserved |

**Implementation**: Tenant resolved from:
1. Subdomain: `sonu-cyber-cafe.qrprint.com` → tenant lookup
2. Custom domain: `sonucybercafe.com` → tenant lookup  
3. Fallback: Default tenant (for backward compatibility)

### Admin Dashboard - Zero Breaking Changes

| Feature | Current API | After Migration | Compatibility |
|---------|-------------|-----------------|---------------|
| Login | Basic Auth → `GET /api/admin/dashboard` | JWT login → same dashboard data | ✅ Enhanced |
| Orders List | `GET /api/admin/orders` | Same + tenant filter | ✅ Preserved |
| Approve/Reject | `POST /api/admin/orders/:id/approve` | Same + tenant scope | ✅ Preserved |
| Print Queue | `POST /api/admin/orders/:id/print` | Same + tenant scope | ✅ Preserved |
| Pricing | `GET/PUT /api/admin/pricing` | Same + tenant scope | ✅ Preserved |
| Reports | `GET /api/admin/orders` + CSV | Same + tenant scope | ✅ Preserved |

**Implementation**: Admin auth derives tenant from authenticated user's tenantId.

### Print Agent - Zero Breaking Changes

| Feature | Current API | After Migration | Compatibility |
|---------|-------------|-----------------|---------------|
| Poll Jobs | `GET /api/agent/jobs/next` | Same + tenant scope via token | ✅ Preserved |
| Download File | `GET /api/agent/jobs/:id/file` | Same + tenant scope | ✅ Preserved |
| Report Result | `POST /api/agent/jobs/:id/result` | Same + tenant scope | ✅ Preserved |

**Implementation**: Agent token maps to tenant (stored in Tenant.agentToken). No agent code changes needed initially.

---

## 6. STRICT TENANT DATA ISOLATION

### Middleware: `backend/src/middleware/tenant.js`

```javascript
// Applied to ALL routes after authentication
async function tenantScope(req, res, next) {
  // 1. Get tenantId from authenticated context
  const tenantId = req.user?.tenantId || req.agent?.tenantId;
  
  if (!tenantId) {
    return res.status(403).json({ message: 'No tenant context' });
  }
  
  // 2. Verify tenant exists and is active
  const tenant = await Tenant.findById(tenantId);
  if (!tenant || tenant.status !== 'active') {
    return res.status(403).json({ message: 'Tenant not active' });
  }
  
  // 3. Attach to request for all downstream use
  req.tenant = tenant;
  req.tenantId = tenantId;
  
  // 4. Add query scope helper
  req.withTenant = (query) => ({
    ...query,
    tenantId: tenantId
  });
  
  next();
}
```

### Enforced at Query Level

```javascript
// EVERY query must include tenantId
// WRONG: PrintOrder.find({ paymentStatus: 'PAID' })
// RIGHT: PrintOrder.find({ tenantId: req.tenantId, paymentStatus: 'PAID' })

// Helper in models:
PrintOrder.statics.forTenant = function(tenantId, query = {}) {
  return this.find({ ...query, tenantId });
};
```

### File Access Isolation

```javascript
// Download endpoint - MUST verify ownership
app.get('/api/admin/orders/:id/file', adminAuth, tenantScope, async (req, res) => {
  const order = await PrintOrder.findOne({
    _id: req.params.id,
    tenantId: req.tenantId  // CRITICAL: prevents cross-tenant download
  });
  if (!order) return res.sendStatus(404);
  // ... serve file
});
```

---

## 7. DEFAULT TENANT CREATION

### Automatic Setup on First Run

**File: `backend/src/seeds/defaultTenant.js`**

```javascript
async function ensureDefaultTenant() {
  // Check if any tenant exists
  const existing = await Tenant.findOne({});
  if (existing) return existing;
  
  // Create from environment variables (current config)
  const tenant = await Tenant.create({
    tenantId: 'sonu-cyber-cafe',
    name: process.env.SHOP_NAME || 'Sonu Cyber Cafe',
    slug: 'sonu-cyber-cafe',
    adminEmail: process.env.ADMIN_USERNAME,
    adminPasswordHash: await hashPassword(process.env.ADMIN_PASSWORD),
    shopName: process.env.SHOP_NAME || 'Sonu Cyber Cafe',
    upiId: process.env.UPI_ID || '',
    upiName: process.env.UPI_NAME || process.env.SHOP_NAME || 'Print Shop',
    agentToken: process.env.PRINT_AGENT_TOKEN || generateToken(64),
    settings: {
      pricing: {
        bwSingle: Number(process.env.PRICE_BW) || 2,
        bwDouble: Number(process.env.PRICE_BW) * 1.5 || 3,
        colorSingle: Number(process.env.PRICE_COLOR) || 10,
        colorDouble: Number(process.env.PRICE_COLOR) * 1.8 || 18,
        minOrder: Number(process.env.MIN_ORDER_AMOUNT) || 2
      },
      paperSizes: ['A4', 'A3', 'A5', 'LETTER', 'LEGAL'],
      printTypes: ['BW', 'COLOR'],
      maxFileMb: Number(process.env.MAX_FILE_MB) || 20,
      maxCopies: 50
    },
    subscription: {
      plan: 'yearly',
      status: 'active',
      startedAt: new Date(),
      expiresAt: new Date('2099-12-31'), // Far future for existing shop
      paymentHistory: []
    },
    status: 'active'
  });
  
  console.log('✅ Default tenant created:', tenant.slug);
  return tenant;
}
```

### Environment Variables Mapping

| Current `.env` | Default Tenant Field |
|----------------|---------------------|
| `SHOP_NAME` | `name`, `shopName` |
| `ADMIN_USERNAME` | `adminEmail` |
| `ADMIN_PASSWORD` | `adminPasswordHash` (hashed) |
| `UPI_ID` | `upiId` |
| `UPI_NAME` | `upiName` |
| `PRINT_AGENT_TOKEN` | `agentToken` |
| `PRICE_BW` | `settings.pricing.bwSingle` |
| `PRICE_COLOR` | `settings.pricing.colorSingle` |
| `MIN_ORDER_AMOUNT` | `settings.pricing.minOrder` |
| `MAX_FILE_MB` | `settings.maxFileMb` |
| `FRONTEND_ORIGIN` | Used for CORS (global) |

---

## 8. EXISTING UNIQUE INDEXES → COMPOUND INDEXES

### Current Indexes to Replace

| Collection | Current Index | New Compound Index | Migration Order |
|------------|---------------|-------------------|-----------------|
| `printorders` | `{ orderCode: 1 }` unique, sparse | `{ tenantId: 1, orderCode: 1 }` unique | 1. Add tenantId to all docs<br>2. Create compound<br>3. Verify no dupes<br>4. Drop old |
| `printjobs` | `{ orderId: 1 }` unique | `{ tenantId: 1, orderId: 1 }` unique | Same as above |
| `settings` | `{ _id: 1 }` (hardcoded 'default') | `{ tenantId: 1 }` unique | Migrate data first |
| `pricings` | `{ _id: 1 }` (hardcoded 'default') | `{ tenantId: 1 }` unique | Migrate data first |

### New Indexes Required (Performance)

```javascript
// PrintOrder
db.printorders.createIndex({ tenantId: 1, customerMobile: 1 });
db.printorders.createIndex({ tenantId: 1, paymentStatus: 1, printStatus: 1 });
db.printorders.createIndex({ tenantId: 1, createdAt: -1 });
db.printorders.createIndex({ tenantId: 1, customerSubmitted: 1, printStatus: 1 });

// PrintJob
db.printjobs.createIndex({ tenantId: 1, status: 1, createdAt: 1 });

// Tenant
db.tenants.createIndex({ slug: 1 }, { unique: true });
db.tenants.createIndex({ customDomain: 1 }, { unique: true, sparse: true });
db.tenants.createIndex({ agentToken: 1 }, { unique: true });
db.tenants.createIndex({ adminEmail: 1 }, { unique: true });
```

---

## 9. PRODUCTION DATA PRESERVATION GUARANTEE

### What Will NOT Be Deleted/Modified

| Data | Preservation Method |
|------|---------------------|
| **All existing orders** | `tenantId` added, no fields changed |
| **All PDF files on disk** | Unchanged, referenced by `storedName` |
| **All print jobs** | `tenantId` added, status preserved |
| **Customer history (localStorage)** | Client-side, unaffected |
| **Order codes (SP001, SP002...)** | Preserved, now scoped to tenant |
| **Admin credentials** | Migrated to hashed password in Tenant |
| **Agent token** | Migrated to Tenant.agentToken |
| **Pricing settings** | Migrated to per-tenant Settings/Pricing |
| **New time estimation fields** | Added as nullable, populated on new orders |
| **New refund tracking fields** | Added as nullable, populated on refund requests |
| **New job timing fields** | Added as nullable, populated on new print jobs |

### Verification Queries (Run After Migration)

```javascript
// 1. Order count matches
const beforeCount = 1234; // captured before migration
const afterCount = await PrintOrder.countDocuments();
assert(beforeCount === afterCount, 'ORDER COUNT MISMATCH!');

// 2. All orders have tenantId
const nullTenant = await PrintOrder.countDocuments({ tenantId: { $exists: false } });
assert(nullTenant === 0, 'ORDERS MISSING TENANTID!');

// 3. All jobs have tenantId
const nullJobTenant = await PrintJob.countDocuments({ tenantId: { $exists: false } });
assert(nullJobTenant === 0, 'JOBS MISSING TENANTID!');

// 4. Order codes unique per tenant
const dupes = await PrintOrder.aggregate([
  { $group: { _id: { tenantId: '$tenantId', orderCode: '$orderCode' }, count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } }
]);
assert(dupes.length === 0, 'DUPLICATE ORDER CODES!');

// 5. Files still exist
const orders = await PrintOrder.find({}, { storedName: 1 });
for (const order of orders) {
  const filePath = path.join(cfg.uploadDir, order.storedName);
  assert(fs.existsSync(filePath), `MISSING FILE: ${order.storedName}`);
}

// 6. New feature fields exist on PrintOrder (nullable for existing orders)
const newOrderFields = ['estimatedPrintTime', 'estimatedCompletionAt', 'queuePosition', 
  'refundRequested', 'refundRequestedAt', 'refundReason', 'refundStatus', 
  'refundAmount', 'refundProcessedAt', 'refundApprovedBy'];
for (const field of newOrderFields) {
  const count = await PrintOrder.countDocuments({ [field]: { $exists: true } });
  // Should be 0 for existing orders (fields added but not populated yet)
  assert(count === 0, `UNEXPECTED DATA IN NEW FIELD: ${field}`);
}

// 7. New feature fields exist on PrintJob (nullable for existing jobs)
const newJobFields = ['estimatedDuration', 'actualDuration', 'startedAt', 
  'completedAt', 'printerSpeed'];
for (const field of newJobFields) {
  const count = await PrintJob.countDocuments({ [field]: { $exists: true } });
  // Should be 0 for existing jobs (fields added but not populated yet)
  assert(count === 0, `UNEXPECTED DATA IN NEW JOB FIELD: ${field}`);
}
```

---

## 10. ROLLBACK PLAN

### If Deployment Fails at Any Stage

#### Stage 1: Migration Script Fails
```bash
# Action: Run rollback script
cd backend && node migrations/rollbackTenantId.js --stage=1

# Or manually:
# 1. Drop default tenant
# 2. No other changes made yet
```

#### Stage 2: tenantId Added But Indexes Not Created
```bash
# Action: 
cd backend && node migrations/rollbackTenantId.js --stage=2

# Removes tenantId field from all documents
```

#### Stage 3: Compound Indexes Created But Old Not Dropped
```bash
# Action: Safe - both indexes coexist
# Just drop new compound indexes:
db.printorders.dropIndex('tenant_orderCode_unique')
db.printjobs.dropIndex('tenant_orderId_unique')
```

#### Stage 4: Old Indexes Dropped (Point of No Return for Indexes)
```bash
# Action: Recreate old indexes
db.printorders.createIndex({ orderCode: 1 }, { unique: true, sparse: true })
db.printjobs.createIndex({ orderId: 1 }, { unique: true })
# Then remove tenantId field if needed
```

#### Stage 5: Application Code Deployed (Full Rollback)
```bash
# 1. Revert git to previous commit
git checkout main -- backend/src/

# 2. Restore database from backup
mongorestore --uri=$MONGODB_URI ./backup-2026-11-22/

# 3. Restore uploaded files
# (Render persistent disk: recreate service or restore from snapshot)

# 4. Restart services
```

### Rollback Decision Matrix

| Failure Point | Rollback Time | Data Loss Risk |
|---------------|---------------|----------------|
| Migration script error | < 1 minute | None |
| Index creation error | < 2 minutes | None |
| App fails health check | < 5 minutes | None (DB unchanged) |
| App runs but bugs found | < 30 minutes | None (DB backward compatible*) |

*Backward compatible: New tenantId field is additive; old queries without tenantId will return empty results (safe fail) rather than wrong data.

---

## PRE-DEPLOYMENT CHECKLIST (Must Complete Before Approval)

- [ ] **Secrets rotated**: New MongoDB password, admin password, agent token generated
- [ ] **Database backed up**: `mongodump` completed and verified
- [ ] **Files backed up**: Upload directory copied
- [ ] **Migration script tested** on staging/copy of production data
- [ ] **Rollback script tested** on staging
- [ ] **Dry-run completed** with verification queries passing
- [ ] **Default tenant creation tested** with current .env values
- [ ] **All existing API endpoints tested** with tenant scope
- [ ] **Print agent tested** with new tenant token
- [ ] **Customer portal tested** with default tenant subdomain
- [ ] **Admin dashboard tested** with migrated admin credentials
- [ ] **Render staging environment** configured with new secrets
- [ ] **New feature fields added to migration**: `estimatedPrintTime`, `estimatedCompletionAt`, `queuePosition`, `refundRequested`, `refundRequestedAt`, `refundReason`, `refundStatus`, `refundAmount`, `refundProcessedAt`, `refundApprovedBy`, `deletedAt`, `deletedBy`, `deleteReason` fields in PrintOrder model
- [ ] **New feature fields added to migration**: `estimatedDuration`, `actualDuration`, `startedAt`, `completedAt`, `printerSpeed` fields in PrintJob model
- [ ] **Customer refund eligibility logic**: Define which order statuses are refundable (e.g., CANCELLED, REJECTED, PRINT_FAILED, PAID but not PRINTED)
- [ ] **Soft delete migration**: Add `deletedAt`, `deletedBy`, `deleteReason` fields; create partial index for active orders only
- [ ] **Admin delete endpoint**: Implement DELETE /api/orders/:id with validation (block if PRINTING/PRINTED)

---

## APPROVAL REQUIRED

**Please confirm the following before I proceed:**

1. ✅ You have rotated all secrets (MongoDB, admin password, agent token)
2. ✅ You have a verified database backup
3. ✅ You have a verified files backup
4. ✅ You understand the migration is additive (tenantId field added)
5. ✅ You accept that old unique indexes will be replaced with compound indexes
6. ✅ You have a rollback window planned (recommended: low-traffic period)

**Reply with "APPROVED" to begin Phase 1 implementation, or specify any concerns.**