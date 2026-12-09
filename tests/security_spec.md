# Security Specification & Payload-First TDD — Third Division Daily Attendance System

## 1. Core Data Invariants
1. **Role & Privilege Isolation**: No user may create or update their own `users/{uid}` document with an elevated `role` (`super_admin`, `admin`, `attendance_manager`, `supervisor`, `reports_viewer`). Self-registration is locked strictly to `role == 'employee'` and `isActive == true`. Only verified `super_admin` or `admin` users may modify roles, `isActive`, or `jobNumber`.
2. **Verified Email Gate**: All authenticated read/write rules require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation (`users` & `employees`)**: `users/{userId}` containing `email` and `jobNumber` is readable only by the document owner (`request.auth.uid == userId`) or active admins. `employees/{employeeId}` containing `phone` and `email` is readable only by authorized active division staff (`super_admin`, `admin`, `attendance_manager`, `supervisor`, `reports_viewer`) or the matching employee email, never blanket-readable to unverified or deactivated accounts.
4. **No Duplicate Attendance**: `attendance_records/{recordId}` uses deterministic document IDs (`${date}_${shift}_${employeeId}`) and verifies referenced `employeeId`, `departmentId`, and `siteId` exist, preventing duplicate attendance for the same person on the same date and shift.
5. **Approval Immutability & Terminal Lock**: Once `attendance_sessions/{sessionId}.status == 'approved'` or `attendance_records/{recordId}.isApproved == true`, non-admin attendance managers/supervisors CANNOT mutate or delete records. Only `super_admin` or `admin` may revoke approval (`status: 'revoked'`).
6. **Immutable Audit Trail**: `audit_logs/{logId}` is strictly append-only (`allow update, delete: if false;`) and enforces `actorId == request.auth.uid` and `createdAt == request.time`.
7. **Temporal Integrity & Anti-Update-Gap**: Every `create` enforces `createdAt == request.time && updatedAt == request.time` and exact key allowlists (`hasAll` + `hasOnly`). Every `update` enforces `isValid[Entity](incoming())`, `affectedKeys().hasOnly(...)`, `createdAt == existing().createdAt`, and `updatedAt == request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Privilege Escalation on Create**: Unprivileged user attempts `POST /users/{uid}` with `{ role: 'super_admin', isActive: true }`. Expected: `PERMISSION_DENIED`.
2. **Self-Privilege Escalation on Update**: Authenticated `employee` updates `/users/{uid}` changing `role` to `'admin'`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Spoofing**: User with `email: 'adelabdo1990y@gmail.com'` and `email_verified: false` attempts to read `/users` or write `/employees`. Expected: `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: `attendance_manager` creates an `attendance_records` doc containing an undocumented field `{ isAdminOverride: true }`. Expected: `PERMISSION_DENIED`.
5. **ID Poisoning**: Client attempts `setDoc` on `/employees/` with a 200-char or slash-containing ID (`bad/../../id`). Expected: `PERMISSION_DENIED`.
6. **Cross-User PII Scraping**: Disabled or `employee`-role user attempts `list` on `/users` or `/employees`. Expected: `PERMISSION_DENIED`.
7. **Mutating Approved Attendance Record**: `attendance_manager` attempts to change `status` on an `attendance_records` doc where `isApproved == true`. Expected: `PERMISSION_DENIED`.
8. **Fake Server Timestamp Spoofing**: Client sets `createdAt` to a backdated client timestamp instead of `request.time`. Expected: `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Even a `super_admin` attempts `update` or `delete` on `/audit_logs/{logId}`. Expected: `PERMISSION_DENIED`.
10. **Actor Spoofing in Audit Log**: User creates `/audit_logs/{logId}` with `actorId: 'other_admin_uid'`. Expected: `PERMISSION_DENIED`.
11. **Oversized String DoS**: Attacker submits a `100KB` `notes` string in `/attendance_records/{recordId}`. Expected: `PERMISSION_DENIED`.
12. **Orphaned Employee / Attendance Record**: Attacker writes an `attendance_records` doc pointing to a nonexistent `employeeId` or `departmentId`. Expected: `PERMISSION_DENIED`.
