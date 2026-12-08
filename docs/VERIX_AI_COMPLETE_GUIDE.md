# Verix AI V2 — Complete Full-Stack Project Documentation & Interview Learning Handbook

> **Purpose:** A complete, beginner-friendly yet interview-ready technical handbook covering every layer of **Verix AI V2** as actually implemented on branch `verix-v2` (including the UI Bricks 1–6 Cyber Intelligence frontend redesign).
>
> **Source-of-Truth Guarantee:** Every file path, endpoint, database column, smart contract function, test case, and known limitation in this guide comes directly from inspecting the repository source code. No credentials or `.env` secret values are exposed.

---

## Table of Contents

1. [Part 1 — Project Introduction](#part-1--project-introduction)
2. [Part 2 — Complete System Architecture](#part-2--complete-system-architecture)
3. [Part 3 — Frontend Deep Dive](#part-3--frontend-deep-dive)
4. [Part 4 — Backend Deep Dive](#part-4--backend-deep-dive)
5. [Part 5 — API Documentation](#part-5--api-documentation)
6. [Part 6 — Database Deep Dive](#part-6--database-deep-dive)
7. [Part 7 — Authentication and Security](#part-7--authentication-and-security)
8. [Part 8 — AI Deepfake Detection](#part-8--ai-deepfake-detection)
9. [Part 9 — Image Processing with Sharp](#part-9--image-processing-with-sharp)
10. [Part 10 — SHA-256 and Cryptography](#part-10--sha-256-and-cryptography)
11. [Part 11 — Blockchain and Smart Contract](#part-11--blockchain-and-smart-contract)
12. [Part 12 — Complete User Workflows](#part-12--complete-user-workflows)
13. [Part 13 — Deployment and DevOps](#part-13--deployment-and-devops)
14. [Part 14 — Testing and Debugging](#part-14--testing-and-debugging)
15. [Part 15 — Complete File-by-File Documentation](#part-15--complete-file-by-file-documentation)
16. [Part 16 — Interview Preparation](#part-16--interview-preparation)
17. [Part 17 — Beginner-to-Advanced Learning Roadmap](#part-17--beginner-to-advanced-learning-roadmap)
18. [Part 18 — Glossary](#part-18--glossary)

---

## Part 1 — Project Introduction

### What is Verix AI?
**Verix AI V2** is a full-stack **AI media forensics and cryptographic provenance** web application. It allows authenticated users to upload images (up to **20 MB**), run automated AI-generated image detection via **Sightengine**, generate an immutable **SHA-256 cryptographic fingerprint** from the exact original uploaded file bytes, store the verification record in **PostgreSQL** with a permanent UUID (`verificationId`), anchor the hash-to-result mapping on the **Ethereum Sepolia testnet** smart contract (`MediaVerify`), export a **PDF report with a QR code**, and share a **public verification URL** (`/verify/:verificationId`) that anyone can check without logging in.

### What Problem Does It Solve?
Modern generative AI tools can create photorealistic synthetic images (deepfakes, AI-generated portraits, manipulated news photos) in seconds. Once an image circulates on social media or messaging apps, viewers have two distinct problems:
1. **Detection:** Is this image likely generated or manipulated by AI?
2. **Provenance & Integrity:** Was this exact file previously analyzed, and has even a single byte of the file changed since that verification?

### Why Is Deepfake Detection Important?
Synthetic media poses risks in journalism, legal evidence, identity verification, insurance claims, financial fraud, and public misinformation. Automated AI detectors provide an analytical signal (`Real` vs `Fake` alongside a confidence score) to help human reviewers flag suspicious images early.

### What Is Digital Media Authenticity?
Digital media authenticity combines **content evaluation** (does the image exhibit synthetic generation patterns?) with **file integrity and provenance** (what exact file was inspected, when was it recorded, and can anyone independently verify that the record has not been altered?).

### Who Would Use This Application?
- Journalists, fact-checkers, and newsroom editors screening submitted photos.
- Legal, compliance, or insurance reviewers inspecting image evidence.
- Content creators and organizations wanting a timestamped SHA-256 fingerprint and QR-backed PDF verification record for media assets.
- Developers studying how AI APIs, image preprocessing, PostgreSQL, JWT authentication, and Ethereum smart contracts fit together in one system.

### What Makes Verix AI Different from a Basic Image Classifier?
A basic classifier simply uploads an image to an ML model and shows `"Real"` or `"Fake"` on screen—leaving no permanent record, no proof that the file wasn't tampered with afterward, and no way for a third party to verify the claim later. Verix AI V2 adds:
- **User accounts & JWT authentication** (`bcryptjs` + `jsonwebtoken`) with user-scoped PostgreSQL history.
- **Original-byte immutability** via `imagePrepareService.js`: oversized images (`> 12 MB` or `> 64 MP`) are compressed/resized into a *separate* buffer for Sightengine while keeping the original uploaded bytes untouched for hashing.
- **SHA-256 fingerprinting** (`crypto.createHash("sha256")`) of the original file.
- **Database persistence + UUID public verification ID** (`/verify/:verificationId`).
- **Ethereum Sepolia smart contract anchoring** (`MediaVerify.sol`) with status tracking (`pending` → `confirmed` / `failed`).
- **PDF + QR certificate generation** in the browser (`jspdf` + `qrcode`).

### What Happens When a User Uploads an Image?
1. Client validates file size (`<= 20 MB`) and image MIME type, then sends `multipart/form-data` with a `Bearer <JWT>` header to `POST /api/upload`.
2. `authMiddleware` verifies the JWT and attaches `req.user.id`; `multer` loads the file into memory (`req.file.buffer`).
3. `detectDeepfake()` runs `prepareImageForAI()` (using `sharp` if `> 12 MB` or `> 64 MP`) and calls Sightengine (`models: "genai"`).
4. `generateHash(originalBuffer)` computes the 64-character SHA-256 hex digest of the *original* untouched buffer.
5. `saveHistory()` inserts the record into PostgreSQL (`verifications` table) with a new `verification_id` UUID and `blockchain_status = 'pending'`.
6. `submitToBlockchain()` calls `storeMedia(hash, result)` on `MediaVerify.sol` via Ethers.js, saves `txHash`, waits for `tx.wait()`, and updates PostgreSQL `blockchain_status` to `'confirmed'` (or `'failed'` if submission/confirmation errors).
7. Backend returns `{ verificationId, ai, hash, txHash, blockchainStatus }`.

### Why Are AI, SHA-256, and Blockchain Used Together?
| Technology | Role in Verix AI | What It Cannot Do Alone |
|---|---|---|
| **AI (Sightengine `genai`)** | Evaluates pixel patterns to estimate whether an image is AI-generated (`score > 0.5 → "Fake"`, else `"Real"`). | Cannot prove file integrity or provide an immutable audit trail; probabilistic and can make mistakes. |
| **SHA-256 Hashing** | Produces a unique, deterministic 64-hex fingerprint of the exact original file bytes. | Cannot tell if an image is real or AI-generated; only identifies exact byte equality. |
| **Blockchain (`MediaVerify.sol`)** | Stores `hash → result` in an owner-gated smart contract on Ethereum Sepolia for tamper-evident public lookup. | Cannot inspect image pixels or store large binary images cheaply; only stores compact strings/hashes. |

### Advantages & Honest Limitations
**Advantages:**
- Clear separation of concerns across UI, REST API, DB, AI preprocessing, hashing, and smart contract.
- Original file bytes are never mutated before hashing, even when Sightengine limits require a derived copy.
- Database records survive even if the blockchain transaction fails, recording `blockchainStatus: "failed"` honestly.
- Supports Dark and Light themes (UI Bricks 1–6) with accessible controls and responsive layouts.

**Current Limitations (verified from code):**
- **AI is probabilistic:** Sightengine `genai` produces a probability score; a score `<= 0.5` is labeled `"Real"` and `> 0.5` `"Fake"`. It does not guarantee absolute truth.
- **Video/Audio not supported:** Only images (`JPEG`, `PNG`, `WebP`, `GIF`, `AVIF`, `BMP`, `TIFF`) are accepted by `multerConfig.js` and `aiService.js`.
- **Single-key smart contract writes:** Only the backend owner wallet (`onlyOwner`) can call `storeMedia()`. Users do not sign with MetaMask.
- **Duplicate hashes overwrite mapping:** `media[hash] = result` in `MediaVerify.sol` overwrites if the exact same hash is stored again, though `MediaStored` events preserve historical logs.
- **Process-local rate limiting:** Built-in in-memory route limiters (`server/middleware/rateLimit.js`) protect single-instance deployments against bursts, though counters are not shared across multiple scaled instances without a shared store (e.g., Redis).
- **Unresolved live Render verification:** Production uploads on Render previously produced `txHash: null` and `blockchainStatus: "failed"` (detailed in Part 11). While preflight validation, diagnostics, and read/write separation are now implemented in code and tested offline, live Render runtime confirmation still requires checking Render dashboard logs/environment.

### Technology Stack Summary
| Layer | Technology | Why Selected in Verix AI |
|---|---|---|
| Frontend UI | React 18 + Vite 5 + React Router 7 | Fast SPA bundling, component reuse, client-side routing (`/`, `/history`, `/login`, `/register`, `/verify/:verificationId`). |
| HTTP & Export | Axios, `react-dropzone`, `jspdf`, `qrcode` | Clean multipart uploads with Bearer headers, drag-and-drop UX, client-side PDF & QR report generation. |
| Backend Runtime | Node.js (>=20.9) + Express 5 | Unified JavaScript stack, ES modules (`"type": "module"`), async I/O, built-in `crypto` and `node:test`. |
| Upload & Image Prep | Multer 2 (`memoryStorage`) + Sharp 0.35 | Memory buffering works on stateless hosts (Render) without ephemeral disk reliance; Sharp safely compresses/resizes oversized images. |
| Database | PostgreSQL (`pg` `Pool`) | Relational integrity (`users` ↔ `verifications` foreign key), native UUID generation, parameterized SQL queries. |
| Auth & Security | `bcryptjs` + `jsonwebtoken` + `cors` | Industry-standard salted password hashing (12 rounds), stateless JWT Bearer auth, strict CORS origin allowlist. |
| AI Detection | Sightengine REST API (`node-fetch` + `form-data`) | Managed `genai` deepfake/AI-image detection without hosting heavy GPU models in the Node API. |
| Blockchain | Solidity 0.8.20 (`@openzeppelin/contracts` `Ownable`) + Ethers.js v6 + Hardhat 3 | Standard Ethereum tooling for deploying `MediaVerify` on Sepolia and submitting/reading transactions. |
| Hosting | Vercel (Frontend) + Render (Backend) + Managed PostgreSQL | Zero-ops SPA hosting with `vercel.json` rewrites and managed Node/Postgres hosting. |

---

## Part 2 — Complete System Architecture

### End-to-End Architecture Diagram

```mermaid
flowchart TB
  User["User Browser (React 18 + Vite SPA on Vercel)"]
  subgraph Frontend["Client (client/src)"]
    UI["AppShell, Navbar, ThemeToggle, Home, Dashboard, HistoryPage, Upload, AnalysisResults, VerifyPage"]
    PDF["jsPDF + QRCode Generator"]
    AuthCtx["AuthContext (localStorage: verix_token, verix_user)"]
    ThemeCtx["ThemeContext (localStorage: verix_theme)"]
  end

  subgraph Backend["Backend API (Node.js + Express 5 on Render)"]
    CORS["CORS Allowlist + express.json()"]
    AuthMW["authMiddleware (JWT Bearer Verification)"]
    Multer["Multer memoryStorage (20 MB, 7 image MIMEs)"]
    AuthCtrl["authController (bcrypt + JWT)"]
    UploadCtrl["uploadController"]
    VerifyCtrl["verifyController"]
    PublicVerify["publicVerify Route"]
    HistoryRoute["history Route"]
    Sharp["imagePrepareService (Sharp <= 12 MB / 64 MP)"]
    Hash["hashService (crypto SHA-256)"]
    AI["aiService (Sightengine Client)"]
    ChainSvc["blockchainService (Ethers.js v6)"]
  end

  DB[("PostgreSQL (users & verifications tables)")]
  Sightengine["External: Sightengine API (/1.0/check.json)"]
  Sepolia["External: Ethereum Sepolia RPC -> MediaVerify.sol"]

  User --> UI
  UI --> AuthCtx
  UI --> ThemeCtx
  UI --> PDF
  UI -- "HTTPS JSON / multipart/form-data" --> CORS
  CORS --> AuthCtrl
  CORS --> AuthMW
  CORS --> Multer
  CORS --> PublicVerify
  AuthMW --> HistoryRoute
  AuthMW --> Multer
  Multer --> UploadCtrl
  Multer --> VerifyCtrl
  AuthCtrl -- "Parameterized SQL" --> DB
  HistoryRoute -- "SELECT by user_id" --> DB
  PublicVerify -- "SELECT by verification_id" --> DB
  UploadCtrl --> AI
  AI --> Sharp
  AI -- "POST derived/original buffer" --> Sightengine
  UploadCtrl -- "Original Buffer" --> Hash
  UploadCtrl -- "INSERT pending / UPDATE status" --> DB
  UploadCtrl --> ChainSvc
  VerifyCtrl --> Hash
  VerifyCtrl --> ChainSvc
  ChainSvc -- "storeMedia / verifyMedia" --> Sepolia
```

### Component Responsibilities & Communication Boundaries

1. **Frontend (Browser / Vercel):** Renders UI, holds JWT in `localStorage`, validates selected file size (`<= 20 MB`) and type before upload, sends Axios/Fetch requests over HTTPS, renders results, and generates PDF/QR locally in the browser. It **never** holds Sightengine keys, database credentials, or Ethereum private keys.
2. **Backend (Node.js + Express on Render):** Enforces CORS, verifies JWTs, buffers uploaded files in RAM via Multer, orchestrates AI analysis, image preparation, SHA-256 hashing, PostgreSQL persistence, and Ethereum transactions.
3. **Database (PostgreSQL):** Stores persistent `users` and `verifications` rows. Only the backend connects to PostgreSQL via `DATABASE_URL`.
4. **External AI API (Sightengine):** Receives image bytes + API credentials from the backend (`server/services/aiService.js`) and returns JSON with `type.ai_generated`.
5. **Blockchain (Ethereum Sepolia + `MediaVerify.sol`):** Receives signed `storeMedia(hash, result)` transactions from the backend wallet via `RPC_URL`, and serves read-only `verifyMedia(hash)` calls.

### Local vs. External Operations

| Operation | Where It Executes | Data Transferred |
|---|---|---|
| Theme toggle, form validation, 20 MB pre-check, PDF/QR generation | Locally in User's Browser | Zero network traffic |
| JWT verification, Multer memory buffering, Sharp resizing, SHA-256 hashing | Locally inside Render Node.js server | In-memory `Buffer` |
| User CRUD, verification history persistence, public UUID lookup | Backend → Managed PostgreSQL (`DATABASE_URL`) | Parameterized SQL rows |
| Deepfake / AI image inference | Backend → `api.sightengine.com` | Image `aiBuffer` + `api_user` + `api_secret` |
| Store or read on-chain hash record | Backend → Sepolia RPC (`RPC_URL`) | Signed tx `(hash, result)` or read call `(hash)` |

---

## Part 3 — Frontend Deep Dive

### Core Frontend Technologies Used in Verix AI
- **HTML (`client/index.html`):** Single-page mount `<div id="root"></div>` plus a synchronous pre-hydration inline `<script>` in `<head>` that reads `localStorage.getItem("verix_theme")` (defaulting to `"dark"`) and sets `document.documentElement.dataset.theme` and `colorScheme` before React mounts, preventing wrong-theme flicker.
- **CSS & Design Tokens (`client/src/styles/`):** Pure modular CSS custom properties (no Tailwind or CSS-in-JS bloat). Defines Deep Navy (`#090F1C`) Dark theme and Cool White (`#F4F7FC`) Light theme with Electric Blue (`#3B82F6`) and Violet (`#8B5CF6`) accents, focus-visible rings, and `prefers-reduced-motion` overrides.
- **JavaScript & JSX:** ES Modules (`"type": "module"`), React 18 functional components with JSX.
- **Vite (`vite@^5.4.0`):** Fast dev server and Rollup production bundler (`node node_modules/vite/bin/vite.js build`).
- **React Router (`react-router-dom@^7.13.2`):** Client-side SPA routing for `/`, `/verify/:verificationId`, `/history` (wrapped in `<RequireAuth>`), `/login`, and `/register`.
- **Axios (`1.13.6`) & `fetch`:** `services/api.js` uses Axios for auth, upload, history, and file verification; `VerifyPage.jsx` uses native `fetch` for `GET /api/verify/:verificationId`.
- **React Context API & Hooks:** `AuthContext` (`token`, `user`, `isLoggedIn`, `login`, `logout`) and `ThemeContext` (`theme`, `isDark`, `isLight`, `setTheme`, `toggleTheme`) use `createContext`, `useContext`, `useState`, `useEffect`, `useCallback`, `useMemo`, `useRef`, and `useId`.

### Complete Frontend Architecture & File Responsibilities (`client/src/`)
*(Full per-file breakdown is also cross-indexed in Part 15.)*

- **`client/src/main.jsx`:** Application root. Imports `tokens.css`, `foundation.css`, `components.css`; wraps `<App />` and route pages in `<ThemeProvider>`, `<AuthProvider>`, and `<BrowserRouter>`. Defines `<RequireAuth>` to redirect unauthenticated `/history` visits to `/login` preserving `state={{ from: location.pathname }}`.
- **`client/src/App.jsx`:** Main `/` route controller. Renders `<Dashboard />` when `isLoggedIn` is true or `<HeroSection />` when logged out, followed by the `#workspace` live verification grid (`<Upload />` + `<AnalysisResults />`), landing sections (`CapabilitiesSection`, `HowItWorksSection`, `TrustSection`, `LandingFooter`), and implements `downloadPDF()` using `jsPDF` + `QRCode`.
- **`client/src/context/AuthContext.jsx` & `client/src/utils/authStorage.js`:** Persists `verix_token` and `verix_user` safely in `localStorage` with defensive parsing (`isValidUserId` accepts positive integer PostgreSQL IDs `> 0` and non-empty strings while rejecting zero, negative, float, and malformed IDs) and memoized `login` / `logout` callbacks.
- **`client/src/context/ThemeContext.jsx` & `client/src/utils/theme.js`:** Manages `"dark"` (default) and `"light"` theme state under `verix_theme` in `localStorage`, applying `data-theme` and `colorScheme` to `<html>`.
- **`client/src/services/api.js`:** Normalizes `VITE_API_URL` (falling back to `https://verix-ai-1doz.onrender.com/api`) via `resolveBaseURL()` and exports `registerAPI`, `loginAPI`, `uploadAPI`, `historyAPI`, and `verifyAPI`.
- **`client/src/components/AppShell.jsx` & `Navbar.jsx`:** Shared sticky header (`VERIX AI V2`, active route highlighting via `aria-current="page"`, logged-out `Login`/`Register` vs authenticated `History`/user chip/`Logout`, `<ThemeToggle />`, `System Online` pill, accessible mobile drawer with `Escape`-key close) and responsive `<main>` container (`default`, `wide`, `narrow`, `centered`).
- **`client/src/components/ui/*`:** Reusable Cyber Intelligence primitives: `Button`, `Card`, `SectionHeader`, `StatusBadge`, `Input`, `Alert`, `Loader`, `EmptyState`, and `Divider`.
- **`client/src/components/home/*`:** Modular homepage sections (`HeroSection.jsx`, `AnalysisVisual.jsx` clearly labeled as an illustrative sample, `CapabilitiesSection.jsx`, `HowItWorksSection.jsx`, `TrustSection.jsx`, `LandingFooter.jsx`).
- **`client/src/components/Upload.jsx`:** Accessible `react-dropzone` upload panel validating the **20 MB** client-side limit (`MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024`) and 7 image MIME types (`validateSelectedFile`), managing object URL cleanup (`URL.revokeObjectURL`), showing selected file metadata (`Change`/`Remove`), clearing stale analysis/verification results before retries via `executeAnalyzeUpload` / `executeVerifyLookup`, calling `uploadAPI`/`verifyAPI`, and mapping HTTP errors (`401`, `413`, `400`, `422`, `503`) to clear inline `<Alert>` messages.
- **`client/src/components/AnalysisResults.jsx`:** Separates **AI Forensics** (classification badge, AI-Generated Score SVG ring + bar, insight), **Cryptographic Proof** (original-file SHA-256 hash + copy, `verificationId` + copy + `/verify/:id` link), **Blockchain Provenance** (`BlockchainStatusBadge`, `txHash` + Sepolia Etherscan link only when valid `0x` 64-hex), **On-Chain Hash Verification** (`verifyResult` via `interpretVerifyResponse`), and **Download PDF Certificate**.
- **`client/src/pages/Dashboard.jsx`:** Renders `<DashboardView />` fed by `historyAPI(token)`. Computes real counts (`computeVerificationMetrics`: total, Real, Fake, Confirmed, Pending, Failed, Legacy, Suspicious), proportional segmented breakdown bars, and 5 newest records.
- **`client/src/pages/HistoryPage.jsx`:** Renders `<HistoryView />` fed by `historyAPI(token)`. Provides client-side search (across `verificationId`, `hash`, `result`, `txHash`, `blockchainStatus`), AI result filter pills (`All results`, `Real`, `Fake`, `Suspicious`), blockchain status pills (`All statuses`, `Confirmed`, `Pending`, `Failed`), desktop audit table (`> 860px`), and mobile stacked cards (`<= 860px`).
- **`client/src/pages/VerifyPage.jsx`:** Public verification page at `/verify/:verificationId` calling `GET /api/verify/:verificationId` via `getPublicVerifyUrl()`. Renders `<VerifyResultView />` clearly separating **AI Classification**, **Blockchain Status** (`describeBlockchainStatus`), **AI-Generated Score** (`Unavailable` if missing—never `0%`), **SHA-256 Hash**, **Recorded At**, and **Transaction Hash** + explorer link when available.
- **`client/src/pages/LoginPage.jsx` & `RegisterPage.jsx`:** Client-validated auth forms calling `loginAPI` / `registerAPI`, storing session via `AuthContext.login()`, and redirecting to intended route (`location.state?.from || "/"`).

### Important Frontend Code Example — Safe 20 MB & MIME Validation (`client/src/utils/workspace.js`)
```js
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

export function validateSelectedFile(file) {
  if (!file) {
    return { valid: false, error: "Please select an image file first." };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File is too large (${formatFileSize(file.size)}). Maximum allowed file size is 20 MB.`,
    };
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      valid: false,
      error: `Unsupported file format (${file.type}). Accepted formats: ${SUPPORTED_IMAGE_FORMATS.join(", ")}.`,
    };
  }
  return { valid: true, error: null };
}
```

### Important Frontend Workflow — PDF + QR Certificate Generation (`client/src/App.jsx`)
When the user clicks **Download PDF Certificate**, `downloadPDF()` creates a `jsPDF` document locally in the browser, writes the AI result, formatted confidence (or `"Unavailable"`), blockchain status, SHA-256 hash, and timestamp, encodes `${window.location.origin}/verify/${result.verificationId}` into a PNG data URL via `QRCode.toDataURL(...)`, embeds the QR image at `(140, 40, 50, 50)`, and downloads `verix-report.pdf`.

---

## Part 4 — Backend Deep Dive

### Node.js & Express.js Fundamentals in Verix AI
- **Node.js:** Executes JavaScript on the server (`engines.node >= 20.9.0`), using ES Modules (`"type": "module"` in `server/package.json`).
- **Express 5 (`express@^5.2.1`):** Provides routing (`express.Router()`), JSON body parsing (`express.json()`), middleware chaining (`authMiddleware → upload.single("file") → controller`), and a 4-argument global error handler `(err, req, res, _next)`.
- **REST API Pattern:** Resources are exposed over HTTP (`POST /api/auth/login`, `POST /api/upload`, `GET /api/history`, `GET /api/verify/:verificationId`) returning structured JSON and semantic HTTP status codes (`200`, `201`, `400`, `401`, `404`, `409`, `413`, `422`, `500`, `503`).
- **Async/Await & Promises:** All DB queries, Sightengine `fetch` calls, Sharp image encoding, bcrypt hashing, and Ethereum `tx.wait()` calls use `async/await` wrapped in `try/catch` blocks so rejections never crash the server silently.

### Complete Request Lifecycle Example (`POST /api/upload`)
```
Client POST /api/upload (Authorization: Bearer <jwt>, multipart file)
  │
  ▼ 1. Express CORS & app.use("/api", uploadRoutes)
  │
  ▼ 2. authMiddleware (server/middleware/authMiddleware.js)
  │     ├─ Checks "Bearer " prefix & verifies JWT with process.env.JWT_SECRET
  │     └─ Sets req.user = { id: decoded.userId } (or returns 401)
  │
  ▼ 3. upload.single("file") (server/middleware/multerConfig.js)
  │     ├─ Checks ALLOWED_MIME_TYPES (else passes UNSUPPORTED_MIME_TYPE → 400)
  │     └─ Buffers <= 20 MB into req.file.buffer (else LIMIT_FILE_SIZE → 413)
  │
  ▼ 4. uploadController.uploadFile(req, res)
  │     ├─ detectDeepfake(originalBuffer, file.mimetype) → Sightengine API
  │     ├─ generateHash(originalBuffer) → 64-char SHA-256 hex
  │     ├─ saveHistory(...) → PostgreSQL INSERT (status = 'pending') → verificationId
  │     ├─ submitToBlockchain(hash, aiResult.result) → Sepolia tx → tx.wait()
  │     └─ updateBlockchainStatus(verificationId, txHash, 'confirmed'|'failed')
  │
  ▼ 5. res.json({ verificationId, ai, hash, txHash, blockchainStatus })
```

### Active vs. Legacy Backend Files (`server/`)
- **Entry Point (`server/app.js`):** Loads `dotenv/config` first (critical in ESM because imports hoist), calls `await initDB()` (failing fast with `process.exit(1)` if DB init fails), configures CORS allowlist (`isOriginAllowed`), attaches `express.json()`, mounts 5 active routers (`uploadRoutes`, `verifyRoutes`, `history`, `auth`, `publicVerify`), exposes `GET /` and `GET /api/test`, registers the global error handler (`UNSUPPORTED_MIME_TYPE → 400`, `LIMIT_FILE_SIZE → 413`, `entity.parse.failed → 400`, fallback `500`), and listens on `process.env.PORT || 5000`.
- **Active Routes:** `auth.js`, `uploadRoutes.js`, `verifyRoutes.js`, `history.js`, `publicVerify.js`.
- **Legacy/Unused Files:** `routes/historyRoutes.js` (old unauthenticated history route), `routes/verify.js` (unmounted `GET /verify-hash/:hash` snippet missing `Router` import), `utils/fileHandler.js` (unmounted bare `multer` instance without limits).

---

## Part 5 — API Documentation

All active routes are mounted under `/api` in `server/app.js` (plus two health routes at `/` and `/api/test`).

| Method | Endpoint | Purpose | Auth | Request Body / Params | Success Response | Error Statuses | Frontend Caller | Backend Handler |
|---|---|---|---|---|---|---|---|---|
| `GET` | `/` | Plain text health check | No | None | `"Backend Running 🚀"` | — | Manual/monitoring | `app.js` |
| `GET` | `/api/test` | JSON health check | No | None | `{ "message": "Backend working 🚀" }` | — | Manual/monitoring | `app.js` |
| `POST` | `/api/auth/register` | Register user & issue JWT | No | JSON `{ name, email, password }` | `201`: `{ token, user: { id, name, email, createdAt } }` | `400`, `409`, `500` | `Login/RegisterPage` via `registerAPI` | `authController.register` |
| `POST` | `/api/auth/login` | Authenticate user & issue JWT | No | JSON `{ email, password }` | `200`: `{ token, user: { id, name, email, createdAt } }` | `400`, `401`, `500` | `LoginPage` via `loginAPI` | `authController.login` |
| `GET` | `/api/auth/me` | Fetch current user profile | Yes (JWT) | Header `Authorization: Bearer <token>` | `200`: `{ user: { id, name, email, createdAt } }` | `401`, `404`, `500` | (Available; not currently called by `client/`) | `authController.me` |
| `POST` | `/api/upload` | AI detect + SHA-256 + DB + blockchain | Yes (JWT) | `multipart/form-data` field `file` (<= 20 MB image) | `200`: `{ verificationId, ai: { result, confidence }, hash, txHash, blockchainStatus }` | `400`, `401`, `413`, `422`, `500`, `503` | `Upload.jsx` via `uploadAPI` | `uploadController.uploadFile` |
| `POST` | `/api/verify` | Public on-chain check by uploaded file hash | No | `multipart/form-data` field `file` (<= 20 MB image) | `200`: `{ verified: true, result }` or `{ verified: false, message }` | `400`, `413`, `500` | `Upload.jsx` via `verifyAPI` | `verifyController.verifyFile` |
| `GET` | `/api/history` | Get authenticated user's verification records | Yes (JWT) | Header `Authorization: Bearer <token>` | `200`: Array of `{ verificationId, hash, result, confidence, time, txHash, blockchainStatus }` | `401`, `500` | `Dashboard.jsx` & `HistoryPage.jsx` via `historyAPI` | `routes/history.js` → `historyService.getHistory` |
| `GET` | `/api/verify/:verificationId` | Public lookup by UUID verification ID | No | URL param `verificationId` (UUID v4 format) | `200`: `{ verificationId, hash, result, confidence, verifiedAt, txHash, blockchainStatus }` | `400`, `404`, `500` | `VerifyPage.jsx` (`fetch`) | `routes/publicVerify.js` |

### Important HTTP & Contract Details
- **Axios Multipart Boundary Rule (`client/src/services/api.js`):** When sending `FormData`, Axios automatically derives `Content-Type: multipart/form-data; boundary=...`. Setting `Content-Type` manually would omit the boundary and break Multer parsing.
- **401 Handling on Frontend:** `Upload.jsx`, `Dashboard.jsx`, and `HistoryPage.jsx` all check `err.response?.status === 401`, call `logout()` from `AuthContext`, and redirect to `/login`.
- **Error Status Meanings:**
  - `400`: Missing required fields, invalid JSON (`entity.parse.failed`), invalid UUID format, or unsupported MIME type (`UNSUPPORTED_MIME_TYPE`).
  - `401`: Missing/expired/invalid JWT or wrong email/password.
  - `409`: Email already registered.
  - `413`: Upload exceeds 20 MB (`LIMIT_FILE_SIZE`) or image cannot fit Sightengine's `12 MB / 64 MP` limit (`PROVIDER_FILE_TOO_LARGE`).
  - `422`: Corrupt/unreadable image or `< 8x8` pixels (`INVALID_MEDIA`).
  - `503`: Missing Sightengine credentials, 15s timeout, rate/usage limit (`429`), or upstream `5xx`.

---

## Part 6 — Database Deep Dive

### PostgreSQL Setup & Connection Pooling (`server/db/index.js`)
Verix AI uses `pg.Pool` configured via `process.env.DATABASE_URL` with `ssl: { rejectUnauthorized: false }` (standard for managed hosts like Neon/Supabase/Render). If `DATABASE_URL` is missing, `db/index.js` logs a fatal error and exits immediately (`process.exit(1)`). Every query goes through `query(text, params)` using parameterized placeholders (`$1`, `$2`, ...) to prevent SQL injection.

### Actual Schema (`server/db/init.js`)

```mermaid
erDiagram
  USERS ||--o{ VERIFICATIONS : "owns (ON DELETE CASCADE)"
  USERS {
    SERIAL id PK
    VARCHAR_100 name
    VARCHAR_255 email UK
    VARCHAR_255 password_hash
    TIMESTAMPTZ created_at
    TIMESTAMPTZ updated_at
  }
  VERIFICATIONS {
    SERIAL id PK
    VARCHAR_64 hash
    VARCHAR_20 result
    NUMERIC_5_4 confidence
    TIMESTAMPTZ timestamp
    INTEGER user_id FK "nullable"
    UUID verification_id UK
    VARCHAR_66 tx_hash "nullable"
    VARCHAR_20 blockchain_status "legacy|pending|confirmed|failed"
  }
```

#### Table 1: `users`
| Column | Type | Constraints | Purpose |
|---|---|---|---|
| `id` | `SERIAL` | `PRIMARY KEY` | Internal numeric user identifier stored inside JWT (`{ userId }`). |
| `name` | `VARCHAR(100)` | `NOT NULL` | Display name (validated 2–100 chars). |
| `email` | `VARCHAR(255)` | `NOT NULL UNIQUE` | Normalized lowercase email used for login. |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Salted `bcryptjs` hash (never returned to clients). |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Account creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Last update timestamp. |

#### Table 2: `verifications`
| Column | Type | Constraints | Purpose |
|---|---|---|---|
| `id` | `SERIAL` | `PRIMARY KEY` | Internal sequential row ID (never exposed in public/history APIs). |
| `hash` | `VARCHAR(64)` | `NOT NULL` | Lowercase hex SHA-256 hash of original uploaded file. |
| `result` | `VARCHAR(20)` | `NOT NULL` | AI verdict (`"Real"` or `"Fake"`). |
| `confidence` | `NUMERIC(5,4)` | `NOT NULL DEFAULT 0` | Raw Sightengine `type.ai_generated` score (`0.0000`–`1.0000`). Note: `pg` may return `NUMERIC` as a string, so frontend parses via `Number()`. |
| `timestamp` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Record creation time. |
| `user_id` | `INTEGER` | `REFERENCES users(id) ON DELETE CASCADE` (nullable) | Owner user ID (nullable for pre-Brick-3 seeded records). |
| `verification_id` | `UUID` | `UNIQUE DEFAULT gen_random_uuid()` | Public permanent UUID used in `/verify/:verificationId` and QR codes. |
| `tx_hash` | `VARCHAR(66)` | Nullable | Ethereum transaction hash (`0x` + 64 hex chars), or `NULL` if tx failed before submission or legacy. |
| `blockchain_status` | `VARCHAR(20)` | Nullable (`'legacy' \| 'pending' \| 'confirmed' \| 'failed'`) | Tracks blockchain write lifecycle; backfilled to `'legacy'` for pre-Brick-7 rows. |

### User-Scoped History Isolation
In `server/routes/history.js` and `server/services/historyService.js`:
```sql
SELECT
  verification_id   AS "verificationId",
  hash,
  result,
  confidence,
  timestamp         AS time,
  tx_hash           AS "txHash",
  blockchain_status AS "blockchainStatus"
FROM verifications
WHERE user_id = $1
ORDER BY timestamp DESC
```
`userId` is taken strictly from `req.user.id` (set by `authMiddleware` after verifying the JWT), never from query params or request body. Therefore, one user can never read another user's verification history.

---

## Part 7 — Authentication and Security

### Password Hashing, Input Validation & Timing-Attack Mitigation (`server/controllers/authController.js`)
- **Startup & Pre-Insert `JWT_SECRET` Guard:** `server/app.js` fails fast if `JWT_SECRET` is missing/blank, and `register()` checks `JWT_SECRET` *before* inserting a user row so misconfiguration never creates orphan accounts.
- **Registration:** Validates `req.body` shape and string field types (`400` on malformed objects/arrays/types), email regex, password length (`8–128`), and name length (`2–100`). Checks duplicate email (`409`), hashes password with `bcrypt.hash(password, 12)` (`BCRYPT_ROUNDS = 12`), inserts user, and returns `201` with a JWT + `safeUser` (omitting `password_hash`).
- **Login:** Validates string inputs, always runs `bcrypt.compare(password, storedHash)` against a `dummyHash` even when the email does not exist (timing-attack protection), and returns a generic `401` (`"Invalid email or password"`) on any mismatch.

### JWT Lifecycle (`authMiddleware.js` + `AuthContext.jsx`)
- **Signing:** `jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "7d" })`. Minimal payload (`userId` only).
- **Storage:** Frontend stores the token under `localStorage` key `verix_token` and safe user object under `verix_user` (restoring positive integer PostgreSQL IDs and non-empty string IDs via `authStorage.js`).
- **Verification:** Protected endpoints (`POST /api/upload`, `GET /api/history`, `GET /api/auth/me`) extract and trim `Authorization: Bearer <token>`, verify signature and expiration with `jwt.verify(token, secret)`, and attach `req.user = { id: decoded.userId }`.

### Input, Rate Limiting, HTTP Hardening & CORS Defenses
- **CORS (`server/app.js`):** Strict allowlist permitting only `http://localhost:5173`, `https://verix-ai.vercel.app`, and anchored regexes for Prem's Vercel preview deployments. Requests with disallowed origins receive no `Access-Control-Allow-Origin` header.
- **HTTP Hardening (`securityHeaders.js` + `app.js`):** Sets `trust proxy = 1` (for Render's reverse proxy), disables `x-powered-by`, enforces `express.json({ limit: "100kb" })`, and applies security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` over HTTPS).
- **Route Rate Limiting (`server/middleware/rateLimit.js`):** Process-local fixed-window limiters protect `/api/auth/register` & `/login` (`15/15m`), `/api/upload` (`10/15m` per user/IP), `/api/verify` (`30/15m`), and `/api/verify/:verificationId` (`60/15m`), returning `429` with `RateLimit-*` and `Retry-After` headers. *(Caveat: process-local counters are not shared across multiple horizontal Render instances.)*
- **Upload Gate (`multerConfig.js`):** Enforces `20 MB` max file size and `ALLOWED_MIME_TYPES` (7 image formats) before the controller runs.
- **Safe Error Hygiene:** Never leaks stack traces, database URLs, `JWT_SECRET`, Sightengine credentials, `PRIVATE_KEY`, or RPC API-key URLs in HTTP responses or sanitized blockchain logs.
- **Security Trade-offs:** `localStorage` JWTs rely on strict XSS hygiene (`HttpOnly` cookies would harden against XSS token theft), and multi-instance deployments would need Redis-backed rate limiting instead of in-memory counters.

---

## Part 8 — AI Deepfake Detection

### Sightengine Integration (`server/services/aiService.js`)
When `detectDeepfake(fileBuffer, mimeType, deps)` runs:
1. **MIME validation:** Rejects anything outside the 7 supported image MIME types with `UNSUPPORTED_MIME_TYPE` (`400`).
2. **Credential check:** Fails fast with `MISSING_CREDENTIALS` (`503`) if `SIGHTENGINE_USER` or `SIGHTENGINE_SECRET` is unset.
3. **Buffer preparation:** Calls `prepareImageForAI(fileBuffer, mimeType)` to ensure the payload sent to Sightengine satisfies `<= 12 MB` and `<= 64 MP` (and `>= 8x8 px`), **without mutating `fileBuffer`**.
4. **Multipart POST:** Sends `media` (`upload.<ext>`), `models: "genai"`, `api_user`, and `api_secret` to `https://api.sightengine.com/1.0/check.json` with a **15-second `AbortController` timeout** (`TIMEOUT_MS = 15_000`).
5. **Error classification (`classifySightengineError`):** Distinguishes rate/usage limits (`429` / `usage_limit` / `rate_limit` → `503`), size/megapixel limits (`code 14` / `413` → `413`), invalid/too-small media (`code 16` / `media_error` → `422`), and upstream `5xx` (`503`).
6. **Score validation & classification:** Reads `data.type?.ai_generated` (rejects `null`, `undefined`, `NaN`, strings, or out-of-range values with `MISSING_SCORE`/`INVALID_SCORE`), then classifies:
   ```js
   return {
     result: score > 0.5 ? "Fake" : "Real",
     confidence: score,
   };
   ```

### Critical Nuance on Confidence Score
In the current codebase (`aiService.js` lines 111–118), `confidence` is the raw Sightengine `type.ai_generated` probability (`0.0` to `1.0`):
- `0.95` → `> 0.5` → `"Fake"` (95% AI-generated probability).
- `0.04` → `<= 0.5` → `"Real"` (4% AI-generated probability, i.e., low synthetic likelihood).
- `0.50` → `<= 0.5` → `"Real"` (threshold is strictly `> 0.5`).

**Probabilistic Nature:** AI detectors are statistical models trained on known generators. Novel generators, heavy social-media recompression, screenshots, or edge-case photography can cause false positives or false negatives. Sightengine provides an analytical signal, **not** mathematical proof of truth.

---

## Part 9 — Image Processing with Sharp

### Why Image Preprocessing Is Needed (`server/services/imagePrepareService.js`)
Verix AI accepts user uploads up to **20 MB** (`multerConfig.js`), whereas Sightengine enforces stricter upstream limits:
- `PROVIDER_MAX_BYTES = 12 * 1024 * 1024` (**12 MB**)
- `PROVIDER_MAX_PIXELS = 64_000_000` (**64 megapixels**, `width * height`)
- `PROVIDER_MIN_DIMENSION = 8` (**8 × 8 pixels** minimum)

To support high-resolution camera photos (e.g., 17 MB uncompressed TIFF or 72 MP PNG) **without breaking SHA-256 verification of the user's original file**, `prepareImageForAI(originalBuffer, mimeType)` uses **Sharp** (`sharp@^0.35.6`):

1. **Render Free-Tier Memory Guard:** Sets `sharp.concurrency(1)` and `sharp.cache(false)` at module load so libvips does not exhaust RAM on constrained containers.
2. **Header Metadata & Corruption Check:** Calls `sharp(originalBuffer).metadata()`. Corrupt files throw `INVALID_MEDIA` (`422`), extreme pixel-bomb headers (`> ~268 MP`) map to `PROVIDER_FILE_TOO_LARGE` (`413`), and images `< 8x8 px` throw `INVALID_MEDIA` (`422`) *before* calling Sightengine.
3. **Fast Pass-Through:** If `originalBuffer.length <= 12 MB` and `width * height <= 64 MP`, it returns the **exact original buffer reference** (`transformed: false`).
4. **Derived AI Buffer Path:** Otherwise, it builds a **separate** `aiBuffer` targeting `<= 10 MB` (`DERIVED_TARGET_BYTES`):
   - **Format selection (`pickOutputMimeType`):** Preserves transparency using `image/webp` for PNG/WebP/GIF/AVIF; uses `image/jpeg` (`mozjpeg: true`) for JPEG/BMP/TIFF.
   - **Stage 1 — Quality-first compression:** Tries quality steps `[88, 78, 68]` at original dimensions (only pre-fitting to 64 MP if pixel count exceeded 64 MP).
   - **Stage 2 — Progressive resize:** Only if compression alone still exceeds `10 MB`, scales by `[0.85, 0.7, 0.55, 0.4]` (respecting a `300px` soft floor `RECOMMENDED_MIN_DIMENSION` when original allows it) with qualities `[80, 65]`.
   - If all steps still exceed `10 MB`, throws `PROVIDER_FILE_TOO_LARGE` (`413`).

### Original Buffer vs. Derived AI Buffer (Simple Example)
Suppose a photographer uploads `wedding_raw.tiff` (`17.28 MB`, `2400 × 2400`):
- `aiBuffer` sent to Sightengine is compressed to `upload.jpg` (`< 10 MB`).
- `hashService.generateHash(originalBuffer)` hashes the **exact 17.28 MB `originalBuffer`**, NOT `aiBuffer`.
- Later, when anyone uploads `wedding_raw.tiff` to `POST /api/verify`, `verifyController` hashes those exact `17.28 MB` bytes and finds the **matching** on-chain SHA-256 record! If Verix AI had hashed `aiBuffer`, the original file would never verify on-chain!

---

## Part 10 — SHA-256 and Cryptography

### Cryptographic Hashing Fundamentals
- **What a Hash Function Is:** A one-way mathematical algorithm that maps arbitrary-length binary data (`Buffer`) into a fixed-length digest.
- **Why SHA-256 Outputs 256 Bits / 64 Hex Characters:** SHA-256 always outputs **256 bits** (`32 bytes`). Each hexadecimal digit represents 4 bits (`2^4 = 16`), so `256 / 4 = 64` hexadecimal characters (`0`–`9`, `a`–`f`).
- **Deterministic:** Identical input bytes *always* produce the exact same 64-char hash.
- **Avalanche Effect:** Changing **1 single bit** (e.g., flipping 1 pixel, editing EXIF metadata, re-saving/compressing, or resizing) produces a completely unrelated hash.
- **Preimage & Collision Resistance:** You cannot reverse-engineer the original image from its SHA-256 hash (**hashing is NOT encryption**—encryption is reversible with a key; hashing is one-way), and finding two different files with the same SHA-256 digest is computationally infeasible.

### Implementation in Verix AI (`server/services/hashService.js`)
```js
import crypto from "crypto";

// Works directly on the immutable in-memory Buffer
export const generateHash = (buffer) => {
  return crypto.createHash("sha256").update(buffer).digest("hex");
};
```

### Concrete Outcomes Under File Changes
| Scenario | SHA-256 Result | Blockchain `verifyMedia(hash)` Match? |
|---|---|---|
| Same original image uploaded again | Identical 64-hex string | **Yes** (if previously stored on-chain) |
| 1 byte changed (e.g., metadata stripped or 1 pixel altered) | Completely different 64-hex string | **No** |
| Image resized or recompressed (e.g., sent through WhatsApp) | Completely different 64-hex string | **No** |

---

## Part 11 — Blockchain and Smart Contract

### Blockchain Fundamentals in Verix AI
- **Ethereum & Sepolia Testnet:** Verix AI targets **Sepolia**, Ethereum's public proof-of-stake test network (configured in `blockchain/hardhat.config.ts`). Transactions pay test gas in `SepoliaETH` and are publicly inspectable on `https://sepolia.etherscan.io/tx/<txHash>`.
- **Smart Contract (`blockchain/contracts/MediaVerify.sol`):** Compiled Solidity `^0.8.20` program inheriting OpenZeppelin's `Ownable` access control.
- **Ethers.js v6 (`server/services/blockchainService.js`):** Separates read-only vs. write paths without caching broken providers:
  - **Read-only (`verifyFromBlockchain`):** Requires only `RPC_URL` and `CONTRACT_ADDRESS` (no `PRIVATE_KEY`), verifies Sepolia chain ID (`11155111`) + deployed contract bytecode (`getCode !== "0x"`), and distinguishes genuine missing records (`null` → HTTP `200 { verified: false }`) from invalid config / RPC outages (throws `BlockchainServiceError` → HTTP `503` with zero internal details leaked).
  - **Preflight & Health (`checkBlockchainHealth`):** Runs non-fatally at startup to log safe diagnostic status (`healthy | degraded | unavailable | misconfigured`), verifying `RPC_URL` format, `CONTRACT_ADDRESS`, `PRIVATE_KEY` format (never logged), Sepolia chain ID, bytecode presence, `contract.owner() === wallet.address`, and non-zero `SepoliaETH` balance.
  - **Write (`submitToBlockchain` + `waitForTransactionConfirmation`):** Validates write config, serializes concurrent broadcasts within the single Node process via `enqueueWriteOperation` (note: process-local lock does not coordinate across multiple instances), checks `owner()`, balance, and gas affordability prior to `storeMedia()`, and wraps broadcast/confirmation with local timeouts.

### Smart Contract Breakdown (`MediaVerify.sol`)
- **State Variable:** `mapping(string => string) private media;` — maps a 64-char SHA-256 hex string to the AI result string (`"Real"` or `"Fake"`).
- **Event:** `event MediaStored(string indexed hash, string result, uint256 timestamp);`
- **Constructor:** `constructor(address initialOwner) Ownable(initialOwner) {}` — sets the deployer wallet as `owner`.
- **Write Function (`onlyOwner`):**
  ```solidity
  function storeMedia(string memory hash, string memory result) public onlyOwner {
      media[hash] = result;
      emit MediaStored(hash, result, block.timestamp);
  }
  ```
  Only the backend owner wallet can write records; arbitrary external wallets are rejected (`OwnableUnauthorizedAccount`). Note that re-storing the same `hash` overwrites `media[hash]` while emitting a new `MediaStored` event.
- **Read Function (Public `view`):**
  ```solidity
  function verifyMedia(string memory hash) public view returns (string memory) {
      return media[hash];
  }
  ```
  Anyone can call `verifyMedia(hash)` without gas fees or authentication; returns `""` if not found.

### Complete Submission & Status Lifecycle (`uploadController.js` & `historyService.js`)
1. `saveHistory()` inserts PostgreSQL row **before** blockchain submission with `blockchain_status = 'pending'` and returns `verificationId`.
2. `submitToBlockchain(hash, aiResult.result, { onLateBroadcast })` validates config/preflight and acquires the process-local write queue (`idle` → `busy` → `waiting_broadcast` on local timeout, preventing nonce collisions within a single Node instance; multi-instance coordination is a known limitation). If the safety timeout elapses while `storeMedia()` remains unresolved, the queue marks itself `blocked` (`WRITE_QUEUE_BLOCKED`, HTTP `503`, `retryable: true`, `uncertain: false`) without releasing into concurrent writes, rejects subsequent write attempts safely without entering broadcast, and recovers cleanly back to `idle` only once the original broadcast settles.
3. Backend immediately persists `tx.hash` in PostgreSQL (`status = 'pending'`), using `COALESCE($1, tx_hash)` in SQL so a known `txHash` can never be overwritten with `NULL`.
4. `waitForTransactionConfirmation(tx, { onLateConfirmation })` awaits receipt confirmation (`receipt.status === 1` → updates `blockchain_status = 'confirmed'`), classifying definitive reverts (`TX_CONFIRMATION_FAILED`) separately from uncertain RPC/polling errors (`TX_CONFIRMATION_UNCERTAIN`).
5. **Definitive failure vs. uncertain timeout & late reconciliation:**
   - Failure *before* broadcast → `txHash: null`, `blockchainStatus: "failed"`.
   - Blocked write queue (`WRITE_QUEUE_BLOCKED`) → `txHash: null`, `blockchainStatus: "failed"` (definitively not submitted, never misclassified as `"pending"`).
   - Definitive failure/revert *after* broadcast → preserves `txHash`, `blockchainStatus: "failed"`.
   - Local submission or confirmation timeout (`TX_SUBMISSION_UNCERTAIN` / `TX_CONFIRMATION_UNCERTAIN`) → returns promptly with `blockchainStatus: "pending"` (preserving `txHash` if already broadcast) without auto-resubmitting. When a late `storeMedia()` broadcast resolves, `persistLateTxHash` records the hash on matching `'pending'` rows and launches confirmation tracking (`waitForTransactionConfirmation`) strictly once; `finalizeLateConfirmation` and `finalizeLateRevert` update matching `'pending'` rows without overwriting terminal states or clearing hashes, and provider cleanup is deferred until all confirmation/callback work completes.
6. **Database Sync Reporting (`dbSynced`):** The `/api/upload` response tracks `blockchainStatus` (actual chain outcome) separately from `dbSynced` (`true`/`false`, plus `persistenceWarning` when a post-broadcast PostgreSQL update fails) so confirmed on-chain writes are never misreported as synced to DB when PostgreSQL fails.

### Distinguishing Proof Layers
- **AI Classification:** Sightengine probability decision (`Real` / `Fake`).
- **Database Verification Record:** Row in PostgreSQL identified by `verificationId`.
- **Blockchain Transaction Submission:** `txHash` created when RPC accepts the signed transaction (`pending`).
- **Confirmed On-Chain Record:** Block mined (`tx.wait()` succeeded → `confirmed`).
- **Public Verification:** `/verify/:verificationId` reads PostgreSQL (showing DB existence + `blockchainStatus` + `txHash`), whereas `POST /api/verify` hashes a re-uploaded file and queries `contract.verifyMedia(hash)` directly on-chain (returning `503` if RPC/config is unavailable rather than misreporting `"Not Found"`).

### Unresolved Production Issue (Render Diagnosis Status)
During earlier production testing on Render, image uploads produced valid database records containing a successful AI classification (`ai`) and original-file SHA-256 `hash`, with `txHash: null` and `blockchainStatus: "failed"`.
- **What code traces prove:** `submitToBlockchain()` threw *before* returning a `tx` object (so no broadcast hash existed), and `uploadController.js` preserved the AI/DB record as `'failed'`.
- **Why live confirmation is still needed:** Local mocked/Hardhat tests do **not** verify Render's live environment variables or RPC endpoint. Confirming the exact Render failure requires checking Render runtime logs for the structured `[blockchain]` diagnostic line (`code`, `expectedChain`, `actualChain`, `wallet`, `ownerMatches`) and privately verifying `RPC_URL`, `PRIVATE_KEY`, `CONTRACT_ADDRESS`, and `SepoliaETH` balance in the Render dashboard.

---

## Part 12 — Complete User Workflows (Sequence Diagrams)

### 1. New User Registration & 2. User Login
```mermaid
sequenceDiagram
  actor U as User
  participant UI as RegisterPage / LoginPage
  participant API as authController
  participant DB as PostgreSQL (users)
  U->>UI: Submit form (client validation)
  UI->>API: POST /api/auth/register or /api/auth/login
  API->>DB: SELECT / INSERT users (bcrypt 12 rounds)
  DB-->>API: User row (id, name, email, created_at)
  API-->>UI: 201/200 { token (JWT), user }
  UI->>UI: AuthContext.login() -> localStorage(verix_token, verix_user)
```

### 3–9. Authenticated Upload, Sharp Prep, Sightengine, SHA-256, PostgreSQL & Blockchain
```mermaid
sequenceDiagram
  actor U as Authenticated User
  participant UI as Upload.jsx / AnalysisResults.jsx
  participant MW as authMiddleware + Multer (20 MB)
  participant UC as uploadController
  participant SH as imagePrepareService (Sharp)
  participant SE as Sightengine API
  participant DB as PostgreSQL (verifications)
  participant BC as Ethers.js -> Sepolia (MediaVerify)

  U->>UI: Drop/select image (<= 20 MB) & click Analyze Media
  UI->>MW: POST /api/upload (Bearer JWT, FormData file)
  MW->>UC: req.user.id + req.file.buffer (originalBuffer)
  UC->>SH: prepareImageForAI(originalBuffer, mimetype)
  SH-->>UC: aiBuffer (unchanged if <=12MB & <=64MP, else compressed/resized)
  UC->>SE: POST /1.0/check.json (aiBuffer, models=genai)
  SE-->>UC: { status: "success", type: { ai_generated: score } }
  UC->>UC: generateHash(originalBuffer) -> SHA-256 hex
  UC->>DB: INSERT verifications (status='pending') -> verificationId
  UC->>BC: storeMedia(hash, aiResult.result)
  alt Blockchain tx succeeds
    BC-->>UC: tx.hash -> DB status='pending' -> tx.wait() -> DB status='confirmed'
  else Blockchain tx fails
    BC--xUC: Error -> DB update status='failed' (txHash may be null)
  end
  UC-->>UI: 200 { verificationId, ai, hash, txHash, blockchainStatus }
```

### 10. Dashboard & History Retrieval
`Dashboard.jsx` and `HistoryPage.jsx` call `GET /api/history` with `Authorization: Bearer <token>` → `authMiddleware` verifies JWT → `historyService.getHistory(req.user.id)` queries `WHERE user_id = $1 ORDER BY timestamp DESC` → frontend computes KPIs or filters records client-side (`401` triggers `logout()` + redirect to `/login`).

### 11. Public Verification by Verification ID (`/verify/:verificationId`)
Unauthenticated visitor opens `/verify/<uuid>` (e.g., via QR scan) → `VerifyPage.jsx` calls `GET /api/verify/:verificationId` → `publicVerify.js` validates UUID regex (`400` if invalid), queries `verifications` (`404` if absent), and returns safe public fields `{ verificationId, hash, result, confidence, verifiedAt, txHash, blockchainStatus }` (never `user_id` or `users` data).

### 12. On-Chain Verification Using Uploaded File (`POST /api/verify`)
Visitor selects a file in `Upload.jsx` and clicks **Verify Authenticity** (no login required) → `verifyAPI(formData)` → Multer loads `file.buffer` → `verifyController` hashes original bytes directly via `generateHash(buffer)` (no Sharp compression) → `verifyFromBlockchain(hash)` calls `contract.verifyMedia(hash)` (read-only) → returns `{ verified: true, result }` or `{ verified: false, message: "No record found on blockchain" }`.

### 13. PDF Certificate & QR Generation
`App.jsx` `downloadPDF()` runs entirely in the browser: creates a `jsPDF` document with AI result, formatted confidence, blockchain status, SHA-256 hash, and generation timestamp; generates a QR data URL for `${window.location.origin}/verify/${result.verificationId}` via `qrcode`; embeds it into the PDF; and saves `verix-report.pdf`.

---

## Part 13 — Deployment and DevOps

- **Version Control:** Git repository with `main` and active feature branch `verix-v2`.
- **Frontend Deployment (Vercel):**
  - Root directory: `client/`
  - Build command: `node node_modules/vite/bin/vite.js build` (output: `client/dist/`)
  - SPA routing: `client/vercel.json` rewrites `/(.*)` → `/index.html` so deep links like `/verify/<uuid>` and `/history` work on refresh.
  - Env var: `VITE_API_URL` (falls back to `https://verix-ai-1doz.onrender.com/api` if omitted).
- **Backend Deployment (Render):**
  - Root directory: `server/`, Node `>=20.9.0`, start command: `node app.js`.
  - Required env vars (names only): `PORT`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SIGHTENGINE_USER`, `SIGHTENGINE_SECRET`, `RPC_URL`, `PRIVATE_KEY`, `CONTRACT_ADDRESS`.
  - Runs `await initDB()` on startup before `app.listen()`.
  - **Render Free-Tier Considerations:** Cold starts after inactivity add initial request latency; `sharp.concurrency(1)` and `sharp.cache(false)` keep memory within free-tier RAM limits; `multer.memoryStorage()` avoids ephemeral filesystem writes.
- **CORS Alignment:** `server/app.js` explicitly permits `http://localhost:5173`, `https://verix-ai.vercel.app`, and Vercel preview URLs matching `verix-ai-*-premthoke.vercel.app`, `verix-*-premthokes-projects.vercel.app`, and `verix-ai-git-verix-v2-premthokes-projects.vercel.app`.
- **Smart Contract Deployment (`blockchain/`):** Deployed to Sepolia using Hardhat (`npx hardhat run scripts/deploy.js --network sepolia`), requiring `SEPOLIA_RPC_URL` and `PRIVATE_KEY` funded with `SepoliaETH`.

---

## Part 14 — Testing and Debugging

### Available Test Suites & Commands (All Use Node Built-In `node:test`)
**Backend (`npm --prefix server test` — runs all 9 test files, 155 tests):**
- `server/__tests__/aiService.test.js` — MIME validation, missing credentials, threshold logic (`> 0.5`), score validation, AbortController timeouts, and error-status mapping.
- `server/__tests__/authController.test.js` — register/login validation (including malformed `req.body`, non-string types, missing `JWT_SECRET`), `authMiddleware` JWT verification & Bearer trimming, DB error catching, and body-parser `400` mapping.
- `server/__tests__/blockchainService.test.js` — static & preflight validation (`RPC_URL`, `CONTRACT_ADDRESS`, `PRIVATE_KEY`, Sepolia `11155111`, bytecode, owner match, wallet balance), read-only verification without `PRIVATE_KEY`, genuine missing vs. RPC failure distinction, submission/confirmation timeouts (`uncertain`), and recovery after failed initialization.
- `server/__tests__/cors.test.js` — `isOriginAllowed()` across all allowed/rejected origin patterns.
- `server/__tests__/imagePrepare.test.js` — `sharp` pass-through, oversized conversion (`> 12 MB` → `< 10 MB`), `> 64 MP` resizing, pixel-bomb protection, corrupt/truncated images, original-buffer SHA-256 immutability, Sightengine error mapping (`413`, `422`, `429`, `503`), and `/api/verify` original-byte hashing.
- `server/__tests__/securityMiddleware.test.js` — `rateLimit.js` route quotas, `RateLimit-*` / `Retry-After` headers, IP isolation, and `securityHeaders.js`.
- `server/__tests__/upload.test.js` — 20 MB (`20_971_520` bytes) boundary values and `LIMIT_FILE_SIZE` (`413`) handling.
- `server/__tests__/uploadLifecycle.test.js` — mocked `uploadController` end-to-end transitions (`AI failure`, `DB failure`, `broadcast pending -> confirmed`, failure before/after broadcast preserving `txHash`, and ambiguous timeout `pending` without blind resubmission).
- `server/__tests__/verifyController.test.js` — mocked/read-only `verifyController` (`400` empty, `200 verified: true/false`, `503` on RPC/config error without leaking internal details, `500` safe fallback).

**Smart Contract (`npm --prefix blockchain test` — 5 local Hardhat EDR tests):**
- `blockchain/test/MediaVerify.test.js` — Deploys `MediaVerify.sol` onto an in-memory local Hardhat EDR network, testing initial `owner()`, `storeMedia()` + `verifyMedia()`, `MediaStored` events, duplicate hash overwrite, `OwnableUnauthorizedAccount` rejection, and unknown hash lookup (`""`).

**Frontend (`client/src/` — 24 tests):**
- `node --test client/src/utils/authStorage.test.js` — positive integer & string ID acceptance, rejection of `0`, negative, float, `NaN`/`Infinity`, and malformed storage/whitespace tokens (3 tests).
- `node --test client/src/utils/theme.test.js` — theme normalization, storage fallback, persistence, and `data-theme` application (4 tests).
- `node --test client/src/utils/verifications.test.js` — metric counts, sorting, search/filters, confidence parsing, and truncation (4 tests).
- `node --test client/src/utils/workspace.test.js` — 20 MB/MIME validation, byte formatting, explorer URL validation, verify normalization, and `executeAnalyzeUpload` / `executeVerifyLookup` stale-result & failure-path clearing (10 tests).
- `node --test client/src/__tests__/runIntegration.test.js` — bundles and runs `integration.test.jsx` (mocked React SSR + Axios/URL contract suite, 3 tests).
- **Frontend Build:** `npm --prefix client run build` (`node node_modules/vite/bin/vite.js build`).

### Mocked vs. Live Testing & Current Gaps
- **Mocked vs. Live:** All automated backend, Hardhat EDR, and frontend tests run offline using mocked `fetch`, `axios`, mocked Ethers providers/contracts, or a local in-memory EVM—consuming zero Sightengine credits, zero Sepolia gas, and zero live database writes. **Local tests do not verify live Render environment variables or Sepolia RPC connectivity.**
- **Not currently automated:** Live end-to-end PostgreSQL integration against a real test database instance and browser DOM hydration tests for `useEffect` hooks.

---

## Part 15 — Complete File-by-File Documentation

*(Note: Dependency trees inside `node_modules/`, generated `dist/`/`artifacts/`/`cache/`, `.git/`, and `.env` secret files are omitted by design.)*

### Root & Auxiliary Files
| Path | Role & Status | Key Details |
|---|---|---|
| `README.md` | Project overview (V1-era text) | Documents live URLs (`verix-ai.vercel.app`, `verix-ai-1doz.onrender.com`) and local setup; still lists some V1-era notes (e.g., `history.json`, future QR/dashboard features now implemented in V2). |
| `.gitignore` | Git exclusions | Ignores `node_modules/`, `.env`, `.venv/`, `__pycache__/`, `dist/`, `build/`, and `server/data/history.json`. |
| `LICENSE` | Repository license | Standard project license file at repository root. |
| `ai-service/app.py`, `utils.py`, `requirements.txt` | Unused legacy Python Flask stub | Early prototype (`POST /predict` returning hardcoded `{"result": "Fake", "confidence": 0.78}`); `utils.py` is empty. **Not connected** to production Node.js backend. |
| `verix-ai-showcase/index.html`, `style.css`, `script.js` | Standalone static showcase site | Independent promotional static page linking to GitHub and `verix-ai.vercel.app`. |

### Frontend (`client/`)
| Path | Responsibility | Dependencies / Consumers |
|---|---|---|
| `client/package.json` | Frontend manifest & scripts (`dev`, `build`, `preview`) | React 18, Vite 5, React Router 7, Axios, `react-dropzone`, `jspdf`, `qrcode`, `framer-motion`, `recharts`, `react-qr-code`. (`package-lock.json` locks versions.) |
| `client/index.html` | HTML entry + pre-hydration theme script | Sets `document.documentElement.dataset.theme` (`"dark"` default or stored `verix_theme`) before React mounts to prevent theme flash. |
| `client/vercel.json` | Vercel SPA rewrite config | Rewrites `/(.*)` → `/index.html` so direct route refreshes work. |
| `client/src/main.jsx` | SPA entry & route table | Imports `tokens.css`, `foundation.css`, `components.css`; wraps app in `ThemeProvider`, `AuthProvider`, `BrowserRouter`; defines `RequireAuth`; routes `/`, `/verify/:verificationId`, `/history`, `/login`, `/register`. |
| `client/src/App.jsx` | Homepage / Dashboard entry + PDF export | Renders `Dashboard` (logged-in) or `HeroSection` (logged-out), `#workspace` (`Upload` + `AnalysisResults`), landing sections, `#workspace` scroll handler, and `downloadPDF()`. |
| `client/src/App.css` | App-level minimal stylesheet | Kept minimal after `Workspace.css` / `Home.css` extraction in Bricks 3 & 5. |
| `client/src/styles/tokens.css` | Design system variables | Typography, spacing, radii, motion, Dark (`#090F1C`) & Light (`#F4F7FC`) surfaces, Electric Blue (`#3B82F6`), Violet (`#8B5CF6`), semantic status tokens. |
| `client/src/styles/foundation.css` | Base reset & accessibility CSS | Body theme transition, typography hierarchy, `:focus-visible` ring, `prefers-reduced-motion`, `scroll-behavior: smooth`, `.verix-theme-toggle`. |
| `client/src/styles/components.css` | Shared layout & UI primitive CSS | `.verix-shell`, `.verix-navbar`, mobile drawer, `.verix-btn-*`, `.verix-card*`, `.verix-badge-*`, `.verix-input`, `.verix-alert-*`, `.verix-spinner`, `.verix-empty`, `.verix-divider`. |
| `client/src/styles/Home.css` | Landing page layout & visual styles | Hero grid, illustrative scan frame, 4/5/3-column responsive grids, CTA banner, footer. |
| `client/src/styles/DashboardHistory.css` | Dashboard & History styles | Welcome banner, 6-card KPI grid, segmented breakdown bars, recent activity, filter chips, desktop table (`>860px`), mobile cards (`<=860px`). |
| `client/src/styles/Workspace.css` | Upload & Results workspace styles | Two-column responsive grid, dropzone states, selected file card, confidence SVG ring/bar, monospace proof boxes. |
| `client/src/context/AuthContext.jsx` | Auth session state (`verix_token`, `verix_user`) | Provides `token`, `user`, `isLoggedIn`, `login()`, `logout()` with safe `localStorage` error handling. |
| `client/src/context/ThemeContext.jsx` | Theme state (`"dark"` / `"light"`) | Wraps app in `main.jsx`; syncs `verix_theme` and `data-theme`. |
| `client/src/components/AppShell.jsx` | Shared sticky header + main container | Used by all 5 routes (`default`, `wide`, `narrow`, `centered` layouts). |
| `client/src/components/Navbar.jsx` | Global responsive navigation bar | Brand mark (`VERIX AI V2`), active links, logged-out/logged-in controls, `<ThemeToggle />`, `System Online` pill, accessible mobile drawer. |
| `client/src/components/ThemeToggle.jsx` | Accessible Sun/Moon toggle button | Calls `useTheme().toggleTheme()` (`data-testid="theme-toggle"`). |
| `client/src/components/VerificationBadges.jsx` | Shared `AiResultBadge` & `BlockchainStatusBadge` | Used by `Dashboard`, `HistoryPage`, `AnalysisResults`, and `VerifyPage`. |
| `client/src/components/Upload.jsx` | Drag-and-drop & file verification UI | Enforces 20 MB & 7-MIME guard, manages `URL.createObjectURL` cleanup, calls `uploadAPI` & `verifyAPI`. |
| `client/src/components/AnalysisResults.jsx` | Results & provenance inspector | Renders AI score/ring, SHA-256 hash + copy, `verificationId` + `/verify/:id` link, blockchain status + guarded explorer link, `verifyResult`, PDF export button. |
| `client/src/components/ui/*.jsx` | 9 reusable primitives + `index.js` barrel | `Alert`, `Button`, `Card`, `Divider`, `EmptyState`, `Input`, `Loader`, `SectionHeader`, `StatusBadge`. |
| `client/src/components/home/*.jsx` | 6 modular homepage sections | `HeroSection`, `AnalysisVisual` (illustrative sample), `CapabilitiesSection`, `HowItWorksSection`, `TrustSection`, `LandingFooter`. |
| `client/src/pages/Dashboard.jsx` | Authenticated security overview | Exports `DashboardView` + `Dashboard` fetching `historyAPI(token)` and computing real KPIs. |
| `client/src/pages/HistoryPage.jsx` | User verification audit log | Exports `HistoryView` + `HistoryPage` with search, AI/blockchain filters, desktop table, and mobile cards. |
| `client/src/pages/VerifyPage.jsx` | Public verification lookup | Exports `VerifyResultView` + `VerifyPage` fetching `GET /api/verify/:verificationId` and separating AI verdict from blockchain status. |
| `client/src/pages/LoginPage.jsx` | User sign-in page | Validates inputs, calls `loginAPI`, updates `AuthContext`, redirects to `from`. |
| `client/src/pages/RegisterPage.jsx` | User registration page | Validates name (2–100), email, password (>=8), calls `registerAPI`, signs user in. |
| `client/src/services/api.js` | Axios HTTP client wrappers | `resolveBaseURL()`, `registerAPI`, `loginAPI`, `uploadAPI`, `historyAPI`, `verifyAPI`. |
| `client/src/utils/theme.js`, `verifications.js`, `workspace.js` | Pure frontend business logic | Theme storage, metric aggregation/filtering, confidence/status formatting, 20 MB/MIME validation, explorer URL validation. |
| `client/src/utils/*.test.js` & `client/src/__tests__/*` | Frontend unit & mocked integration tests | `theme.test.js`, `verifications.test.js`, `workspace.test.js`, `integration.test.jsx`, `runIntegration.test.js`. |
| `client/src/pages/Home.jsx`, `History.css`, `components/Result.jsx`, `Verify.jsx`, `services/blockchain.js`, `client/client/` | Legacy/unused placeholders | Leftover files from early V1 scaffolding; unused by `main.jsx`. |

### Backend (`server/`)
| Path | Responsibility | Key Details |
|---|---|---|
| `server/package.json` | Backend manifest (`"type": "module"`) | Express 5, `pg`, `bcryptjs`, `jsonwebtoken`, `multer`, `sharp`, `ethers`, `cors`, `dotenv`, `node-fetch`, `form-data` (plus unused `axios`, `crypto`, `replicate`). |
| `server/.env.example` | Backend env template | Documents `PORT`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `RPC_URL`, `PRIVATE_KEY`, `CONTRACT_ADDRESS`, `SIGHTENGINE_USER`, `SIGHTENGINE_SECRET`. |
| `server/app.js` | Express app entry point | Validates `JWT_SECRET` + runs `initDB()`, runs non-fatal `checkBlockchainHealth()`, configures proxy/security headers/CORS allowlist, sets 100 KB JSON cap, mounts 5 active routers, global error handler, `SIGTERM`/`SIGINT` pool shutdown. |
| `server/db/index.js` | PostgreSQL pool & `query()` helper | Fails fast without `DATABASE_URL`; SSL `rejectUnauthorized: false`; pool/query timeouts + `closePool()`; logs query duration. |
| `server/db/init.js` | Idempotent schema & migrations | Creates `users` and `verifications` tables, migrates `user_id`, `verification_id`, `tx_hash`, `blockchain_status` (`'legacy'` backfill), and creates `idx_verifications_user_timestamp` index. |
| `server/db/seed.js` | One-time V1 JSON → Postgres migration | Seeds `data/history.json` idempotently using `(hash, timestamp)` unique index. |
| `server/middleware/authMiddleware.js`, `multerConfig.js`, `rateLimit.js`, `securityHeaders.js` | Auth, upload, rate-limit & header guards | JWT Bearer verification + trim; `memoryStorage` (20 MB, 7 MIME types); process-local route limiters; Helmet-compatible HTTP headers. |
| `server/controllers/authController.js` | Auth handlers (`register`, `login`, `me`) | `req.body`/string type checks, `bcrypt` (12 rounds), timing-safe dummy compare, pre-insert `JWT_SECRET` guard, `signToken()`. |
| `server/controllers/uploadController.js` | Upload pipeline & error mapper | `mapUploadErrorToHttp()`, `createUploadHandler()`: Sightengine → SHA-256 → `saveHistory` → serialized `submitToBlockchain` + `waitForTransactionConfirmation` → `pending`/`confirmed`/`failed` updates. |
| `server/controllers/verifyController.js` | File hash verification handler | `createVerifyHandler()`: hashes `file.buffer` directly and runs read-only `verifyFromBlockchain(hash)` (`503` on RPC/config outage without leaking details). |
| `server/routes/auth.js`, `uploadRoutes.js`, `verifyRoutes.js`, `history.js`, `publicVerify.js` | Active Express routers | Mount `/auth/*`, `/upload`, `/verify`, `/history`, and `/verify/:verificationId` with route-specific rate limiters. |
| `server/services/aiService.js` | Sightengine client & error mapper | `detectDeepfake()`, `classifySightengineError()`, 15s timeout, `score > 0.5` classification. |
| `server/services/imagePrepareService.js` | Sharp image optimizer | `prepareImageForAI()`: keeps original immutable; compresses/resizes derived buffer `<= 12 MB / 64 MP`. |
| `server/services/hashService.js` | SHA-256 generator | `generateHash(buffer)` via Node `crypto`. |
| `server/services/historyService.js` | Verification DB persistence | `saveHistory()`, `updateBlockchainStatus()` (`COALESCE` preserves known `tx_hash`), user-scoped `getHistory(userId)`. |
| `server/services/blockchainService.js` | Ethers.js v6 contract client | Separated read (`RPC_URL` + `CONTRACT_ADDRESS`) vs. write (`+ PRIVATE_KEY`) preflight (`chainId 11155111`, bytecode, owner, balance, gas), `checkBlockchainHealth()`, process-local `enqueueWriteOperation`, timeout classification (`uncertain`), URL redaction. |
| `server/abi/MediaVerify.json` | Compiled contract ABI artifact | Loaded by `blockchainService.js` for `ethers.Contract`. |
| `server/__tests__/*.test.js` | Backend test suites (9 files, 155 tests) | `aiService`, `authController`, `blockchainService`, `cors`, `imagePrepare`, `securityMiddleware`, `upload`, `uploadLifecycle`, `verifyController`. |
| `server/routes/historyRoutes.js`, `verify.js`, `utils/fileHandler.js` | Legacy/unmounted server stubs | Not imported in `server/app.js`. |

### Blockchain (`blockchain/`)
| Path | Responsibility | Key Details |
|---|---|---|
| `blockchain/contracts/MediaVerify.sol` | Core Solidity smart contract | `Ownable` contract mapping `string hash → string result`, `storeMedia()` (`onlyOwner`), `verifyMedia()` (`view`), `MediaStored` event. |
| `blockchain/test/MediaVerify.test.js` | Hardhat EDR contract tests (5 tests) | Tests deployment, owner, `storeMedia`/`verifyMedia`, `MediaStored` events, duplicate hash behavior, `OwnableUnauthorizedAccount`, unknown hash. |
| `blockchain/scripts/deploy.js` | Sepolia deployment script | Checks deployer `SepoliaETH` balance, deploys `MediaVerify(deployer.address)`, logs contract address & tx hash. |
| `blockchain/hardhat.config.ts` | Hardhat 3 configuration | Solidity `0.8.20`, `@nomicfoundation/hardhat-ethers`, `sepolia` network config. |
| `blockchain/package.json`, `tsconfig.json`, `.env.example`, `README.md` | Hardhat tooling & docs | `npm test` runs `MediaVerify.test.js`; docs `SEPOLIA_RPC_URL` & `PRIVATE_KEY`. |
| `blockchain/test/Counter.ts`, `ignition/modules/Counter.ts`, `scripts/send-op-tx.ts`, `frontend/` | Hardhat 3 starter boilerplate | Generated template files not used by Verix AI runtime. |

---

## Part 16 — Interview Preparation

### A. 30-Second Project Explanation (HR / Quick Intro)
> "Verix AI is a full-stack web application that helps verify whether an image may be AI-generated and creates a permanent authenticity record for that file. Built with React, Node.js, PostgreSQL, Sightengine AI, and an Ethereum smart contract on Sepolia, it analyzes uploaded images, computes a SHA-256 hash of the original file, stores the record in PostgreSQL with a public verification ID, and anchors the hash on-chain so anyone can verify it later using the original file or a QR-code PDF report."

### B. 1-Minute Project Explanation
> "Verix AI solves two problems in digital media trust: detecting AI-generated imagery and proving file integrity over time. On the frontend, I built a responsive React + Vite workspace with Dark/Light themes, JWT authentication, drag-and-drop image upload up to 20 MB, a user dashboard, filterable audit history, and client-side PDF certificate generation with embedded QR codes. On the backend, an Express 5 REST API authenticates users with JWT, preprocesses oversized images with Sharp into a *separate* buffer to satisfy Sightengine's 12 MB and 64-megapixel limits, computes the SHA-256 hash from the *untouched* original bytes, saves a UUID verification record in PostgreSQL, and submits the hash-to-result mapping to a Solidity `MediaVerify` smart contract on Ethereum Sepolia via Ethers.js. Any third party can verify authenticity publicly via `/verify/:verificationId` or by re-uploading the file to check its SHA-256 hash on-chain."

### C. 3-Minute Technical Explanation
> "Let me walk you through what happens end-to-end when an authenticated user analyzes an image in Verix AI:
> 1. **Client Guard & Request:** In `Upload.jsx`, `react-dropzone` validates the file against a 20 MB cap and 7 supported image MIME types (`JPEG`, `PNG`, `WebP`, `GIF`, `AVIF`, `BMP`, `TIFF`). Axios sends it as `multipart/form-data` with a `Bearer` JWT to `POST /api/upload`.
> 2. **Auth & Upload Middleware:** `authMiddleware` verifies the JWT signature and attaches `req.user.id`. Multer loads up to 20 MB directly into memory (`req.file.buffer`) so the stateless Render server never depends on local disk storage.
> 3. **Dual-Buffer AI Preparation:** Sightengine rejects images over 12 MB or 64 megapixels. So `imagePrepareService.js` inspects the image header with Sharp, rejects corrupt files or `< 8x8` images early, and if oversized, produces a separate compressed WebP or JPEG `aiBuffer` targeting under 10 MB—while keeping `originalBuffer` 100% immutable.
> 4. **AI Detection:** `aiService.js` posts `aiBuffer` to Sightengine's `genai` model with a 15-second `AbortController` timeout, classifies structured errors (`413`, `422`, `503`), validates that `type.ai_generated` is a finite number in `[0, 1]`, and returns `Fake` if `score > 0.5` else `Real`.
> 5. **Hashing & Database Persistence:** `hashService.js` computes the 64-character SHA-256 hex digest from `originalBuffer`. `historyService.js` inserts the record into PostgreSQL with a server-generated UUID `verification_id`, `user_id`, and `blockchain_status = 'pending'`.
> 6. **Smart Contract Anchoring:** `blockchainService.js` uses Ethers.js v6 to call `storeMedia(hash, result)` on the `Ownable` `MediaVerify` contract on Sepolia, stores `txHash`, awaits `tx.wait()`, and updates PostgreSQL to `'confirmed'` or `'failed'`. Even if blockchain RPC fails, the database record and verification ID are preserved honestly.
> 7. **Public Verification & Reporting:** Users can view user-scoped metrics on the Dashboard, search/filter on `/history`, download a `jsPDF` certificate with a QR code pointing to `/verify/:verificationId`, or verify any file's SHA-256 hash directly against `verifyMedia(hash)` on-chain."

---

### D. 64 Technical Interview Questions & Answers

#### Category 1: Project Overview (1–5)
1. **What problem does Verix AI solve?** — It combines probabilistic AI deepfake detection with deterministic SHA-256 file fingerprinting and tamper-evident blockchain logging so users can inspect an image and later prove whether a specific file matches a prior verification record.
2. **Why isn't AI detection alone enough?** — AI output is ephemeral and cannot prove that an image shared later hasn't been modified or swapped, nor does it provide a persistent, publicly verifiable audit record.
3. **What are the three core verification layers in Verix AI?** — (1) Sightengine AI detection, (2) PostgreSQL verification records with UUIDs, and (3) Ethereum Sepolia `MediaVerify` smart contract hash mapping.
4. **What does the project actually support today vs. not yet?** — It supports 7 image formats up to 20 MB, JWT auth, PostgreSQL history, Sepolia contract writes/reads, public UUID lookup, and PDF+QR export. It does not support video/audio, multi-model AI voting, or user MetaMask signing.
5. **What is the difference between `POST /api/upload` and `POST /api/verify`?** — `/api/upload` requires JWT login, runs Sightengine AI detection, hashes the original file, saves to PostgreSQL, and writes to Sepolia. `/api/verify` is public, skips AI and DB, hashes the uploaded file directly, and queries `verifyMedia(hash)` on Sepolia.

#### Category 2: React & Frontend (6–12)
6. **Why did you use React Context (`AuthContext` and `ThemeContext`) instead of Redux?** — Verix AI only shares lightweight global state (JWT/user session and `"dark"`/`"light"` theme). Context + hooks avoids Redux boilerplate and keeps bundle size smaller. (Though `react-redux` appears transitively via `recharts`, application state uses Context.)
7. **How does `RequireAuth` protect `/history`?** — In `client/src/main.jsx`, `RequireAuth` checks `useAuth().token`; if falsy, it returns `<Navigate to="/login" state={{ from: location.pathname }} replace />` so after logging in, `LoginPage` returns the user to `/history`.
8. **How do you prevent theme flicker on page reload?** — A synchronous inline `<script>` inside `client/index.html` `<head>` reads `localStorage.getItem("verix_theme")` and sets `document.documentElement.dataset.theme` and `colorScheme` before React mounts.
9. **Why does `AuthContext` wrap `login` and `logout` in `useCallback` with `[]`?** — `HistoryPage`, `Dashboard`, and `Upload` list `logout` in `useEffect` / `useCallback` dependency arrays; memoizing prevents new function references on every render from re-triggering API fetches.
10. **How does `Upload.jsx` prevent memory leaks from image previews?** — It stores the `URL.createObjectURL(selected)` string in a `useRef` (`objectUrlRef`) and calls `URL.revokeObjectURL()` whenever the file changes, is removed, or the component unmounts.
11. **How did you make the History page responsive without horizontal overflow?** — Above `860px`, CSS displays `.verix-table-wrap` (full audit table); at `<= 860px`, CSS hides the table and renders `.verix-history-cards` stacked key-value cards.
12. **Why is `AnalysisVisual.jsx` explicitly labeled "Illustrative Sample"?** — To guarantee we never mislead users or interviewers with fabricated AI confidence numbers or fake blockchain confirmations.

#### Category 3: JavaScript (13–17)
13. **What is `"type": "module"` and why does it matter in `server/app.js`?** — It enables native ES Modules (`import`/`export`). Because ESM `import` statements are hoisted before module code runs, `import "dotenv/config"` must be the very first import in `app.js` so `process.env` is populated before `db/index.js` reads `DATABASE_URL`.
14. **Why does `computeVerificationMetrics` use `Number(confidence)` instead of trusting `typeof confidence === "number"`?** — PostgreSQL `NUMERIC(5,4)` columns are often serialized by `node-postgres` (`pg`) as strings like `"0.9400"`. `Number()` + `Number.isFinite()` handles both numbers and numeric strings safely without showing `0%` on `null`.
15. **How does `AbortController` implement the 15-second Sightengine timeout?** — `setTimeout(() => controller.abort(), 15_000)` passes `controller.signal` to `node-fetch`. If Sightengine hangs, `fetch` rejects with `err.name === "AbortError"`, mapped to `TIMEOUT` (`503`), and `finally { clearTimeout(timeoutId) }` cleans up the timer.
16. **Explain `Array.prototype.filter` and `useMemo` in `HistoryView`.** — `filterVerifications()` iterates loaded records checking result filter, blockchain filter, and case-insensitive substring matches; `useMemo` avoids recomputing the filtered array when unrelated state updates.
17. **What happens if `localStorage` throws in restricted browser modes?** — Both `AuthContext.jsx` and `utils/theme.js` wrap `localStorage.getItem`/`setItem`/`removeItem` in `try/catch`, falling back gracefully to in-memory React state and `"dark"` default theme.

#### Category 4: Node.js & Express (18–23)
18. **Why does `uploadRoutes.js` run `authMiddleware` *before* `upload.single("file")`?** — So unauthenticated requests are rejected immediately with `401` before Multer wastes server RAM buffering up to 20 MB of multipart bytes.
19. **Why does `multerConfig.js` use `multer.memoryStorage()` instead of `diskStorage()`?** — Render containers have ephemeral filesystems and limited disk I/O; keeping uploads in a RAM `Buffer` works cleanly across stateless deployments and feeds Sharp, `crypto`, and Sightengine directly without temp-file cleanup bugs.
20. **How does Express 5's global error handler work in `server/app.js`?** — A 4-parameter middleware `(err, req, res, _next)` registered after all routes catches errors forwarded via `next(err)` (such as Multer `LIMIT_FILE_SIZE` → `413`, `UNSUPPORTED_MIME_TYPE` → `400`, and `body-parser` `entity.parse.failed` → `400`).
21. **Why did `server/app.js` remove `app.options("*", ...)`?** — Express 5 uses `path-to-regexp` v8 where bare `"*"` throws a `PathError`, and `cors()` with default `preflightContinue: false` already answers `OPTIONS` preflights with `204`.
22. **Why does `db/index.js` call `process.exit(1)` if `DATABASE_URL` is missing?** — Failing fast ensures misconfigured deployments surface immediately in Render logs instead of booting into a broken half-alive API.
23. **How are `uploadController` errors mapped safely to HTTP codes?** — `mapUploadErrorToHttp(error)` maps internal typed codes (`UNSUPPORTED_MIME_TYPE → 400`, `INVALID_MEDIA → 422`, `PROVIDER_FILE_TOO_LARGE → 413`, `MISSING_CREDENTIALS`/`TIMEOUT`/`PROVIDER_RATE_LIMIT → 503`) to safe user messages without leaking upstream keys or stack traces.

#### Category 5: REST APIs (24–28)
24. **Why shouldn't the frontend manually set `Content-Type: multipart/form-data` on Axios `FormData` uploads?** — A multipart header requires the exact `boundary=...` string matching the payload; Axios + browser automatically generate both header and boundary when passed a `FormData` instance.
25. **Why does `POST /api/auth/register` return `201` while `POST /api/auth/login` returns `200`?** — `201 Created` reflects creation of a new user resource; `200 OK` reflects successful authentication against an existing resource.
26. **What does `GET /api/verify/:verificationId` return for an invalid UUID vs. missing record?** — Regex validation rejects malformed IDs with `400 Invalid verification ID format` before querying PostgreSQL; valid UUIDs with zero matching rows return `404 Verification record not found`.
27. **Why does `POST /api/upload` return `200` even when `blockchainStatus` is `"failed"`?** — AI analysis, SHA-256 hashing, and PostgreSQL persistence already succeeded; returning the `verificationId` with `blockchainStatus: "failed"` preserves the user's record and reports the chain failure honestly.
28. **How does `client/src/services/api.js` normalize `VITE_API_URL`?** — `resolveBaseURL()` strips trailing slashes and appends `/api` only if it does not already end with `/api`, preventing double `/api/api` URLs across dev/prod setups.

#### Category 6: Authentication & JWT (29–34)
29. **Why use `bcryptjs` with 12 salt rounds?** — `bcrypt` is intentionally slow and salted per user, making rainbow-table and brute-force cracking of leaked `password_hash` values computationally expensive.
30. **Why does `login()` run `bcrypt.compare` against a dummy hash when the email isn't found?** — Timing-attack mitigation: comparing against a dummy hash ensures invalid-email and wrong-password requests take similar time, preventing user enumeration.
31. **What is stored inside the JWT payload in Verix AI, and why so little?** — Only `{ userId }`. Keeping payloads minimal reduces header size, avoids exposing PII like emails in base64-encoded (not encrypted) JWT payloads, and lets `authMiddleware` populate `req.user = { id }`.
32. **How does `authMiddleware` distinguish missing header vs. expired token?** — Missing/non-`Bearer ` headers return `401 "Authentication required"`; failed `jwt.verify()` throws `JsonWebTokenError`/`TokenExpiredError`, caught and returned as `401 "Invalid or expired token"`.
33. **Is JWT stateless revocation supported here?** — No; tokens remain valid until `JWT_EXPIRES_IN` (default `"7d"`). `logout()` clears `localStorage` on the client; server-side token blacklisting is not implemented.
34. **How is `/api/auth/me` secured?** — `router.get("/auth/me", authMiddleware, me)` verifies the JWT first and queries `SELECT id, name, email, created_at FROM users WHERE id = $1` excluding `password_hash`.

#### Category 7: PostgreSQL & SQL (35–40)
35. **Why use parameterized queries (`$1`, `$2`) in `db/index.js`?** — The PostgreSQL driver sends SQL structure and parameter values separately, completely preventing SQL injection even if inputs contain quotes or SQL keywords.
36. **Why is `verifications.user_id` nullable with `ON DELETE CASCADE`?** — `ON DELETE CASCADE` cleans up a user's records if a user row is deleted, while nullability allows legacy pre-Brick-3 seeded rows (migrated via `seed.js`) to exist without an owner.
37. **Why does `verifications` have both `id` (`SERIAL`) and `verification_id` (`UUID`)?** — Sequential `id` is efficient for internal B-tree PK indexing, while unguessable UUID `verification_id` prevents enumeration attacks on public `/verify/:verificationId` URLs.
38. **How does `seed.js` avoid duplicating records if re-run?** — It creates a unique index `idx_seed_unique ON verifications (hash, timestamp)` and uses `INSERT ... ON CONFLICT DO NOTHING`.
39. **Why does `init.js` backfill `blockchain_status = 'legacy'` where `NULL`?** — To distinguish old pre-Brick-7 rows (which never attempted blockchain tracking) from new rows where a blockchain write actually failed (`'failed'`).
40. **Why is `tx_hash` `VARCHAR(66)`?** — Ethereum transaction hashes are `"0x"` (2 chars) + 32 bytes in hex (64 chars) = **66 characters**.

#### Category 8: AI Integration (41–45)
41. **Which Sightengine model and endpoint does Verix AI call?** — `POST https://api.sightengine.com/1.0/check.json` with `models=genai`.
42. **How does `aiService.js` interpret Sightengine's `type.ai_generated` score?** — `score > 0.5 ? "Fake" : "Real"`, storing the raw `[0, 1]` score as `confidence`.
43. **Why does `aiService.js` validate `typeof score === "number" && Number.isFinite(score)` instead of doing `score || 0`?** — A legitimate real photo can score `0.0`; using `||` or missing-checks would conflate `"missing score"` with `0.0` (a real-looking score).
44. **What happens if Sightengine returns HTTP 429 or `usage_limit`?** — `classifySightengineError()` throws `PROVIDER_RATE_LIMIT` mapped to HTTP `503` without exposing credentials.
45. **Can Sightengine ever be wrong?** — Yes. AI detection is probabilistic; compressed/cropped real photos or unseen generative models can produce false positives or false negatives.

#### Category 9: Image Processing with Sharp (46–50)
46. **Why does `imagePrepareService.js` configure `sharp.concurrency(1)` and `sharp.cache(false)`?** — To prevent libvips thread pools and pixel caches from triggering out-of-memory crashes on Render's free-tier containers.
47. **What are the two thresholds that trigger Sharp conversion?** — File size `> 12 MB` (`12 * 1024 * 1024`) OR pixel count `> 64 MP` (`64_000_000`), and minimum dimension `< 8x8 px` is rejected.
48. **Why does `imagePrepareService.js` target `10 MB` (`DERIVED_TARGET_BYTES`) instead of `12 MB`?** — To leave a 2 MB safety margin against decimal-MB vs. binary-MiB and multipart-framing overhead so Sightengine never returns `413`.
49. **Why does `pickOutputMimeType` choose `image/webp` for PNG/GIF/AVIF and `image/jpeg` for BMP/TIFF?** — WebP preserves alpha transparency efficiently for PNG/WebP/GIF/AVIF, while `mozjpeg` compresses opaque photos/TIFF/BMP tightly.
50. **How does `imagePrepareService.js` protect against pixel-bomb / decompression-bomb attacks?** — It relies on Sharp's built-in input pixel limit (~268 MP) during `metadata()`/`toBuffer()` and maps pixel-limit errors to `PROVIDER_FILE_TOO_LARGE` (`413`) before calling Sightengine.

#### Category 10: SHA-256 Cryptography (51–54)
51. **Why must SHA-256 run on `originalBuffer` instead of `aiBuffer`?** — Re-encoding to WebP/JPEG alters pixel bytes; hashing `aiBuffer` would prevent the user's original file from ever matching during `POST /api/verify`.
52. **What is the avalanche effect and why does it help media integrity?** — Changing even 1 bit in an image produces a drastically different 64-char SHA-256 digest, immediately revealing any tampering.
53. **Can someone reconstruct the original image from its SHA-256 hash?** — No; cryptographic hashing is one-way, not encryption.
54. **What is the hash length and why?** — 256 bits = 32 bytes = 64 hexadecimal characters.

#### Category 11: Blockchain & Solidity (55–60)
55. **Why does `MediaVerify.sol` inherit OpenZeppelin `Ownable` with `onlyOwner` on `storeMedia`?** — So only the Verix AI backend wallet can record verification results, preventing arbitrary users from writing fake `"Real"` verdicts for deepfakes.
56. **Can anyone verify an image on-chain without being the contract owner?** — Yes; `verifyMedia(string hash)` is `public view` and requires no authentication or gas when called via RPC.
57. **Why does `blockchainService.js` create the `Contract` lazily instead of at module import?** — So the Express server can boot and serve auth/history/public-verify endpoints even if blockchain env vars are misconfigured or absent.
58. **Why does `uploadController.js` save `txHash` with status `'pending'` *before* calling `await tx.wait()`?** — If confirmation times out or fails mid-flight, the database still preserves the broadcast `txHash` for auditing.
59. **What happens if `MediaVerify.storeMedia()` is called twice with the same SHA-256 hash?** — `mapping(string => string) private media` overwrites the stored result string with the newer call, while historical `MediaStored` events remain in chain logs.
60. **What caused the unresolved production `blockchainStatus: "failed"`, `txHash: null` records?** — `submitToBlockchain()` failed before returning a `tx` hash (likely `RPC_URL`, `PRIVATE_KEY`, `CONTRACT_ADDRESS`, or `SepoliaETH` balance configuration on Render), though the exact Render error log has not yet been confirmed.

#### Category 12–14: Deployment, Testing & Scalability (61–64)
61. **Why is `client/vercel.json` necessary?** — Without `/(.*) → /index.html`, refreshing `/verify/<uuid>` or `/history` on Vercel returns a static `404` because those paths don't exist as files in `dist/`.
62. **How do backend tests verify Sightengine & Sharp without spending API credits?** — `aiService.js` and `imagePrepareService.js` accept dependency injection (`deps.fetchImpl`, `deps.prepareImageFn`, `deps.encodeCandidateFn`), allowing `node --test` to inject deterministic mocks.
63. **How does the frontend test suite test JSX views with zero extra test libraries?** — `runIntegration.test.js` bundles `integration.test.jsx` using Vite's existing `esbuild` dependency and renders React components with `StaticRouter` + `renderToStaticMarkup` and a mocked `axios` adapter.
64. **How would you scale Verix AI for high upload traffic?** — Move AI inference and blockchain submission onto an async job queue (e.g., BullMQ/Redis) returning `202 Accepted` immediately, upgrade process-local `rateLimit.js` limiters to Redis-backed distributed rate limiting, stream uploads to object storage instead of 20 MB RAM buffers, and manage nonces across workers.

---

### E. Difficult Interviewer Questions (Honest Answers)

- **Why did you choose a React + Node + PostgreSQL stack instead of MERN (MongoDB)?**
  > "Our core entities (`users` and `verifications`) have a strict 1-to-many ownership relationship (`user_id REFERENCES users(id) ON DELETE CASCADE`), unique constraints on `email` and `verification_id` UUIDs, and fixed schema migrations. PostgreSQL enforces relational integrity natively and makes user-scoped queries clean and safe."
- **Why use blockchain if PostgreSQL already stores the hash?**
  > "PostgreSQL is fast, private, and queryable for user history, but a database admin could theoretically alter a DB row. Anchoring `hash → result` in an append-logged public smart contract gives external parties an independent, tamper-evident proof point (`POST /api/verify`) that doesn't rely solely on trusting our database."
- **Can SHA-256 prove an image is "real" (not AI-generated)?**
  > "No! SHA-256 only proves *byte-for-byte identity*—that this exact file matches the file hashed at time $T$. Even a fake image has a valid SHA-256 hash. AI detection evaluates whether it looks synthetic; SHA-256 locks which exact file was evaluated."
- **Can AI detection be wrong, and what if Sightengine is down?**
  > "Yes, Sightengine's `genai` score is probabilistic. If Sightengine times out (15s), hits rate limits (`429`), or lacks credentials, `aiService.js` throws typed errors returning HTTP `503` without creating misleading database records."
- **What happens if blockchain submission fails?**
  > "`uploadController` inserts the PostgreSQL record with `'pending'` *before* calling `submitToBlockchain()`, then updates `blockchain_status` to `'failed'` on error. The user still receives their AI verdict, SHA-256 hash, and `verificationId`, and the UI explicitly labels blockchain status as `Failed`—never pretending it confirmed."
- **What are the honest limitations & what would you improve next?**
  > "Limitations: (1) Only images are supported; (2) Process-local rate limiting and write serialization (`rateLimit.js` / `enqueueWriteOperation`) protect single-instance deployments only; (3) `storeMedia()` overwrites duplicate hash mapping keys; (4) Production Sepolia config on Render still needs live log inspection to confirm `txHash: null` root causes. Next steps: verify Render's RPC/wallet environment, move to Redis-backed distributed rate limiting/queues, add background reconciliation for stuck `'pending'` rows, and decouple slow AI/chain steps into async workers."

---

### F. 18 Important Functions to Explain in Interviews

| # | File | Function / Component | What to Explain to Interviewers |
|---|---|---|---|
| 1 | `server/app.js` | `isOriginAllowed(origin)` | Enforces strict CORS allowlist for localhost, production Vercel URL, and anchored regexes for preview branches. |
| 2 | `server/middleware/authMiddleware.js` | `authMiddleware(req, res, next)` | Extracts `Bearer` JWT, verifies signature against `JWT_SECRET`, sets `req.user = { id }`, or returns safe `401`. |
| 3 | `server/controllers/authController.js` | `login(req, res)` | Normalizes email, runs `bcrypt.compare` even on missing users via `dummyHash` to prevent timing attacks, signs `{ userId }` JWT. |
| 4 | `server/controllers/uploadController.js` | `uploadFile(req, res)` | Orchestrates AI detection → original-buffer SHA-256 → PostgreSQL `pending` insert → Sepolia `storeMedia` → `confirmed`/`failed` status update. |
| 5 | `server/controllers/uploadController.js` | `mapUploadErrorToHttp(error)` | Maps internal typed error codes (`UNSUPPORTED_MIME_TYPE`, `INVALID_MEDIA`, `PROVIDER_FILE_TOO_LARGE`, `TIMEOUT`, `PROVIDER_RATE_LIMIT`) to clean HTTP `4xx`/`5xx`. |
| 6 | `server/services/imagePrepareService.js` | `prepareImageForAI(buf, mime)` | Keeps `originalBuffer` untouched if `<= 12 MB & <= 64 MP`, else encodes a separate compressed/resized `aiBuffer` targeting `<= 10 MB`. |
| 7 | `server/services/aiService.js` | `detectDeepfake(buf, mime, deps)` | Validates MIME/creds, prepares AI buffer, posts to Sightengine with 15s `AbortController`, validates finite `[0,1]` score, classifies `score > 0.5`. |
| 8 | `server/services/aiService.js` | `classifySightengineError(status, body)` | Translates Sightengine error JSON/HTTP statuses into safe typed errors without exposing upstream credentials. |
| 9 | `server/services/hashService.js` | `generateHash(buffer)` | Computes deterministic 64-char hex SHA-256 digest from raw `Buffer` bytes via Node `crypto`. |
| 10 | `server/services/historyService.js` | `saveHistory` / `getHistory` | Creates UUID `verification_id` with `pending` blockchain status; queries user-scoped records `WHERE user_id = $1 ORDER BY timestamp DESC`. |
| 11 | `server/services/blockchainService.js` | `verifyFromBlockchain` / `submitToBlockchain` | Separates read-only vs. write preflight (Sepolia chain ID, bytecode, owner, balance, gas), serializes broadcasts per process, and preserves uncertain timeout states. |
| 12 | `server/routes/publicVerify.js` | `GET /verify/:verificationId` | Validates UUID regex (`400`), looks up public verification columns (`404` if missing), excludes user PII. |
| 13 | `blockchain/contracts/MediaVerify.sol` | `storeMedia` / `verifyMedia` | `onlyOwner` state write (`media[hash] = result` + `MediaStored` event) paired with public gas-free `view` lookup. |
| 14 | `client/src/context/AuthContext.jsx` | `AuthProvider` (`login`, `logout`) | Persists `verix_token`/`verix_user` safely in `localStorage` with defensive parsing and stable `useCallback` refs. |
| 15 | `client/src/context/ThemeContext.jsx` | `ThemeProvider` + `index.html` script | Pre-hydration inline script + React effect prevent theme flicker and persist `"dark"`/`"light"` in `localStorage`. |
| 16 | `client/src/components/Upload.jsx` | `onDrop` / `handleUpload` | Enforces 20 MB & 7-MIME client guard, manages `URL.createObjectURL` cleanup, handles `401` logout redirects. |
| 17 | `client/src/utils/verifications.js` | `computeVerificationMetrics` / `filterVerifications` | Computes exact dashboard KPIs from real API rows (handling numeric strings) and filters client-side across search/result/chain status. |
| 18 | `client/src/App.jsx` | `downloadPDF()` | Generates local `jsPDF` report embedding a `QRCode` pointing to `${window.location.origin}/verify/${result.verificationId}`. |

---

### G. Step-by-Step Interview Demonstration Script
1. **Open `/` (Logged-out):** Show the Cyber Intelligence Hero, Dark/Light theme toggle (plus persistence on refresh), and mobile drawer responsiveness (`390px`), pointing out that the sample preview card is explicitly marked illustrative.
2. **Walk Through Registration / Login (`/register` → `/login`):** Explain client validation, `bcryptjs` 12-round hashing, `AuthContext` JWT storage, and protected route redirect if visiting `/history` logged out.
3. **Inspect Authenticated Dashboard (`/`):** Point out personalized welcome banner, real API KPI cards, proportional breakdown bars, and recent verification links.
4. **Demonstrate `#workspace` Upload Guard (Without Triggering Unnecessary Costs):** Drop an invalid `.txt` or `> 20 MB` file to show immediate client-side validation (`0` network requests). Explain how `imagePrepareService.js` handles `12–20 MB` images separately from SHA-256 hashing.
5. **Show Live/Sample Result Flow & Public Verification (`/verify/:verificationId` & `/history`):** Walk through separated **AI Forensics**, **SHA-256 Fingerprint**, **Blockchain Provenance** (highlighting honest `Confirmed` / `Pending` / `Failed` / `Legacy` tracking), `HistoryPage` search/filters, and **Download PDF Certificate** with QR code.
6. **Show Backend & Smart Contract Code:** Briefly open `uploadController.js`, `imagePrepareService.js`, `aiService.js`, and `MediaVerify.sol` to reinforce architectural clarity.

---

## Part 17 — Beginner-to-Advanced Learning Roadmap

| Stage | Topic | Why It Matters in Verix AI | Study These Repo Files | Practical Exercise & Checkpoint Question |
|---|---|---|---|---|
| **1** | HTML, CSS & Modern JS | Powers layout, tokens, Dark/Light themes, `async/await` | `client/index.html`, `styles/tokens.css`, `foundation.css` | Toggle `data-theme` in DevTools; explain why CSS variables beat hardcoded colors. |
| **2** | React, Hooks & Routing | Manages UI state, context, SPA navigation, route guards | `main.jsx`, `App.jsx`, `AuthContext.jsx`, `Navbar.jsx` | Trace how `RequireAuth` redirects `/history` → `/login` → `/history`. |
| **3** | Node.js & Express | Serves REST endpoints, middleware chains, global errors | `server/app.js`, `uploadRoutes.js`, `multerConfig.js` | Trace the middleware order in `uploadRoutes.js`; why does auth run before Multer? |
| **4** | REST APIs & Axios | Connects SPA to backend JSON & multipart endpoints | `client/src/services/api.js`, `server/routes/*` | Inspect `resolveBaseURL()`; explain `400` vs `401` vs `413` vs `422` vs `503`. |
| **5** | PostgreSQL & SQL | Persists users, UUIDs, hashes, and chain lifecycle | `server/db/index.js`, `init.js`, `historyService.js` | Draw `users` ↔ `verifications` ER diagram; explain `$1` parameterized queries. |
| **6** | Auth & Security | Secures accounts, passwords, JWTs, CORS, uploads | `authController.js`, `authMiddleware.js`, `app.js` | Explain why `login()` hashes against `dummyHash` when user is missing. |
| **7** | AI API Integration | Calls Sightengine `genai` and classifies scores safely | `server/services/aiService.js` | Trace how `score = 0.0` vs `score = undefined` are handled differently. |
| **8** | Sharp Image Prep | Fits oversized uploads inside Sightengine limits safely | `server/services/imagePrepareService.js` | Explain why `originalBuffer` is never overwritten during compression. |
| **9** | SHA-256 Cryptography | Locks file integrity to exact original bytes | `server/services/hashService.js` | Hash two copies of a photo before/after resizing and compare hex strings. |
| **10** | Blockchain & Solidity | Anchors hashes on Sepolia via `MediaVerify.sol` | `MediaVerify.sol`, `blockchainService.js`, `deploy.js` | Explain `onlyOwner`, `MediaStored`, and why DB records survive chain failures. |
| **11** | Deployment & DevOps | Hosts SPA on Vercel, API on Render, DB managed | `client/vercel.json`, `.env.example` files | List all 9 backend env var names and what fails if each is missing. |
| **12** | Testing & Debugging | Runs offline unit & integration tests via `node:test` | `server/__tests__/*`, `client/src/__tests__/*` | Run all `node --test` suites locally and explain how `deps` mocks `fetch`. |
| **13** | Interview Readiness | Communicates design decisions & honest trade-offs | Parts 15–16 of this guide | Deliver the 1-minute pitch and answer the 13 tough questions aloud. |

---

## Part 18 — Glossary (85 Technical Terms)

1. **AbortController:** Browser/Node API used in `aiService.js` to cancel a `fetch` request after 15 seconds.
2. **ABI (Application Binary Interface):** JSON specification (`server/abi/MediaVerify.json`) telling Ethers.js how to encode/decode calls to `MediaVerify.sol`.
3. **API (Application Programming Interface):** Contract enabling software components to communicate; here, Express REST endpoints under `/api`.
4. **API Endpoint:** Specific URL + HTTP method (e.g., `POST /api/upload`).
5. **Async/Await:** JavaScript syntax for writing non-blocking Promise code sequentially.
6. **Authentication:** Proving who a user is (`login` / JWT verification).
7. **Authorization:** Checking what an authenticated user is allowed to access (e.g., `WHERE user_id = $1`).
8. **Authorization Header:** HTTP header carrying `Bearer <token>` on protected requests.
9. **Avalanche Effect:** Property where changing 1 bit of input completely scrambles the SHA-256 output.
10. **Axios:** Promise-based HTTP client used in `client/src/services/api.js`.
11. **bcrypt (`bcryptjs`):** Adaptive password hashing algorithm using 12 salt rounds in `authController.js`.
12. **Bearer Token:** Token type passed in `Authorization: Bearer <jwt>`.
13. **Block:** Batch of confirmed transactions added to Ethereum's chain.
14. **Blockchain:** Distributed append-only ledger; Verix AI uses Sepolia for tamper-evident hash records.
15. **Body Parser (`express.json()`):** Express middleware parsing incoming JSON payloads into `req.body`.
16. **BrowserRouter:** React Router component syncing UI views with the browser URL.
17. **Buffer:** Node.js binary byte array holding uploaded file bytes in RAM (`req.file.buffer`).
18. **Cascade Delete (`ON DELETE CASCADE`):** PostgreSQL constraint deleting a user's `verifications` if their `users` row is deleted.
19. **Client-Side Guard:** Immediate UI check (`validateSelectedFile`) rejecting `> 20 MB` or non-image files before uploading.
20. **Cold Start:** Startup delay when a free-tier Render server wakes up from idle sleep.
21. **Collision Resistance:** Cryptographic property making it infeasible for two different files to share a SHA-256 hash.
22. **Connection Pool (`pg.Pool`):** Reusable pool of open PostgreSQL connections in `server/db/index.js`.
23. **Controller:** Express handler coordinating validation, services, and HTTP responses (`uploadController.js`).
24. **CORS (Cross-Origin Resource Sharing):** Browser security check configured in `server/app.js` allowing Vercel origins to call Render.
25. **CSS Custom Properties (Variables):** Tokens like `--bg-canvas` and `--accent-primary` enabling instant Dark/Light theme switching.
26. **Deepfake / Synthetic Media:** AI-generated or manipulated imagery evaluated by Sightengine.
27. **Dependency Injection (`deps`):** Passing mock `fetchImpl` or `encodeCandidateFn` in tests so no real APIs are called.
28. **Derived Buffer (`aiBuffer`):** Compressed/resized image copy sent to Sightengine without altering `originalBuffer`.
29. **Deterministic:** Producing the exact same output every time for identical input (e.g., SHA-256).
30. **dotenv:** Library loading `.env` variables into `process.env` at startup.
31. **Dropzone (`react-dropzone`):** React drag-and-drop and keyboard-accessible file picker in `Upload.jsx`.
32. **Dummy Hash:** Fake bcrypt hash compared when a login email isn't found to prevent timing attacks.
33. **Encryption:** Reversible data scrambling using a key (unlike one-way SHA-256 hashing).
34. **Environment Variable:** Runtime configuration (`DATABASE_URL`, `JWT_SECRET`, etc.) kept outside source code.
35. **ES Modules (ESM):** Standard `import`/`export` JavaScript module system (`"type": "module"`).
36. **Ethers.js (`ethers`):** Library used in `blockchainService.js` to sign transactions and call `MediaVerify`.
37. **Ethereum:** Programmable smart-contract blockchain platform.
38. **Event (`MediaStored`):** On-chain log emitted by `MediaVerify.sol` when storing a hash and result.
39. **Express.js:** Minimal Node.js web framework powering the Verix AI REST API.
40. **Fetch API (`node-fetch` / browser `fetch`):** HTTP client used by `aiService.js` and `VerifyPage.jsx`.
41. **Foreign Key (FK):** Column (`verifications.user_id`) referencing `users.id`.
42. **FormData:** Multipart container carrying binary files + text fields to `/api/upload` and Sightengine.
43. **FOUC / Theme Flash:** Brief flash of wrong colors on load, prevented by the inline `<head>` script in `index.html`.
44. **Gas Fee:** Fee (`SepoliaETH`) paid to validators for executing state-changing smart contract writes (`storeMedia`).
45. **Hardhat:** Ethereum development framework (`blockchain/`) used to compile and deploy `MediaVerify.sol`.
46. **Hash Function:** One-way mathematical function turning arbitrary bytes into fixed-size digests.
47. **Hexadecimal:** Base-16 encoding (`0-9`, `a-f`); 64 hex chars represent 256 bits.
48. **HTTP Status Code:** Numeric outcome (`200`, `201`, `400`, `401`, `404`, `409`, `413`, `422`, `500`, `503`).
49. **Idempotent:** Safe to run repeatedly without breaking state (e.g., `initDB()` and `seed.js`).
50. **Immutable:** Unchanged after creation (`originalBuffer` is never mutated before hashing).
51. **JSX:** Syntax extension letting React components describe UI declaratively in JavaScript.
52. **JWT (JSON Web Token):** Signed compact token storing `{ userId }` for stateless API auth.
53. **Preflight Validation:** Checking Sepolia chain ID (`11155111`), contract bytecode, wallet `owner()`, and gas affordability in `blockchainService.js` before broadcasting.
54. **Legacy Status (`'legacy'`):** `blockchain_status` value backfilled for pre-Brick-7 database rows.
55. **localStorage:** Browser key-value storage holding `verix_token`, `verix_user`, and `verix_theme`.
56. **Mapping (`mapping(string => string)`):** Solidity hash-table storing `hash → result` on-chain.
57. **Megapixel (MP):** One million pixels (`width * height`); Sightengine caps images at 64 MP.
58. **Memory Storage (`multer.memoryStorage()`):** Buffering uploaded files in RAM rather than server disk.
59. **Middleware:** Function running between request arrival and route handler (`authMiddleware`, `multer`).
60. **MIME Type:** File media identifier (e.g., `image/png`, `image/webp`) checked by Multer and `aiService.js`.
61. **Mocking:** Replacing external APIs (`fetch`, `axios`) with controlled test stubs during automated QA.
62. **Multipart Form Data:** HTTP encoding used to upload binary files (`file` field).
63. **Node.js:** Server-side JavaScript runtime executing `server/app.js`.
64. **Normalized Email:** Trimmed, lowercase email preventing duplicate-case accounts.
65. **Null / Nullable:** Database or JSON absence (`txHash: null` when blockchain tx failed before broadcast).
66. **Object URL (`URL.createObjectURL`):** Temporary browser `blob:` URL used to preview a selected local image.
67. **OpenZeppelin `Ownable`:** Audited Solidity contract restricting `storeMedia()` to the owner address via `onlyOwner`.
68. **Parameterized Query:** SQL query binding values via `$1, $2` to block SQL injection.
69. **PostgreSQL:** Relational SQL database storing `users` and `verifications`.
70. **Primary Key (PK):** Unique row identifier (`id` column in `users` and `verifications`).
71. **Private Key:** Secret cryptographic key (`PRIVATE_KEY`) signing Sepolia transactions; never committed or exposed.
72. **Probabilistic:** Giving likelihood estimates (`0.0`–`1.0`) rather than deterministic proof (Sightengine AI).
73. **QR Code (`qrcode`):** 2D matrix barcode embedded in `verix-report.pdf` encoding `/verify/:verificationId`.
74. **React Hook (`useState`, `useEffect`, `useMemo`, `useCallback`):** Built-in React functions managing component state, side effects, and memoization.
75. **Reduced Motion (`prefers-reduced-motion`):** OS accessibility setting respected by `foundation.css` and `Home.css`.
76. **Render:** Cloud platform hosting the Node.js/Express backend API.
77. **REST API:** HTTP architectural style mapping endpoints and verbs to resources.
78. **RPC Provider (`RPC_URL`):** Node endpoint bridging Ethers.js to the Ethereum Sepolia network.
79. **Salt Rounds (`BCRYPT_ROUNDS = 12`):** Work factor increasing bcrypt resistance to brute-force cracking.
80. **Sepolia Testnet:** Public Ethereum test network used by `MediaVerify.sol`.
81. **SHA-256:** 256-bit cryptographic hash algorithm generating Verix AI's file fingerprints.
82. **Sharp:** High-speed Node.js image library (`libvips`) compressing/resizing oversized images for AI analysis.
83. **Smart Contract:** Immutable on-chain program (`MediaVerify.sol`) executing deterministic logic.
84. **SPA (Single-Page Application):** Client-rendered React app routed via `BrowserRouter` + `vercel.json` rewrites.
85. **UUID (`verification_id`):** 128-bit universally unique identifier (`gen_random_uuid()` / `randomUUID()`) for public verification URLs.
86. **Vercel:** Cloud platform hosting the compiled React/Vite frontend (`client/dist`).
87. **Vite:** Modern frontend dev server and Rollup production bundler used in `client/`.
