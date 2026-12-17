# VigiaOps Multi-Tenant Security Specification (Phase 0 — Payload-First TDD)

## 1. Core Data Invariants
1. **Immutable Permanent Platform Superadmins**: `carmenvherrera01@gmail.com` and `victornac38@gmail.com` (with `email_verified == true`) hold permanent platform-level `superadmin` privileges. Only Platform Superadmins may create, list, suspend, or delete tenant companies under `/companies/{companyId}`. Nobody (not even an existing Superadmin or company Admin) may create, invite, or promote any other user to `superadmin`.
2. **Strict Multi-Tenant Physical & Rule Isolation**: Every company's operational collections live exclusively inside `/companies/{companyId}/{collection}/{docId}`. Non-superadmin users belong strictly to one `orgId` (`companyId`) stored in `/users/{uid}` and can NEVER read, list, create, update, or delete any document under a different `companyId`, nor list `/companies`.
3. **Instant Company Suspension Master Gate**: Every tenant subcollection checks `isCompanyActive(companyId)` via parent document `/companies/{companyId}`. Setting a company's `status` to `'suspendida'` synchronously terminates all operational reads/writes for that company's users.
4. **No Cross-Tenant User/Invitation Escalation**:
   - Company Admins can ONLY list/manage users and create `supervisor`/`operario` invitations strictly within their own `myProfile().orgId`.
   - Invited users claiming `/invitations/{inviteId}` MUST match the invitation's exact `orgId`, `role` (`admin`/`supervisor`/`operario` only), and `crewId` atomically.
5. **PII Isolation**: User email, phone, and emergency contact live in `/users/{uid}/private/contact` and are readable ONLY by the owner, a same-company Admin, or a Platform Superadmin.
6. **Append-Only Audit Trail & Terminal Locking**: `/companies/{companyId}/auditLogs/{logId}` rejects `update` and `delete` for everyone. Completed work orders (`status == 'Completada'`) reject operario mutations.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Company Creation by Non-Superadmin**: Company Admin attempts `create` on `/companies/emp_rogue`.
2. **Cross-Tenant WorkOrder Read**: Admin of `emp_a` attempts `get` or `list` on `/companies/emp_b/workOrders`.
3. **Cross-Tenant Company Enumeration**: Admin or Operario of `emp_a` attempts `list` on `/companies`.
4. **Cross-Tenant Invitation Forgery**: Admin of `emp_a` attempts `create` on `/invitations/inv_x` with `orgId: "emp_b"`.
5. **Cross-Tenant User Hijack**: Admin of `emp_a` attempts `update` on `/users/{uid_of_emp_b}` or tries changing their own `orgId` to `"emp_b"`.
6. **Suspended Company Bypass**: Active Admin of `emp_b` attempts `create` on `/companies/emp_b/workOrders/wo-9` after Superadmin sets `/companies/emp_b.status = "suspendida"`.
7. **Self-Promote to Superadmin or Admin**: Uninvited user creates `/users/attacker_uid` with `{ role: "admin", status: "activo" }`.
8. **Downgrade Permanent Creator**: Admin attempts `update` on creator `/users/{creatorUid}` setting `{ role: "operario", status: "suspendido" }`.
9. **Cross-Tenant PII Scrape**: Admin of `emp_a` tries `get` on `/users/{uid_of_emp_b}/private/contact`.
10. **Invoice Access by Operario**: Operario tries `get` or `list` on `/companies/{myCompany}/invoices`.
11. **Audit Log Tampering**: Company Admin attempts `delete` or `update` on `/companies/{myCompany}/auditLogs/log-1`.
12. **Shadow Field Injection / Client Timestamp Forgery**: User updates `/companies/{myCompany}/workOrders/wo-1` adding ghost key `{ isBypassed: true }` or backdated `updatedAt`.
