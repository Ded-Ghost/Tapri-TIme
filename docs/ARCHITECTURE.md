# Chai Maths — Architecture

One person scans the bill, everyone taps what they had, the server does the maths, and each person pays their share over UPI.

## 1. System overview

```
 Phone / laptop (Next.js client)                         Node process (server/index.ts)
 ┌──────────────────────────────┐   REST  /api/*        ┌───────────────────────────────────────┐
 │ App Router pages (React 19)  │ ────────────────────▶ │ Router → Services (authz + validation)│
 │ Tailwind v4 + shadcn-style UI│                       │   ├─ Money engine (src/lib/engine)    │
 │ Shared money engine (preview)│ ◀──── Socket.IO ───── │   ├─ Store (JSON file, swappable)     │
 │ Image preprocessing (canvas) │   session:update      │   ├─ Gemini client (scan + interpret) │
 │ Tesseract.js (fallback OCR)  │   group:update        │   └─ Realtime fan-out (rooms)         │
 └──────────────────────────────┘                       │ Next.js request handler (pages/assets)│
                                                        └───────────────────────────────────────┘
```

- **One process.** `server/index.ts` starts one HTTP server. `/api/*` goes to our router, `/socket.io` goes to Socket.IO, and everything else goes to Next.js. All state lives in one module graph, so live updates and storage never drift apart.
- **The server owns the money.** The client shows a live preview with the same engine code. When the bill is finalised, the server recomputes everything from the stored receipt and claims. It never accepts totals from a client.
- **Each provider is swappable.** OCR, AI interpretation, storage and payment each sit behind a small interface.

### What runs where today, and what replaces it later

| Concern | Now (no external services) | Later (drop-in replacement) |
|---|---|---|
| Storage | `server/store.ts`: in-memory collections, written atomically to `data/chai-maths.json` | Prisma + PostgreSQL (schema in §3.2) |
| Identity | Device profile (name + UPI ID) in an HMAC-signed `cm_uid` cookie | Supabase Auth; the profile becomes `users` keyed by the auth uid |
| Realtime | Socket.IO rooms `session:<id>` and `group:<id>` | The same code, or Supabase Realtime if the app moves to serverless |
| Receipt OCR | Gemini Vision when `GEMINI_API_KEY` is set; otherwise Tesseract.js in the browser plus a rule-based parser | Any `ReceiptScanner` |
| Order understanding | Gemini when the key is set; otherwise a deterministic phrase matcher | Any `OrderInterpreter` |
| Payments | UPI intent links (`upi://pay?...`) and two-sided confirmation | A PSP adapter (Razorpay/Cashfree) that marks transfers confirmed from a verified webhook |

## 2. Domain model

```
User ─┬─< Membership >─── Group ───< Session ───1 Receipt ───< ReceiptItem
      │                                 │                  └──< Charge (tax/service/discount/tip/round-off)
      │                                 ├──< Participant (userId? — null for offline guests)
      │                                 ├──< Claim (participant × item, mode units|share, value)
      │                                 ├──< Payer (participant, amount paid to the restaurant)
      │                                 ├──1 Settlement snapshot (per-person breakdown)
      │                                 └──< Transfer (from → to, amount, pending|sent|confirmed)
      └──< Activity (group feed)
```

- **Group**: a persistent friend circle (`Hostel Roommates`). It has an invite code used for links and QR codes.
- **Session**: one outing or bill inside a group. Status: `draft → open → settling → settled`. The host can move it back from `settling` to `open` until any payment has been marked.
- **Participant**: anyone on a bill. A participant can be a group member, a *guest* who joined through the session link only (no group access), or an *offline person* the host added by name (someone without a phone). The host claims items on behalf of offline people.
- **Claim**: the link between a participant and a receipt item. Receipt data and member selections are stored separately, and the receipt is never changed by claims.
  - `units`: "I had 2 of the 5 chai". Stored as centi-units (`50` = half).
  - `share`: "we shared the momos". It holds a weight (default `100` = 1×). Sharers split whatever units remain after the `units` claims, in proportion to their weights. This covers equal sharing, custom ratios (2:1:1), and mixes such as "Sid had 1 plate, the rest of us shared the other".

## 3. Data storage

### 3.1 Current JSON store

`data/chai-maths.json` holds one object of normalised collections: `users, groups, memberships, sessions, participants, claims, transfers, activity`. Each receipt is embedded in its session, because it is owned 1:1 and always read together. Writes are batched and atomic: write to `*.tmp`, then rename. Nothing outside `server/services/*` touches the store, so swapping it for Prisma only changes that layer.

### 3.2 Target PostgreSQL schema (Prisma)

```prisma
model User        { id String @id @default(uuid()) authId String? @unique name String upiId String? createdAt DateTime @default(now())
                    memberships Membership[] participants Participant[] }
model Group       { id String @id @default(uuid()) name String emoji String inviteCode String @unique createdById String createdAt DateTime @default(now())
                    members Membership[] sessions Session[] activity Activity[] }
model Membership  { groupId String userId String role Role @default(MEMBER) joinedAt DateTime @default(now())
                    group Group @relation(fields:[groupId], references:[id]) user User @relation(fields:[userId], references:[id])
                    @@id([groupId, userId]) }
model Session     { id String @id @default(uuid()) groupId String hostUserId String title String status SessionStatus joinCode String @unique
                    createdAt DateTime @default(now()) finalizedAt DateTime? settledAt DateTime?
                    receipt Receipt? participants Participant[] transfers Transfer[] @@index([groupId, createdAt]) }
model Receipt     { id String @id @default(uuid()) sessionId String @unique merchant String? billDate String? printedTotal Int? source String rawText String?
                    items ReceiptItem[] charges Charge[] }
model ReceiptItem { id String @id @default(uuid()) receiptId String name String quantity Int lineTotal Int /* paise */ position Int claims Claim[] }
model Charge      { id String @id @default(uuid()) receiptId String kind ChargeKind label String amount Int /* paise, signed */ split SplitRule }
model Participant { id String @id @default(uuid()) sessionId String userId String? name String kind ParticipantKind done Boolean @default(false)
                    paidAmount Int @default(0) joinedAt DateTime @default(now()) claims Claim[] @@unique([sessionId, userId]) }
model Claim       { id String @id @default(uuid()) participantId String itemId String mode ClaimMode value Int /* centi */ @@unique([participantId, itemId]) }
model Allocation  { id String @id @default(uuid()) sessionId String participantId String sourceType String sourceId String amount Int } // finalised snapshot
model Transfer    { id String @id @default(uuid()) sessionId String fromParticipantId String toParticipantId String amount Int
                    status TransferStatus @default(PENDING) sentAt DateTime? confirmedAt DateTime? confirmedById String? providerRef String? }
model Activity    { id String @id @default(uuid()) groupId String sessionId String? kind String message String createdAt DateTime @default(now()) @@index([groupId, createdAt]) }
```

`Allocation` is the relational form of the settlement snapshot: one row for each participant and each item or charge. The JSON store keeps the same data as `session.settlement.breakdown`.

## 4. Key workflows

1. **Onboard**: first visit asks for a name and an optional UPI ID. The server creates a `User` and sets the signed cookie.
2. **Group**: create a group (emoji + name), then share `/join/<inviteCode>` as a link, QR code or the native share sheet. Joining adds a `Membership` and an activity entry.
3. **New bill**: a member starts a session and becomes its host and first participant. Any member who opens the session is added as a participant. Guests use the bill link `/?guest=<joinCode>`. In the Android app (everything on one phone), new bills include the whole gang, and the host picks for friends without the app.
4. **Scan**: the host picks or takes a photo. The client downscales and preprocesses it on a canvas (grayscale, contrast stretch, Otsu binarisation for Tesseract).
   - With a key, the image goes to `POST /api/sessions/:id/scan`, where Gemini returns schema-constrained JSON.
   - Without a key, or if Gemini fails, Tesseract.js runs on the device and `parseReceiptText` turns the text into items and charges.
   - The result always opens in the **editor**: items, quantities, line totals, charges and the printed total. The server validates it on save.
5. **Open**: the host shares the bill. Every device gets `session:update` events. A participant taps `+`/`−` on items, marks an item as shared, or types or speaks "I had two chai and half the sandwich".
6. **Interpret**: `POST /api/sessions/:id/interpret` sends Gemini, or the fallback matcher, the text plus the item list with ids. The server drops any match whose item id is not on the receipt, and anything uncertain comes back as a clarification. The user reviews the proposed claims and applies them with one tap. Nothing is invented.
7. **Issues** are computed live by the engine:
   - unassigned units
   - over-claimed items
   - sharers with nothing left to share
   - printed total ≠ items + charges
   - payments ≠ total
   - people who haven't marked done (a warning only)

   The host resolves them: split the leftovers among everyone, assign them to someone, edit claims, add a round-off line, or fix the receipt.
8. **Finalise** (host only): the server re-runs the engine. If any blocking issue remains, it rejects with a 409 that lists them. Otherwise it stores the breakdown, computes net balances from the payers, simplifies debts into transfers, and moves the session to `settling`.
9. **Settle**:
   - Each debtor sees "Pay ₹120 to Sid" and a `upi://pay` link (a QR code on desktop) built from the recipient's saved UPI ID.
   - Opening the UPI app changes nothing. The sender can mark the transfer `sent`, and only the **recipient** (or the host, for offline people) can mark it `confirmed`.
   - When every transfer is confirmed, the session becomes `settled` and joins the group history.

## 5. Money engine (`src/lib/engine`)

- **Paise only.** Every amount is an integer number of paise. Rupee strings are parsed digit by digit. Proportional splits use `BigInt` maths, so the intermediate products stay exact.
- **Largest-remainder allocation.** `allocate(total, weights)`:
  1. Give each part `floor(total × wᵢ / Σw)`.
  2. Hand out the leftover paise one at a time, in order of largest remainder. Ties go to the lower index, and participants are ordered by join time, so the result is the same every time.
  3. Negative amounts (discounts) are allocated by absolute value and then negated.
- **Per item:** the line total is allocated across claimants. A `units` claimant has weight `uᵢ × W`, and a sharer has weight `remaining × wⱼ`, where `W` is the sum of the share weights. Any unclaimed part stays in an explicit `unassigned` bucket, which blocks finalisation.
- **Per charge:** `proportional` charges (tax, service, discount, round-off; the default) are split by item subtotal. `equal` charges (optional, e.g. tip) are split among the people who ordered something.
- **Invariant, enforced by tests:** Σ participant totals = Σ line totals + Σ charges = bill total, to the paisa, for any input.
- **Settlement:**
  1. Net balance = paid − owed.
  2. Greedy matching pairs the largest debtor with the largest creditor, with deterministic tie-breaks. This gives at most n−1 transfers and handles several people paying parts of the bill.

## 6. Security and access control

- The `cm_uid` cookie holds a user id and an HMAC-SHA256 signature (`SESSION_SECRET`). It is httpOnly and SameSite=Lax.
- Every service call checks access:
  - group routes require a membership
  - session routes require a membership in the session's group *or* participation in the session (guests)
  - host-only actions require `session.hostUserId === me`
  - a participant may edit only their own claims, unless they are the host
  - transfer confirmation requires being the recipient, or the host acting for an offline recipient
- Socket rooms are joined only through an acknowledged `join` event that runs the same access check.
- Every payload is validated with zod. Money fields must be integers in range, and quantities must be whole centi-units.
- Gemini output is treated as untrusted: it is validated against the schema, item ids are cross-checked, and amounts are re-derived.

## 7. Development plan (delivery order)

1. Foundation: project, store, cookie identity, groups, invites, app shell and visual identity.
2. Receipt capture: preprocessing, Gemini scanning, Tesseract fallback, text parser, receipt editor.
3. Collaborative selection: participants, claims (units and share), live sync, done markers, issues panel, host tools.
4. Money engine and settlement: allocation, charges, breakdown, multiple payers, debt simplification, finalisation.
5. UPI: intent links, QR codes, sent/confirmed states, settled sessions, group balances and history.
6. Conversational ordering (Gemini and fallback, voice input), group insights, tests, deployment docs.
