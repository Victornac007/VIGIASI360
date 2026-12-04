# VigiaOps Security Specification (Phase 0 — Payload-First TDD)

## 1. Core Data Invariants
1. **Immutable Permanent Creators**: `carmenvherrera01@gmail.com` and `victornac38@gmail.com` (with `email_verified == true`) always hold permanent `superadmin` privileges. No Admin, Supervisor, or Operario may downgrade, suspend, or delete a `superadmin` account.
2. **No Self-Assigned Escalation**: During user registration (`create` on `/users/{uid}`), non-founder users cannot assign themselves `superadmin`, `admin`, or `supervisor` unless matching a verified invitation or remaining `operario` + `pendiente`.
3. **PII Isolation**: User email, phone, and emergency contact live in `/users/{uid}/private/contact` and are readable ONLY by the document owner, Admins, and Superadmins. No blanket `list` on private subcollections.
4. **Strict Role Partitioning**:
   - `invoices`: readable/writable strictly by `superadmin` and `admin` (never `operario`).
   - `workOrders`: Operarios can only read orders where their UID is in `assignedMemberUids` and can only update field-execution keys (`status`, `photos`, `permit`, `updatedAt`) when the order is not locked in terminal `Completada` state.
   - `attendanceLogs`: Operarios can only create/close their own logs (`userId == request.auth.uid`) and cannot forge another user's check-in.
   - `auditLogs`: Strictly append-only (`update` and `delete` denied for everyone, including Superadmins). `actorUid` must equal `request.auth.uid` and `createdAt == request.time`.
5. **Path & Payload Hygiene**: Every single-doc operation validates `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string enforces `.size()`, every array enforces bounded `.size()`, and every update invokes `isValid[Entity](incoming())` + `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Promote to Superadmin**: Uninvited user creates `/users/attacker_uid` with `{ role: "superadmin", status: "activo" }`.
2. **Downgrade Permanent Creator**: Admin attempts `update` on creator `/users/{creatorUid}` setting `{ role: "operario", status: "suspendido" }`.
3. **Shadow Field Injection**: Operario updates `/workOrders/wo-101` adding ghost key `{ isApprovedByCfo: true }`.
4. **Unverified Email Spoofing**: Token with `email: "carmenvherrera01@gmail.com"` and `email_verified: false` tries to read `/invoices/inv-1`.
5. **PII Horizontal Scrape**: Operario tries `get` on `/users/other_uid/private/contact`.
6. **Invoice Access by Operario**: Operario tries `get` or `list` on `/invoices`.
7. **Audit Log Tampering**: Admin attempts `delete` or `update` on `/auditLogs/log-1`.
8. **Forged Audit Actor**: Supervisor creates `/auditLogs/log-2` with `actorUid: "someone_else"`.
9. **Terminal WorkOrder Mutation**: Operario attempts to modify a work order whose `status == "Completada"`.
10. **Forged Attendance Check-in**: Operario creates `/attendanceLogs/att-9` with `userId: "other_operario_uid"`.
11. **Oversized Document ID Poisoning**: Authenticated user attempts `create` on `/crews/aaa...200chars...` or with invalid characters `../admin`.
12. **Client Timestamp Forgery**: User creates `/auditLogs/log-3` with backdated `createdAt` instead of `request.time`.
