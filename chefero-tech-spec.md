# Chefero — Technical Specification

**Product Name:** Chefero
**Version:** 1.1
**Date:** June 21, 2026
**Platform:** Responsive web app (mobile-browser-first)

---

## 1. Overview

**Chefero** is a web application for tracking kitchen inventory, managing recipes, logging cooking history, and generating meal/grocery suggestions based on what's currently on hand. The app is mobile-browser-first (designed to be used comfortably on a phone) but works on desktop too.

### 1.1 Core Features

| # | Feature | Summary |
|---|---------|---------|
| 1 | Inventory management | Add/edit items manually or via voice (audio → transcription → structured update) |
| 2 | Recipe management | Add/edit recipes manually; attach a source link (website or social post) with manual entry of details |
| 3 | Dish history | Log and browse what was cooked and when |
| 4 | "What should I eat today?" | Suggests recipes (breakfast/lunch/dinner) achievable with current inventory |
| 5 | "Help me with grocery list" | Generates a 1–7 day grocery list from planned/likely recipes vs. current inventory |

### 1.2 Non-Goals (v1)

- No automatic recipe scraping/parsing from links (user pastes link + fills details manually, per scope decision)
- No barcode scanning
- No multi-user household sharing/permissions (single-user account model; can be a v2 feature)
- No native mobile app (web only, but installable as a PWA — see §9)
- No nutrition/calorie tracking

---

## 2. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + TypeScript, Vite | Fast dev loop, broad component ecosystem, easy PWA setup |
| UI styling | Tailwind CSS | Quick to build responsive, mobile-first layouts |
| Backend | Node.js (NestJS or Express) + TypeScript | Shared language with frontend; simple REST API |
| Database | PostgreSQL | Relational data (inventory, recipes, history) with good full-text search support |
| File/audio storage | S3-compatible object storage (e.g., AWS S3, Cloudflare R2) | Store raw audio clips and recipe/dish photos |
| Audio transcription | Speech-to-text API (e.g., Whisper API / equivalent managed STT service) | Converts voice input to text |
| Voice → structured data | LLM call (e.g., Claude API) on the transcript | Parses free-form speech into structured inventory actions (see §4) |
| Auth | Email/password or OAuth (Google) via a managed auth provider (e.g., Auth0, Supabase Auth, or Clerk) | Avoid building auth from scratch |
| Hosting | Frontend on Vercel/Netlify; backend on Render/Fly.io/AWS | Standard, low-ops deployment |

This stack is a recommendation, not a hard requirement — swap any layer for an equivalent without affecting the rest of the spec.

---

## 3. Data Model

### 3.1 `users`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| email | string | unique |
| name | string | |
| created_at | timestamp | |

### 3.2 `inventory_items`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| user_id | UUID | FK → users |
| name | string | e.g., "chicken breast" |
| normalized_name | string | lowercased/singularized, used for matching against recipe ingredients |
| quantity | decimal | |
| unit | string | e.g., "g", "ml", "pcs", "cups" — see §3.6 |
| category | enum | produce, dairy, meat, pantry, frozen, spice, other |
| expiration_date | date, nullable | |
| location | enum, nullable | fridge, freezer, pantry, counter |
| added_at | timestamp | |
| updated_at | timestamp | |
| source | enum | `manual`, `voice` |

### 3.3 `recipes`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| user_id | UUID | FK → users |
| title | string | |
| description | text, nullable | |
| source_url | string, nullable | website or social media post link, stored as plain text |
| source_type | enum, nullable | `website`, `instagram`, `tiktok`, `youtube`, `other` (inferred from URL pattern for display purposes only — no scraping) |
| meal_type | enum/array | breakfast, lunch, dinner, snack, dessert (multi-select) |
| servings | integer | |
| prep_time_minutes | integer, nullable | |
| cook_time_minutes | integer, nullable | |
| instructions | text | freeform or step list |
| photo_url | string, nullable | |
| created_at | timestamp | |
| updated_at | timestamp | |

### 3.4 `recipe_ingredients`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| recipe_id | UUID | FK → recipes |
| ingredient_name | string | |
| normalized_name | string | for matching against inventory |
| quantity | decimal, nullable | optional — some recipes use "to taste" |
| unit | string, nullable | |
| optional | boolean | flags optional ingredients (e.g., garnish) so they don't block "can I make this" logic |

### 3.5 `dish_history`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| user_id | UUID | FK → users |
| recipe_id | UUID, nullable | FK → recipes (nullable in case dish wasn't from a saved recipe) |
| dish_name | string | denormalized so history survives recipe deletion |
| meal_type | enum | breakfast, lunch, dinner, snack |
| cooked_at | timestamp | |
| notes | text, nullable | |
| rating | integer, nullable | 1–5, optional |
| photo_url | string, nullable | photo of the finished dish, stored in object storage |

### 3.5a `tags`
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| user_id | UUID | FK → users |
| name | string | e.g., "healthy", "gluten-free", "low-carb" |
| normalized_name | string | lowercased/trimmed, unique per user — prevents duplicate tags like "Low Carb" vs "low-carb" |
| color | string, nullable | optional hex color for UI chip styling, auto-assigned if not set |
| created_at | timestamp | |

Tags are user-defined and freeform (not a fixed enum) so users can create whatever taxonomy fits them — "healthy," "gluten-free," "low-carb," "kid-approved," "meal-prep," etc. A small set of common tags can be pre-seeded on account creation as suggestions, but users can rename, merge, or delete their own tags freely.

### 3.5b `dish_history_tags` (join table)
| Field | Type | Notes |
|---|---|---|
| dish_history_id | UUID | FK → dish_history |
| tag_id | UUID | FK → tags |

Composite PK on (`dish_history_id`, `tag_id`). Many-to-many: a dish can have multiple tags, a tag can apply to many dishes.

### 3.6 `units` (reference table / enum)
A fixed list of supported units (count, g, kg, ml, l, tsp, tbsp, cup, oz, lb, pcs, etc.) with conversion factors where applicable, so quantity math works in the "can I make this recipe" and grocery-list logic. Items in incompatible unit families (e.g., "2 cloves" vs "1 tsp") are treated as non-convertible and compared by presence only, not exact quantity.

### 3.7 `voice_logs` (audit/debug trail)
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| user_id | UUID | FK → users |
| audio_url | string | stored audio file |
| transcript | text | raw STT output |
| parsed_actions | jsonb | structured actions extracted (see §4.3) |
| status | enum | `pending`, `applied`, `needs_review`, `failed` |
| created_at | timestamp | |

---

## 4. Feature Spec: Voice & Manual Inventory Input

### 4.1 Manual Add/Edit
Standard form-based CRUD:
- Add item: name, quantity, unit, category, expiration date (optional), location (optional)
- Edit item: update any field, including quick +/- quantity adjustments
- Delete item
- Bulk actions: multi-select delete, mark category

### 4.2 Voice Input Flow

```
[User taps mic button]
        │
        ▼
[Record audio in-browser via MediaRecorder API]
        │
        ▼
[Upload audio blob to backend] ──► [Store in object storage] ──► voice_logs row created (status: pending)
        │
        ▼
[Backend calls STT API] ──► transcript text saved to voice_logs
        │
        ▼
[Backend calls LLM with transcript + current inventory context]
        │
        ▼
[LLM returns structured actions as JSON] ──► saved to voice_logs.parsed_actions
        │
        ▼
[Frontend displays a confirmation screen: "Here's what I heard"]
        │
        ▼
[User confirms / edits / rejects each parsed action]
        │
        ▼
[Confirmed actions applied to inventory_items] ──► voice_logs.status = applied
```

**Design choice: confirmation step is mandatory.** Speech-to-text and LLM parsing are not perfect; silently mutating inventory from misheard audio would erode trust fast. The user always sees a lightweight review screen before changes commit. (This can later be made skippable for high-confidence single-item updates, but starts as default-on.)

### 4.3 Parsed Action Schema
The LLM call takes the transcript plus a snapshot of relevant current inventory (so it can resolve things like "we're out of eggs" or "I used the rest of the milk") and returns a list of actions:

```json
{
  "actions": [
    { "type": "add", "item": "eggs", "quantity": 12, "unit": "pcs" },
    { "type": "remove", "item": "milk", "quantity": 1, "unit": "l" },
    { "type": "set_quantity", "item": "flour", "quantity": 2, "unit": "kg" },
    { "type": "deplete", "item": "butter" }
  ]
}
```

- `add` — increase quantity of existing item or create new item
- `remove` — decrease quantity by an amount
- `set_quantity` — overwrite to an absolute value ("I have about 3 onions left")
- `deplete` — mark fully out (e.g., "we're out of butter")

Example utterances this should handle:
- "I just bought a dozen eggs, two pounds of chicken, and a bag of spinach"
- "We're out of milk"
- "Use up the rest of the rice" → `deplete`
- "I have about half a jar of peanut butter left" → `set_quantity` (approximate)

### 4.4 Edge Cases
- **Ambiguous item match** (e.g., "tomatoes" could match "cherry tomatoes" and "canned tomatoes" in inventory): present both as options on the confirmation screen rather than guessing.
- **STT failure / silence / unintelligible audio**: surface a clear error, let user retry or switch to manual entry.
- **Item not in a recognized unit**: fall back to a generic "pcs"/count unit and flag for user confirmation.
- **Background noise / multiple speakers**: out of scope for v1 accuracy tuning; rely on confirmation step as the safety net.

---

## 5. Feature Spec: Recipes

### 5.1 Manual Recipe Entry
Form fields: title, description, meal type(s), servings, prep/cook time, ingredients list (name + quantity + unit, with an "optional" toggle), instructions, photo upload.

### 5.2 Recipe Source Link
- Free-text URL field (`source_url`).
- App infers `source_type` (website / Instagram / TikTok / YouTube / other) from the URL pattern purely for display (e.g., showing a platform icon) — **no scraping or auto-extraction in v1**, per the scope decision.
- The link is rendered as a clickable "View original" reference; all actual recipe content (ingredients, steps) is entered manually by the user.
- *Future enhancement (not in v1):* auto-extraction from the link, with manual entry retained as the fallback for sites/posts that can't be parsed.

### 5.3 Recipe Library
- List/grid view, filterable by meal type, searchable by title/ingredient.
- Recipe detail view shows ingredients with a live "in stock / missing" indicator against current inventory (reuses the matching logic from §6).

---

## 6. Feature Spec: "What should I eat today?"

### 6.1 Flow
1. User opens the feature and picks a meal type: breakfast, lunch, or dinner.
2. Backend fetches all recipes tagged with that `meal_type`.
3. For each recipe, compare `recipe_ingredients` against `inventory_items`:
   - Match by `normalized_name`.
   - For matched ingredients, check if `inventory_items.quantity` (unit-converted) ≥ `recipe_ingredients.quantity`.
   - Ingredients marked `optional` don't block a match.
4. Classify each recipe as:
   - **Ready to cook** — all required ingredients present in sufficient quantity.
   - **Almost there** — missing 1–2 required ingredients (configurable threshold).
   - **Not feasible** — missing 3+ required ingredients.
5. Present "Ready to cook" recipes first, then "Almost there" with the specific missing items called out (e.g., "Missing: 1 lime").

### 6.2 Matching Logic Notes
- `normalized_name` matching starts simple (lowercase, singular/plural normalization, trimmed). This is a known limitation — "bell pepper" vs "red bell pepper" may not auto-match. A v1.x improvement could add a synonym/alias table per ingredient.
- Expired items (`expiration_date` in the past) are excluded from "available" quantity by default, with a setting to include them anyway.

### 6.3 Output
- Card-based list per recipe: photo (if present), title, prep+cook time, missing-ingredient count.
- Tapping a recipe opens the full recipe detail.
- Optional "Cook this" button logs it directly to `dish_history` and offers to deduct used ingredients from inventory (pre-filled from `recipe_ingredients`, user can adjust before confirming — same confirm-before-mutate pattern as voice input).

---

## 7. Feature Spec: "Help me with grocery list"

### 7.1 Flow
1. User selects a date range: 1–7 days.
2. User selects which meals to plan for each day (or the app defaults to breakfast/lunch/dinner for all selected days).
3. For each meal slot, the user either:
   - Picks a specific recipe from their library, or
   - Lets the app suggest one (reusing the "What should I eat today?" logic, biased toward recipes that are "Ready to cook" or "Almost there" to minimize the grocery list).
4. App aggregates all `recipe_ingredients` across the selected recipes for the period.
5. App subtracts current `inventory_items` quantities (unit-converted where possible).
6. Remaining positive amounts become the grocery list, grouped by category (produce, dairy, etc.) for easier in-store shopping.

### 7.2 Output
- Editable checklist grouped by category.
- Each line shows: item, total quantity needed, and (optionally) which recipes it's for.
- User can manually add/remove items before finalizing (e.g., add household items unrelated to recipes).
- "Mark as purchased" → on completion, optionally bulk-add those items to inventory.

### 7.3 Edge Cases
- No recipes selected for a day/meal → that slot is simply skipped, not blocking.
- Recipe needs an ingredient with no comparable inventory unit → list the full recipe quantity to be safe (avoid under-shopping).

---

## 8. Feature Spec: Dish History

- Auto-logged when a user taps "Cook this" from a recipe (§6.3), or manually added (for dishes not tied to a saved recipe).
- **Photo**: optional photo upload of the finished dish, taken or chosen from the device camera/gallery (`<input type="file" accept="image/*" capture="environment">` on mobile browsers). Stored in object storage, displayed as a thumbnail in list view and full-size in detail view.
- **Rating**: optional 1–5 star rating, settable at log time or added/edited later.
- **Tags**: optional, multiple tags per dish (e.g., "healthy", "gluten-free", "low-carb"). Tag entry uses an autocomplete/chip input — typing shows matching existing tags, with an option to create a new one inline if no match exists. Prevents the user from accidentally creating near-duplicate tags by suggesting close matches (e.g., typing "Low Carb" surfaces the existing "low-carb" tag, via `normalized_name` matching).
- History view: chronological list/calendar, filterable by meal type, date range, **and tags** (e.g., "show me all 'gluten-free' dishes from the last month").
- Tag management screen: view all tags, see dish count per tag, rename, merge two tags into one, or delete a tag (removing it from all dishes without deleting the dishes themselves).
- Each entry: dish name, date, meal type, photo (if present), rating (if present), tags, optional notes, link back to recipe if applicable.
- Use case: "What did I eat this week?" and as future input for smarter suggestions (e.g., deprioritizing recently-repeated dishes in §6, or letting "What should I eat today?" filter by tag like "show me healthy dinner options" — flagged as a v1.x enhancement, not required for launch).

---

## 9. Mobile-Browser Considerations

Since this is a phone-browser-first web app rather than a native app:

- **Responsive layout**: mobile breakpoints as the primary design target; desktop is a progressive enhancement (wider layouts, multi-column views).
- **PWA setup**: add a web app manifest + service worker so users can "Add to Home Screen" for an app-like feel and basic offline caching of static assets.
- **Microphone access**: uses the browser `MediaRecorder` + `getUserMedia` APIs. Requires HTTPS (mandatory for mic access in browsers) and an explicit permission prompt; design a clear pre-permission explainer screen since cold permission prompts have low grant rates.
- **iOS Safari quirks**: Safari has historically been stricter about `MediaRecorder` support and audio format (may need to target a widely-supported format like `audio/mp4` or use a polyfill) — flag for explicit testing on iOS Safari early, since this is the riskiest cross-browser surface.
- **Touch targets**: inventory list items, quantity steppers, and confirmation buttons sized for thumb use (44x44px minimum tap targets).
- **Offline/poor connectivity**: voice upload and LLM parsing require connectivity; show clear pending/syncing states rather than failing silently.

---

## 10. API Surface (high-level)

| Endpoint | Method | Purpose |
|---|---|---|
| `/inventory` | GET/POST | List / create inventory items |
| `/inventory/:id` | PATCH/DELETE | Edit / remove an item |
| `/inventory/voice` | POST | Upload audio, kicks off transcription + parsing pipeline |
| `/inventory/voice/:id/confirm` | POST | Apply confirmed/edited parsed actions |
| `/recipes` | GET/POST | List / create recipes |
| `/recipes/:id` | GET/PATCH/DELETE | View / edit / delete a recipe |
| `/recipes/:id/availability` | GET | "Can I make this?" check against current inventory |
| `/suggestions/today` | GET `?meal=breakfast` | "What should I eat today?" results |
| `/grocery-list` | POST | Generate grocery list for a date range + meal plan |
| `/dish-history` | GET/POST | List / log cooked dishes (supports photo upload, rating, tags) |
| `/dish-history/:id` | PATCH/DELETE | Edit / remove a dish history entry |
| `/tags` | GET/POST | List user's tags / create a new tag |
| `/tags/:id` | PATCH/DELETE | Rename, merge, or delete a tag |

---

## 11. Open Questions / Decisions Deferred

These don't block starting the build but are worth resolving before or during early development:

1. **Ingredient normalization strategy** — start with simple string normalization, or invest early in a synonym table? (Affects §6.2 accuracy.)
2. **Unit conversion completeness** — how many unit pairs need conversion support at launch (e.g., is "cups → grams" for flour needed, or count-based units sufficient)?
3. **Voice action confirmation UX** — single confirm-all button vs. per-action accept/reject? (Affects §4.2 friction.)
4. **STT/LLM provider choice** — affects cost per voice update and latency; worth a small spike before committing.
5. **Recipe history reuse for suggestions** — should "What should I eat today?" deprioritize recently-cooked dishes? Deferred to v1.x (§8).
6. **Tag pre-seeding** — should new accounts start with a small default tag set (e.g., "healthy," "quick," "gluten-free") or a fully blank slate? Affects first-session UX for §8.

---

## 12. Suggested Build Order (MVP path)

1. Auth + inventory CRUD (manual only) — gets the core data model working end to end.
2. Recipe CRUD (manual entry + source link field).
3. "What should I eat today?" — depends on inventory + recipes existing.
4. Dish history (simple log, including auto-log from §6.3).
5. Grocery list generator — depends on recipes + inventory + (optionally) history.
6. Voice input pipeline (record → STT → LLM parse → confirm → apply) — layered on top of the now-stable inventory CRUD.

Voice is sequenced last because it's the highest-complexity, highest-risk feature (third-party STT/LLM dependencies, mobile browser audio quirks) and benefits from being built against an already-working inventory system rather than in parallel with it.
