import React, { useState, useMemo, useRef, useCallback } from "react";
import {
  Mic, Plus, Search, X, Check, ChevronRight, ChevronLeft, Star,
  Camera, Trash2, Edit2, ShoppingCart, BookOpen, History, Home,
  Boxes, Clock, Flame, ExternalLink, Tag as TagIcon, AlertCircle,
  Loader2, ArrowRight, Minus, Sparkles, CalendarDays, Link2,
  Youtube, Instagram, Globe, RefreshCw, Merge, Square, CheckSquare
} from "lucide-react";

/* ----------------------------------------------------------------------
   CHEFERO — frontend prototype with an in-memory mock backend.
   Implements: inventory CRUD (manual + simulated voice), recipe CRUD,
   "what should I eat today", grocery list generator, dish history + tags.
   No real network calls — STT/LLM parsing is simulated locally so the
   full voice confirm-before-mutate flow can be demoed end to end.
-------------------------------------------------------------------------*/

// ---------- utils: ids ----------
let _id = 1000;
const uid = () => `id_${_id++}`;

// ---------- unit conversion table (simplified, per scope) ----------
const UNIT_FAMILIES = {
  mass: { g: 1, kg: 1000, oz: 28.35, lb: 453.6 },
  volume: { ml: 1, l: 1000, tsp: 4.93, tbsp: 14.79, cup: 236.6, fl_oz: 29.57 },
  count: { pcs: 1 },
};
function familyOf(unit) {
  for (const [fam, units] of Object.entries(UNIT_FAMILIES)) {
    if (unit in units) return fam;
  }
  return null;
}
function toBase(qty, unit) {
  const fam = familyOf(unit);
  if (!fam) return null;
  return qty * UNIT_FAMILIES[fam][unit];
}
// returns { convertible, recipeNeedBase, haveBase } or { convertible: false }
function compareQty(haveQty, haveUnit, needQty, needUnit) {
  if (needQty == null) return { convertible: true, sufficient: true }; // "to taste" etc.
  const fh = familyOf(haveUnit), fn = familyOf(needUnit);
  if (!fh || !fn || fh !== fn) {
    // incompatible families (e.g. "2 cloves" vs "1 tsp") -> presence-only
    return { convertible: false, sufficient: haveQty > 0 };
  }
  const haveBase = toBase(haveQty, haveUnit);
  const needBase = toBase(needQty, needUnit);
  return { convertible: true, sufficient: haveBase >= needBase, haveBase, needBase };
}

// ---------- normalization (simple, per scope decision in §6.2) ----------
function normalize(name) {
  let n = name.trim().toLowerCase();
  n = n.replace(/[^a-z0-9\s]/g, "");
  // crude singularize
  if (n.endsWith("ies")) n = n.slice(0, -3) + "y";
  else if (n.endsWith("oes")) n = n.slice(0, -2);
  else if (n.endsWith("ses")) n = n.slice(0, -2);
  else if (n.endsWith("s") && !n.endsWith("ss")) n = n.slice(0, -1);
  return n.trim();
}

// ---------- seed data ----------
const CATEGORIES = ["produce", "dairy", "meat", "pantry", "frozen", "spice", "other"];
const LOCATIONS = ["fridge", "freezer", "pantry", "counter"];
const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack", "dessert"];
const UNITS = ["pcs", "g", "kg", "ml", "l", "tsp", "tbsp", "cup", "fl_oz", "oz", "lb"];

const TAG_PALETTE = ["c-teal", "c-coral", "c-purple", "c-amber", "c-blue", "c-pink", "c-green"];

function seedInventory() {
  const rows = [
    ["eggs", 6, "pcs", "dairy", "fridge", 5],
    ["milk", 0.5, "l", "dairy", "fridge", 2],
    ["chicken breast", 400, "g", "meat", "fridge", 1],
    ["spinach", 150, "g", "produce", "fridge", 3],
    ["cherry tomatoes", 200, "g", "produce", "fridge", 4],
    ["onion", 3, "pcs", "produce", "pantry", null],
    ["garlic", 5, "pcs", "produce", "pantry", null],
    ["flour", 1.5, "kg", "pantry", "pantry", null],
    ["rice", 2, "kg", "pantry", "pantry", null],
    ["olive oil", 500, "ml", "pantry", "pantry", null],
    ["butter", 100, "g", "dairy", "fridge", 14],
    ["cheddar cheese", 150, "g", "dairy", "fridge", 10],
    ["lime", 1, "pcs", "produce", "fridge", 6],
    ["black beans", 1, "pcs", "pantry", "pantry", null],
    ["frozen peas", 300, "g", "frozen", "freezer", 90],
    ["greek yogurt", 400, "g", "dairy", "fridge", 7],
    ["bread", 1, "pcs", "pantry", "counter", 3],
    ["bell pepper", 2, "pcs", "produce", "fridge", 5],
    ["salt", 200, "g", "spice", "pantry", null],
    ["black pepper", 50, "g", "spice", "pantry", null],
  ];
  const now = Date.now();
  return rows.map(([name, quantity, unit, category, location, expDays]) => ({
    id: uid(),
    name,
    normalized_name: normalize(name),
    quantity,
    unit,
    category,
    location,
    expiration_date: expDays != null ? new Date(now + expDays * 86400000).toISOString().slice(0, 10) : null,
    added_at: new Date(now - Math.random() * 5 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
    source: "manual",
  }));
}

function seedRecipes() {
  const mk = (title, meal_type, servings, prep, cook, ingredients, instructions, source_url, source_type) => ({
    id: uid(),
    title,
    description: "",
    source_url: source_url || null,
    source_type: source_type || null,
    meal_type,
    servings,
    prep_time_minutes: prep,
    cook_time_minutes: cook,
    instructions,
    photo_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ingredients: ingredients.map(([name, quantity, unit, optional]) => ({
      id: uid(),
      ingredient_name: name,
      normalized_name: normalize(name),
      quantity: quantity ?? null,
      unit: unit ?? null,
      optional: !!optional,
    })),
  });

  return [
    mk("Veggie Scramble", ["breakfast"], 2, 5, 8, [
      ["eggs", 4, "pcs"],
      ["spinach", 50, "g"],
      ["cherry tomatoes", 80, "g"],
      ["butter", 10, "g"],
      ["salt", 1, "tsp", true],
      ["black pepper", 1, "tsp", true],
    ], "Whisk eggs. Melt butter in a pan over medium heat. Add spinach and tomatoes, cook 2 min. Pour in eggs, stir gently until just set. Season to taste.",
      "https://instagram.com/p/veggie-scramble", "instagram"),

    mk("Lime Chicken & Rice Bowl", ["lunch", "dinner"], 3, 10, 20, [
      ["chicken breast", 500, "g"],
      ["rice", 300, "g"],
      ["lime", 2, "pcs"],
      ["black beans", 1, "pcs"],
      ["onion", 1, "pcs"],
      ["bell pepper", 1, "pcs", true],
      ["olive oil", 2, "tbsp"],
      ["salt", 1, "tsp", true],
    ], "Cook rice. Dice and sear chicken in olive oil until cooked through. Add diced onion and pepper, cook until soft. Stir in beans, lime juice, salt. Serve over rice.",
      "https://www.bonappetit.com/lime-chicken-bowl", "website"),

    mk("Creamy Spinach Pasta", ["dinner"], 4, 10, 15, [
      ["spinach", 200, "g"],
      ["garlic", 3, "pcs"],
      ["butter", 30, "g"],
      ["cheddar cheese", 100, "g"],
      ["flour", 50, "g", true],
    ], "Boil pasta (not tracked). Saute garlic in butter, wilt spinach, stir in cheese until melted into a sauce. Toss with pasta.",
      null, null),

    mk("Greek Yogurt Parfait", ["breakfast", "snack"], 1, 5, 0, [
      ["greek yogurt", 200, "g"],
      ["frozen peas", 0, "g", true],
    ], "Layer yogurt with whatever fruit/granola you have on hand.", "https://tiktok.com/@chef/parfait", "tiktok"),

    mk("Garlic Butter Steak Tacos", ["dinner"], 4, 15, 15, [
      ["chicken breast", 600, "g"],
      ["garlic", 4, "pcs"],
      ["butter", 40, "g"],
      ["lime", 3, "pcs"],
      ["onion", 1, "pcs"],
      ["cheddar cheese", 100, "g", true],
    ], "Sear protein with garlic butter. Build tacos with diced onion, lime juice, and cheese.",
      "https://youtube.com/watch?v=tacos123", "youtube"),

    mk("Peanut Butter Toast", ["breakfast", "snack"], 1, 3, 0, [
      ["bread", 2, "pcs"],
      ["peanut butter", 30, "g"],
    ], "Toast bread, spread peanut butter.", null, null),
  ];
}

function seedTags() {
  const names = ["healthy", "quick", "gluten-free", "kid-approved", "meal-prep"];
  return names.map((name, i) => ({
    id: uid(),
    name,
    normalized_name: normalize(name),
    color: TAG_PALETTE[i % TAG_PALETTE.length],
    created_at: new Date().toISOString(),
  }));
}

function seedHistory(recipes, tags) {
  const findTag = (n) => tags.find((t) => t.normalized_name === normalize(n));
  const now = Date.now();
  return [
    {
      id: uid(),
      recipe_id: recipes[0].id,
      dish_name: recipes[0].title,
      meal_type: "breakfast",
      cooked_at: new Date(now - 1 * 86400000).toISOString(),
      notes: "Added extra spinach.",
      rating: 4,
      photo_url: null,
      tag_ids: [findTag("healthy")?.id, findTag("quick")?.id].filter(Boolean),
    },
    {
      id: uid(),
      recipe_id: recipes[1].id,
      dish_name: recipes[1].title,
      meal_type: "dinner",
      cooked_at: new Date(now - 3 * 86400000).toISOString(),
      notes: "",
      rating: 5,
      photo_url: null,
      tag_ids: [findTag("healthy")?.id, findTag("meal-prep")?.id].filter(Boolean),
    },
    {
      id: uid(),
      recipe_id: null,
      dish_name: "Leftover stir fry",
      meal_type: "lunch",
      cooked_at: new Date(now - 6 * 86400000).toISOString(),
      notes: "Used up fridge odds and ends.",
      rating: 3,
      photo_url: null,
      tag_ids: [findTag("quick")?.id].filter(Boolean),
    },
  ];
}

// ---------- matching / availability logic (spec §6) ----------
function ingredientAvailability(ingredient, inventory, includeExpired) {
  const today = new Date().toISOString().slice(0, 10);
  const candidates = inventory.filter((inv) => {
    if (inv.normalized_name !== ingredient.normalized_name) return false;
    if (!includeExpired && inv.expiration_date && inv.expiration_date < today) return false;
    return true;
  });
  if (candidates.length === 0) {
    return { status: "missing", matched: null };
  }
  // sum quantities of matching items that share the ingredient's unit family when possible
  let haveQty = 0;
  let haveUnit = candidates[0].unit;
  const fam = familyOf(ingredient.unit);
  for (const c of candidates) {
    if (fam && familyOf(c.unit) === fam) {
      haveQty += toBase(c.quantity, c.unit) / (fam ? UNIT_FAMILIES[fam][haveUnit] || 1 : 1);
    } else {
      haveQty += c.quantity;
    }
  }
  const cmp = compareQty(haveQty, haveUnit, ingredient.quantity, ingredient.unit);
  return {
    status: cmp.sufficient ? "have" : "partial",
    matched: candidates,
    convertible: cmp.convertible,
  };
}

function recipeFeasibility(recipe, inventory, includeExpired, almostThreshold = 2) {
  const required = recipe.ingredients.filter((i) => !i.optional);
  let missing = [];
  for (const ing of required) {
    const av = ingredientAvailability(ing, inventory, includeExpired);
    if (av.status !== "have") missing.push(ing);
  }
  let classification = "ready";
  if (missing.length === 0) classification = "ready";
  else if (missing.length <= almostThreshold) classification = "almost";
  else classification = "not_feasible";
  return { classification, missing, requiredCount: required.length };
}

// ---------- simulated voice → structured actions pipeline (spec §4) ----------
const VOICE_SAMPLES = [
  {
    transcript: "I just bought a dozen eggs, two pounds of chicken breast, and a bag of spinach.",
    actions: [
      { type: "add", item: "eggs", quantity: 12, unit: "pcs" },
      { type: "add", item: "chicken breast", quantity: 2, unit: "lb" },
      { type: "add", item: "spinach", quantity: 1, unit: "pcs", note: "bag — count-based, confirm weight if known" },
    ],
  },
  {
    transcript: "We're out of milk, and use up the rest of the rice.",
    actions: [
      { type: "deplete", item: "milk" },
      { type: "deplete", item: "rice" },
    ],
  },
  {
    transcript: "I have about half a jar of peanut butter left and we're low on butter, maybe 50 grams.",
    actions: [
      { type: "set_quantity", item: "peanut butter", quantity: 0.5, unit: "pcs", note: "approximate — \"half a jar\"" },
      { type: "set_quantity", item: "butter", quantity: 50, unit: "g" },
    ],
  },
  {
    transcript: "Picked up some tomatoes and a couple onions at the store.",
    actions: [
      { type: "add", item: "tomatoes", quantity: 1, unit: "pcs", ambiguous: ["cherry tomatoes", "canned tomatoes"] },
      { type: "add", item: "onion", quantity: 2, unit: "pcs" },
    ],
  },
];

// =========================================================================
// Small UI primitives
// =========================================================================

function Pill({ children, tone = "neutral", className = "" }) {
  const tones = {
    neutral: "bg-stone-100 text-stone-700",
    ready: "bg-emerald-100 text-emerald-800",
    almost: "bg-amber-100 text-amber-800",
    missing: "bg-stone-200 text-stone-600",
    danger: "bg-rose-100 text-rose-700",
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

function TagChip({ tag, onRemove, small }) {
  const colorMap = {
    "c-teal": "bg-teal-100 text-teal-800",
    "c-coral": "bg-orange-100 text-orange-800",
    "c-purple": "bg-violet-100 text-violet-800",
    "c-amber": "bg-amber-100 text-amber-800",
    "c-blue": "bg-sky-100 text-sky-800",
    "c-pink": "bg-pink-100 text-pink-800",
    "c-green": "bg-lime-100 text-lime-800",
  };
  return (
    <span className={`inline-flex items-center gap-1 ${small ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-xs"} rounded-full font-medium ${colorMap[tag.color] || "bg-stone-100 text-stone-700"}`}>
      <TagIcon size={small ? 10 : 11} />
      {tag.name}
      {onRemove && (
        <button onClick={onRemove} className="ml-0.5 hover:opacity-60" aria-label={`Remove ${tag.name}`}>
          <X size={small ? 10 : 11} />
        </button>
      )}
    </span>
  );
}

function IconBtn({ icon: Icon, label, onClick, danger }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`p-2 rounded-lg hover:bg-stone-100 active:scale-95 transition ${danger ? "text-rose-600" : "text-stone-500"}`}
    >
      <Icon size={18} />
    </button>
  );
}

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        className={`bg-white w-full ${wide ? "sm:max-w-2xl" : "sm:max-w-md"} sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-stone-100 px-5 py-4 flex items-center justify-between z-10">
          <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-stone-100" aria-label="Close">
            <X size={20} className="text-stone-500" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block mb-3.5">
      <span className="block text-sm font-medium text-stone-700 mb-1.5">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  "w-full min-h-[44px] px-3 rounded-xl border border-stone-200 text-[15px] text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-orange-300 bg-white";

function PrimaryBtn({ children, onClick, className = "", disabled, type = "button" }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`min-h-[44px] px-4 rounded-xl bg-orange-600 text-white font-medium text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40 disabled:active:scale-100 ${className}`}
    >
      {children}
    </button>
  );
}
function SecondaryBtn({ children, onClick, className = "", disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`min-h-[44px] px-4 rounded-xl border border-stone-200 text-stone-700 font-medium text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

function EmptyState({ icon: Icon, title, body, action }) {
  return (
    <div className="flex flex-col items-center text-center py-14 px-6">
      <div className="w-14 h-14 rounded-full bg-stone-100 flex items-center justify-center mb-3">
        <Icon size={24} className="text-stone-400" />
      </div>
      <p className="font-medium text-stone-800 mb-1">{title}</p>
      <p className="text-sm text-stone-500 max-w-xs mb-4">{body}</p>
      {action}
    </div>
  );
}

function sourceIcon(type) {
  if (type === "youtube") return <Youtube size={14} />;
  if (type === "instagram") return <Instagram size={14} />;
  if (type === "tiktok") return <Globe size={14} />;
  if (type === "website") return <Globe size={14} />;
  return <Link2 size={14} />;
}

function inferSourceType(url) {
  if (!url) return null;
  const u = url.toLowerCase();
  if (u.includes("youtube") || u.includes("youtu.be")) return "youtube";
  if (u.includes("instagram")) return "instagram";
  if (u.includes("tiktok")) return "tiktok";
  if (u.startsWith("http")) return "website";
  return "other";
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const diff = (new Date(dateStr) - new Date()) / 86400000;
  return Math.ceil(diff);
}

// =========================================================================
// App
// =========================================================================

export default function CheferoApp() {
  const [inventory, setInventory] = useState(seedInventory);
  const [recipes, setRecipes] = useState(seedRecipes);
  const [tags, setTags] = useState(seedTags);
  const [history, setHistory] = useState(() => seedHistory(seedRecipes(), seedTags()));
  const [tab, setTab] = useState("today");
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  const tagById = useCallback((id) => tags.find((t) => t.id === id), [tags]);

  // ---- shared mutation helpers passed down ----
  const addInventoryItems = (items) => {
    setInventory((prev) => {
      let next = [...prev];
      for (const it of items) {
        next.push({
          id: uid(),
          name: it.name,
          normalized_name: normalize(it.name),
          quantity: it.quantity,
          unit: it.unit,
          category: it.category || "other",
          location: it.location || null,
          expiration_date: it.expiration_date || null,
          added_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          source: it.source || "manual",
        });
      }
      return next;
    });
  };

  const updateInventoryItem = (id, patch) => {
    setInventory((prev) =>
      prev.map((i) => (i.id === id ? { ...i, ...patch, normalized_name: patch.name ? normalize(patch.name) : i.normalized_name, updated_at: new Date().toISOString() } : i))
    );
  };

  const deleteInventoryItem = (id) => {
    setInventory((prev) => prev.filter((i) => i.id !== id));
  };

  const applyVoiceActions = (actions) => {
    setInventory((prev) => {
      let next = [...prev];
      for (const act of actions) {
        const norm = normalize(act.resolvedItem || act.item);
        const idx = next.findIndex((i) => i.normalized_name === norm);
        if (act.type === "add") {
          if (idx >= 0 && familyOf(next[idx].unit) === familyOf(act.unit)) {
            const fam = familyOf(act.unit);
            const addBase = toBase(act.quantity, act.unit);
            const curBase = toBase(next[idx].quantity, next[idx].unit);
            const newQty = (curBase + addBase) / UNIT_FAMILIES[fam][next[idx].unit];
            next[idx] = { ...next[idx], quantity: round2(newQty), updated_at: new Date().toISOString(), source: "voice" };
          } else {
            next.push({
              id: uid(), name: act.resolvedItem || act.item, normalized_name: norm,
              quantity: act.quantity, unit: act.unit, category: "other", location: null,
              expiration_date: null, added_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              source: "voice",
            });
          }
        } else if (act.type === "remove") {
          if (idx >= 0) {
            const fam = familyOf(next[idx].unit);
            if (fam && familyOf(act.unit) === fam) {
              const curBase = toBase(next[idx].quantity, next[idx].unit);
              const subBase = toBase(act.quantity, act.unit);
              const newQty = Math.max(0, (curBase - subBase) / UNIT_FAMILIES[fam][next[idx].unit]);
              next[idx] = { ...next[idx], quantity: round2(newQty), updated_at: new Date().toISOString(), source: "voice" };
            }
          }
        } else if (act.type === "set_quantity") {
          if (idx >= 0) {
            next[idx] = { ...next[idx], quantity: act.quantity, unit: act.unit, updated_at: new Date().toISOString(), source: "voice" };
          } else {
            next.push({
              id: uid(), name: act.resolvedItem || act.item, normalized_name: norm,
              quantity: act.quantity, unit: act.unit, category: "other", location: null,
              expiration_date: null, added_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              source: "voice",
            });
          }
        } else if (act.type === "deplete") {
          if (idx >= 0) next[idx] = { ...next[idx], quantity: 0, updated_at: new Date().toISOString(), source: "voice" };
        }
      }
      return next;
    });
  };

  const saveRecipe = (recipe) => {
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === recipe.id);
      if (exists) return prev.map((r) => (r.id === recipe.id ? recipe : r));
      return [...prev, recipe];
    });
  };
  const deleteRecipe = (id) => setRecipes((prev) => prev.filter((r) => r.id !== id));

  const ensureTag = (rawName) => {
    const norm = normalize(rawName);
    let existing = tags.find((t) => t.normalized_name === norm);
    if (existing) return existing;
    const created = { id: uid(), name: rawName.trim(), normalized_name: norm, color: TAG_PALETTE[tags.length % TAG_PALETTE.length], created_at: new Date().toISOString() };
    setTags((prev) => [...prev, created]);
    return created;
  };

  const logDish = (entry) => {
    setHistory((prev) => [{ id: uid(), ...entry }, ...prev]);
  };
  const updateHistoryEntry = (id, patch) => setHistory((prev) => prev.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const deleteHistoryEntry = (id) => setHistory((prev) => prev.filter((h) => h.id !== id));

  const renameTag = (id, newName) => {
    const norm = normalize(newName);
    setTags((prev) => prev.map((t) => (t.id === id ? { ...t, name: newName, normalized_name: norm } : t)));
  };
  const mergeTags = (fromId, intoId) => {
    setHistory((prev) =>
      prev.map((h) => {
        if (!h.tag_ids.includes(fromId)) return h;
        const withoutFrom = h.tag_ids.filter((t) => t !== fromId);
        return { ...h, tag_ids: withoutFrom.includes(intoId) ? withoutFrom : [...withoutFrom, intoId] };
      })
    );
    setTags((prev) => prev.filter((t) => t.id !== fromId));
  };
  const deleteTag = (id) => {
    setHistory((prev) => prev.map((h) => ({ ...h, tag_ids: h.tag_ids.filter((t) => t !== id) })));
    setTags((prev) => prev.filter((t) => t.id !== id));
  };

  // "Cook this" -> log + offer ingredient deduction
  const cookRecipe = (recipe, deduct) => {
    logDish({
      recipe_id: recipe.id,
      dish_name: recipe.title,
      meal_type: recipe.meal_type[0] || "dinner",
      cooked_at: new Date().toISOString(),
      notes: "",
      rating: null,
      photo_url: null,
      tag_ids: [],
    });
    if (deduct) {
      setInventory((prev) => {
        let next = [...prev];
        for (const ing of recipe.ingredients) {
          if (ing.quantity == null) continue;
          const idx = next.findIndex((i) => i.normalized_name === ing.normalized_name);
          if (idx < 0) continue;
          const fam = familyOf(next[idx].unit);
          if (fam && familyOf(ing.unit) === fam) {
            const curBase = toBase(next[idx].quantity, next[idx].unit);
            const subBase = toBase(ing.quantity, ing.unit);
            const newQty = Math.max(0, (curBase - subBase) / UNIT_FAMILIES[fam][next[idx].unit]);
            next[idx] = { ...next[idx], quantity: round2(newQty), updated_at: new Date().toISOString() };
          }
        }
        return next;
      });
    }
    showToast(`Logged "${recipe.title}" to dish history${deduct ? " and updated inventory" : ""}`);
  };

  const ctx = {
    inventory, recipes, tags, history, tagById,
    addInventoryItems, updateInventoryItem, deleteInventoryItem, applyVoiceActions,
    saveRecipe, deleteRecipe, ensureTag, logDish, updateHistoryEntry, deleteHistoryEntry,
    renameTag, mergeTags, deleteTag, cookRecipe, showToast,
  };

  return (
    <div className="min-h-screen bg-stone-50 flex justify-center">
      <div className="w-full max-w-md bg-stone-50 min-h-screen flex flex-col relative">
        <Header tab={tab} />
        <main className="flex-1 overflow-y-auto pb-20">
          {tab === "today" && <TodayTab ctx={ctx} />}
          {tab === "inventory" && <InventoryTab ctx={ctx} />}
          {tab === "recipes" && <RecipesTab ctx={ctx} />}
          {tab === "grocery" && <GroceryTab ctx={ctx} />}
          {tab === "history" && <HistoryTab ctx={ctx} />}
        </main>
        <TabBar tab={tab} setTab={setTab} />
        {toast && (
          <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-stone-900 text-white text-sm px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 z-50 whitespace-nowrap">
            <Check size={14} /> {toast}
          </div>
        )}
      </div>
    </div>
  );
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function Header({ tab }) {
  const titles = {
    today: "What should I eat?",
    inventory: "Inventory",
    recipes: "Recipes",
    grocery: "Grocery list",
    history: "Dish history",
  };
  return (
    <header className="sticky top-0 z-30 bg-stone-50/95 backdrop-blur border-b border-stone-100 px-5 pt-5 pb-3">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-xl bg-orange-600 flex items-center justify-center">
          <Flame size={16} className="text-white" />
        </div>
        <span className="text-[13px] font-semibold tracking-wide text-orange-600 uppercase">Chefero</span>
      </div>
      <h1 className="text-2xl font-semibold text-stone-900 mt-1.5">{titles[tab]}</h1>
    </header>
  );
}

function TabBar({ tab, setTab }) {
  const items = [
    { id: "today", icon: Home, label: "Today" },
    { id: "inventory", icon: Boxes, label: "Inventory" },
    { id: "recipes", icon: BookOpen, label: "Recipes" },
    { id: "grocery", icon: ShoppingCart, label: "Grocery" },
    { id: "history", icon: History, label: "History" },
  ];
  return (
    <nav className="sticky bottom-0 bg-white border-t border-stone-100 flex justify-around py-1.5 z-30">
      {items.map(({ id, icon: Icon, label }) => (
        <button
          key={id}
          onClick={() => setTab(id)}
          className="flex flex-col items-center gap-0.5 px-3 py-1.5 min-w-[44px] min-h-[44px] justify-center"
        >
          <Icon size={20} className={tab === id ? "text-orange-600" : "text-stone-400"} strokeWidth={tab === id ? 2.4 : 2} />
          <span className={`text-[10px] font-medium ${tab === id ? "text-orange-600" : "text-stone-400"}`}>{label}</span>
        </button>
      ))}
    </nav>
  );
}

// =========================================================================
// TODAY TAB — "What should I eat today?"
// =========================================================================

function TodayTab({ ctx }) {
  const [meal, setMeal] = useState("dinner");
  const [includeExpired, setIncludeExpired] = useState(false);
  const [openRecipe, setOpenRecipe] = useState(null);
  const [cookFlow, setCookFlow] = useState(null);

  const candidates = useMemo(() => {
    return ctx.recipes
      .filter((r) => r.meal_type.includes(meal))
      .map((r) => ({ recipe: r, ...recipeFeasibility(r, ctx.inventory, includeExpired) }))
      .sort((a, b) => {
        const order = { ready: 0, almost: 1, not_feasible: 2 };
        return order[a.classification] - order[b.classification];
      });
  }, [ctx.recipes, ctx.inventory, meal, includeExpired]);

  const ready = candidates.filter((c) => c.classification === "ready");
  const almost = candidates.filter((c) => c.classification === "almost");
  const rest = candidates.filter((c) => c.classification === "not_feasible");

  return (
    <div className="px-5 pt-4">
      <div className="flex gap-2 mb-3">
        {["breakfast", "lunch", "dinner"].map((m) => (
          <button
            key={m}
            onClick={() => setMeal(m)}
            className={`flex-1 min-h-[40px] rounded-xl text-sm font-medium capitalize transition ${
              meal === m ? "bg-orange-600 text-white" : "bg-white text-stone-600 border border-stone-200"
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-xs text-stone-500 mb-4 px-1">
        <input
          type="checkbox"
          checked={includeExpired}
          onChange={(e) => setIncludeExpired(e.target.checked)}
          className="w-4 h-4 rounded accent-orange-600"
        />
        Include expired items as available
      </label>

      {candidates.length === 0 ? (
        <EmptyState icon={BookOpen} title="No recipes yet" body={`Add a recipe tagged "${meal}" to get suggestions here.`} />
      ) : (
        <div className="space-y-5">
          {ready.length > 0 && (
            <RecipeGroup title="Ready to cook" tone="ready" items={ready} onOpen={setOpenRecipe} />
          )}
          {almost.length > 0 && (
            <RecipeGroup title="Almost there" tone="almost" items={almost} onOpen={setOpenRecipe} showMissing />
          )}
          {rest.length > 0 && (
            <RecipeGroup title="Need a grocery run" tone="missing" items={rest} onOpen={setOpenRecipe} showMissing collapsedHint />
          )}
        </div>
      )}

      {openRecipe && (
        <RecipeDetailModal
          recipe={openRecipe.recipe}
          feasibility={openRecipe}
          ctx={ctx}
          onClose={() => setOpenRecipe(null)}
          onCook={() => {
            setCookFlow(openRecipe.recipe);
            setOpenRecipe(null);
          }}
        />
      )}

      {cookFlow && <CookConfirmModal recipe={cookFlow} ctx={ctx} onClose={() => setCookFlow(null)} />}
    </div>
  );
}

function RecipeGroup({ title, tone, items, onOpen, showMissing, collapsedHint }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2 px-1">
        <h3 className="text-sm font-semibold text-stone-700">{title}</h3>
        <Pill tone={tone}>{items.length}</Pill>
      </div>
      <div className="space-y-2.5">
        {items.map((c) => (
          <RecipeCard key={c.recipe.id} data={c} onOpen={() => onOpen(c)} showMissing={showMissing} />
        ))}
      </div>
    </div>
  );
}

function RecipeCard({ data, onOpen, showMissing }) {
  const { recipe, missing } = data;
  return (
    <button onClick={onOpen} className="w-full text-left bg-white rounded-2xl border border-stone-100 p-3.5 flex gap-3 active:scale-[0.99] transition">
      <div className="w-16 h-16 rounded-xl bg-stone-100 flex items-center justify-center shrink-0 overflow-hidden">
        <Flame size={20} className="text-stone-300" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium text-stone-900 truncate">{recipe.title}</p>
        <div className="flex items-center gap-2.5 text-xs text-stone-500 mt-1">
          <span className="flex items-center gap-1"><Clock size={12} /> {(recipe.prep_time_minutes || 0) + (recipe.cook_time_minutes || 0)} min</span>
          <span>•</span>
          <span>{recipe.servings} servings</span>
        </div>
        {showMissing && missing.length > 0 && (
          <p className="text-xs text-amber-700 mt-1.5 truncate">
            Missing: {missing.map((m) => m.ingredient_name).join(", ")}
          </p>
        )}
      </div>
      <ChevronRight size={18} className="text-stone-300 self-center shrink-0" />
    </button>
  );
}

function RecipeDetailModal({ recipe, ctx, onClose, onCook, hideCook }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Modal title={recipe.title} onClose={onClose} wide>
      <div className="flex items-center gap-2 text-xs text-stone-500 mb-3 flex-wrap">
        <span className="flex items-center gap-1"><Clock size={13} /> Prep {recipe.prep_time_minutes ?? "–"}m / Cook {recipe.cook_time_minutes ?? "–"}m</span>
        <span>•</span>
        <span>{recipe.servings} servings</span>
        {recipe.meal_type.map((m) => <Pill key={m}>{m}</Pill>)}
      </div>

      {recipe.source_url && (
        <a href={recipe.source_url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm text-orange-600 mb-4 hover:underline">
          {sourceIcon(recipe.source_type)} View original <ExternalLink size={12} />
        </a>
      )}

      <h3 className="text-sm font-semibold text-stone-700 mb-2">Ingredients</h3>
      <ul className="space-y-1.5 mb-4">
        {recipe.ingredients.map((ing) => {
          const av = ingredientAvailability(ing, ctx.inventory, false);
          return (
            <li key={ing.id} className="flex items-center justify-between text-sm py-1.5 border-b border-stone-50 last:border-0">
              <span className="text-stone-700">
                {ing.ingredient_name}
                {ing.quantity != null && <span className="text-stone-400"> — {ing.quantity}{ing.unit ? ` ${ing.unit}` : ""}</span>}
                {ing.optional && <span className="text-stone-400 italic"> (optional)</span>}
              </span>
              {ing.optional ? (
                <Pill tone="neutral">optional</Pill>
              ) : av.status === "have" ? (
                <Pill tone="ready"><Check size={11} /> in stock</Pill>
              ) : av.status === "partial" ? (
                <Pill tone="almost">low stock</Pill>
              ) : (
                <Pill tone="missing">missing</Pill>
              )}
            </li>
          );
        })}
      </ul>

      <h3 className="text-sm font-semibold text-stone-700 mb-2">Instructions</h3>
      <p className="text-sm text-stone-600 whitespace-pre-line leading-relaxed mb-5">{recipe.instructions}</p>

      {!hideCook && (
        <PrimaryBtn onClick={onCook} className="w-full">
          <Flame size={16} /> Cook this
        </PrimaryBtn>
      )}
    </Modal>
  );
}

function CookConfirmModal({ recipe, ctx, onClose }) {
  const [deduct, setDeduct] = useState(true);
  const [adjustments, setAdjustments] = useState(() =>
    Object.fromEntries(recipe.ingredients.filter((i) => i.quantity != null).map((i) => [i.id, i.quantity]))
  );

  const confirm = () => {
    ctx.cookRecipe(recipe, deduct);
    onClose();
  };

  return (
    <Modal title="Cook this?" onClose={onClose}>
      <p className="text-sm text-stone-600 mb-4">
        Logging <strong className="text-stone-900">{recipe.title}</strong> to your dish history.
      </p>

      <label className="flex items-center gap-2.5 mb-3 p-3 rounded-xl bg-stone-50">
        <input type="checkbox" checked={deduct} onChange={(e) => setDeduct(e.target.checked)} className="w-4 h-4 rounded accent-orange-600" />
        <span className="text-sm text-stone-700">Also deduct used ingredients from inventory</span>
      </label>

      {deduct && (
        <div className="mb-4 space-y-2 max-h-56 overflow-y-auto">
          {recipe.ingredients.filter((i) => i.quantity != null).map((ing) => (
            <div key={ing.id} className="flex items-center justify-between text-sm bg-white border border-stone-100 rounded-lg px-3 py-2">
              <span className="text-stone-700">{ing.ingredient_name}</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={adjustments[ing.id]}
                  onChange={(e) => setAdjustments((a) => ({ ...a, [ing.id]: e.target.value }))}
                  className="w-16 h-8 px-2 rounded-lg border border-stone-200 text-sm text-right"
                />
                <span className="text-stone-400 text-xs w-8">{ing.unit}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-stone-400 mb-4">Same confirm-before-mutate pattern as voice input — review before anything changes.</p>

      <div className="flex gap-2">
        <SecondaryBtn onClick={onClose} className="flex-1">Cancel</SecondaryBtn>
        <PrimaryBtn onClick={confirm} className="flex-1"><Check size={16} /> Confirm</PrimaryBtn>
      </div>
    </Modal>
  );
}

// =========================================================================
// INVENTORY TAB
// =========================================================================

function InventoryTab({ ctx }) {
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [showVoice, setShowVoice] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set());

  const filtered = ctx.inventory
    .filter((i) => (catFilter === "all" ? true : i.category === catFilter))
    .filter((i) => i.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const bulkDelete = () => {
    selected.forEach((id) => ctx.deleteInventoryItem(id));
    ctx.showToast(`Deleted ${selected.size} item${selected.size === 1 ? "" : "s"}`);
    setSelected(new Set());
    setSelectMode(false);
  };

  return (
    <div className="px-5 pt-4">
      <div className="flex gap-2 mb-3">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search inventory"
            className={`${inputCls} pl-9`}
          />
        </div>
        <button
          onClick={() => setSelectMode((s) => !s)}
          className={`min-h-[44px] px-3 rounded-xl border text-sm font-medium ${selectMode ? "bg-stone-900 text-white border-stone-900" : "border-stone-200 text-stone-600"}`}
        >
          {selectMode ? "Done" : "Select"}
        </button>
      </div>

      <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1 -mx-5 px-5">
        {["all", ...CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCatFilter(c)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${
              catFilter === c ? "bg-orange-600 text-white" : "bg-white border border-stone-200 text-stone-600"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {selectMode && selected.size > 0 && (
        <div className="flex items-center justify-between bg-rose-50 rounded-xl px-3 py-2.5 mb-3">
          <span className="text-sm text-rose-700">{selected.size} selected</span>
          <button onClick={bulkDelete} className="text-sm font-medium text-rose-700 flex items-center gap-1">
            <Trash2 size={14} /> Delete
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState icon={Boxes} title="No items found" body="Add items manually or use voice input to log what's in your kitchen." />
      ) : (
        <div className="space-y-2 mb-4">
          {filtered.map((item) => (
            <InventoryRow
              key={item.id}
              item={item}
              selectMode={selectMode}
              selected={selected.has(item.id)}
              onToggleSelect={() => toggleSelect(item.id)}
              onEdit={() => setEditItem(item)}
              onQuickAdjust={(delta) => ctx.updateInventoryItem(item.id, { quantity: Math.max(0, round2(item.quantity + delta)) })}
            />
          ))}
        </div>
      )}

      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-5 flex gap-2 pointer-events-none">
        <button
          onClick={() => setShowVoice(true)}
          className="pointer-events-auto w-14 h-14 rounded-full bg-stone-900 text-white flex items-center justify-center shadow-lg active:scale-95 transition"
          aria-label="Add via voice"
        >
          <Mic size={22} />
        </button>
        <button
          onClick={() => setShowAdd(true)}
          className="pointer-events-auto flex-1 h-14 rounded-full bg-orange-600 text-white font-medium flex items-center justify-center gap-2 shadow-lg active:scale-95 transition"
        >
          <Plus size={20} /> Add item
        </button>
      </div>

      {showAdd && <ItemFormModal ctx={ctx} onClose={() => setShowAdd(false)} />}
      {editItem && <ItemFormModal ctx={ctx} item={editItem} onClose={() => setEditItem(null)} />}
      {showVoice && <VoiceInputModal ctx={ctx} onClose={() => setShowVoice(false)} />}
    </div>
  );
}

function InventoryRow({ item, onEdit, onQuickAdjust, selectMode, selected, onToggleSelect }) {
  const exp = daysUntil(item.expiration_date);
  const expired = exp != null && exp < 0;
  return (
    <div className={`bg-white rounded-2xl border p-3 flex items-center gap-3 ${expired ? "border-rose-200" : "border-stone-100"}`}>
      {selectMode && (
        <button onClick={onToggleSelect} aria-label="Select item" className="shrink-0">
          {selected ? <CheckSquare size={20} className="text-orange-600" /> : <Square size={20} className="text-stone-300" />}
        </button>
      )}
      <button onClick={selectMode ? onToggleSelect : onEdit} className="flex-1 min-w-0 text-left">
        <div className="flex items-center gap-1.5">
          <p className="font-medium text-stone-900 capitalize truncate">{item.name}</p>
          {item.source === "voice" && <Mic size={11} className="text-stone-300 shrink-0" />}
        </div>
        <div className="flex items-center gap-2 text-xs text-stone-500 mt-0.5">
          <span className="capitalize">{item.category}</span>
          {item.location && <><span>•</span><span className="capitalize">{item.location}</span></>}
          {item.expiration_date && (
            <>
              <span>•</span>
              <span className={expired ? "text-rose-600 font-medium" : exp <= 3 ? "text-amber-600 font-medium" : ""}>
                {expired ? "Expired" : `${exp}d left`}
              </span>
            </>
          )}
        </div>
      </button>
      {!selectMode && (
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={() => onQuickAdjust(-1)} className="w-8 h-8 rounded-lg bg-stone-50 flex items-center justify-center active:scale-90" aria-label="Decrease">
            <Minus size={14} className="text-stone-500" />
          </button>
          <span className="text-sm font-medium w-14 text-center tabular-nums">{item.quantity} {item.unit}</span>
          <button onClick={() => onQuickAdjust(1)} className="w-8 h-8 rounded-lg bg-stone-50 flex items-center justify-center active:scale-90" aria-label="Increase">
            <Plus size={14} className="text-stone-500" />
          </button>
        </div>
      )}
    </div>
  );
}

function ItemFormModal({ ctx, item, onClose }) {
  const [form, setForm] = useState(
    item || { name: "", quantity: 1, unit: "pcs", category: "other", location: "", expiration_date: "" }
  );
  const isEdit = !!item;

  const submit = () => {
    if (!form.name.trim()) return;
    if (isEdit) {
      ctx.updateInventoryItem(item.id, { ...form, expiration_date: form.expiration_date || null, location: form.location || null });
      ctx.showToast(`Updated ${form.name}`);
    } else {
      ctx.addInventoryItems([{ ...form, expiration_date: form.expiration_date || null, location: form.location || null }]);
      ctx.showToast(`Added ${form.name}`);
    }
    onClose();
  };

  return (
    <Modal title={isEdit ? "Edit item" : "Add item"} onClose={onClose}>
      <Field label="Name">
        <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. chicken breast" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity">
          <input type="number" className={inputCls} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: parseFloat(e.target.value) || 0 })} />
        </Field>
        <Field label="Unit">
          <select className={inputCls} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category">
          <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Location">
          <select className={inputCls} value={form.location || ""} onChange={(e) => setForm({ ...form, location: e.target.value })}>
            <option value="">—</option>
            {LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Expiration date (optional)">
        <input type="date" className={inputCls} value={form.expiration_date || ""} onChange={(e) => setForm({ ...form, expiration_date: e.target.value })} />
      </Field>

      <div className="flex gap-2 mt-2">
        {isEdit && (
          <button
            onClick={() => { ctx.deleteInventoryItem(item.id); onClose(); ctx.showToast("Item deleted"); }}
            className="min-h-[44px] px-4 rounded-xl border border-rose-200 text-rose-600 font-medium text-[15px] flex items-center gap-2"
          >
            <Trash2 size={16} />
          </button>
        )}
        <PrimaryBtn onClick={submit} className="flex-1">{isEdit ? "Save changes" : "Add to inventory"}</PrimaryBtn>
      </div>
    </Modal>
  );
}

// ---- Voice input flow (simulated STT + LLM parse + confirm) ----
function VoiceInputModal({ ctx, onClose }) {
  const [stage, setStage] = useState("explainer"); // explainer -> recording -> processing -> confirm
  const [sample, setSample] = useState(null);
  const [parsedActions, setParsedActions] = useState([]);
  const [resolutions, setResolutions] = useState({});
  const [accepted, setAccepted] = useState({});

  const startRecording = () => {
    setStage("recording");
    const chosen = VOICE_SAMPLES[Math.floor(Math.random() * VOICE_SAMPLES.length)];
    setSample(chosen);
    setTimeout(() => {
      setStage("processing");
      setTimeout(() => {
        const actions = chosen.actions.map((a, i) => ({ ...a, _key: `a${i}` }));
        setParsedActions(actions);
        setAccepted(Object.fromEntries(actions.map((a) => [a._key, true])));
        setResolutions(Object.fromEntries(actions.filter((a) => a.ambiguous).map((a) => [a._key, a.ambiguous[0]])));
        setStage("confirm");
      }, 1400);
    }, 1800);
  };

  const applyAll = () => {
    const toApply = parsedActions
      .filter((a) => accepted[a._key])
      .map((a) => ({ ...a, resolvedItem: resolutions[a._key] || a.item }));
    ctx.applyVoiceActions(toApply);
    ctx.showToast(`Applied ${toApply.length} inventory update${toApply.length === 1 ? "" : "s"}`);
    onClose();
  };

  return (
    <Modal title="Voice update" onClose={onClose}>
      {stage === "explainer" && (
        <div className="text-center py-4">
          <div className="w-16 h-16 rounded-full bg-orange-50 flex items-center justify-center mx-auto mb-4">
            <Mic size={28} className="text-orange-600" />
          </div>
          <p className="text-sm text-stone-600 mb-1 leading-relaxed">
            Chefero will listen, transcribe what you say, and turn it into inventory updates — like
            "I just bought a dozen eggs" or "we're out of milk."
          </p>
          <p className="text-xs text-stone-400 mb-6">Nothing changes until you review and confirm.</p>
          <PrimaryBtn onClick={startRecording} className="w-full">
            <Mic size={16} /> Start recording
          </PrimaryBtn>
        </div>
      )}

      {stage === "recording" && (
        <div className="text-center py-8">
          <div className="w-20 h-20 rounded-full bg-rose-50 flex items-center justify-center mx-auto mb-4 animate-pulse">
            <Mic size={32} className="text-rose-500" />
          </div>
          <p className="text-sm font-medium text-stone-700">Listening…</p>
          <p className="text-xs text-stone-400 mt-1">Simulated for this prototype — using a sample utterance</p>
        </div>
      )}

      {stage === "processing" && (
        <div className="text-center py-8">
          <Loader2 size={32} className="text-orange-600 mx-auto mb-4 animate-spin" />
          <p className="text-sm font-medium text-stone-700">Transcribing & parsing…</p>
          <p className="text-xs text-stone-400 mt-1 italic">"{sample.transcript}"</p>
        </div>
      )}

      {stage === "confirm" && (
        <div>
          <div className="bg-stone-50 rounded-xl p-3 mb-4">
            <p className="text-xs text-stone-400 mb-1">Here's what I heard</p>
            <p className="text-sm text-stone-700 italic">"{sample.transcript}"</p>
          </div>
          <p className="text-sm font-medium text-stone-700 mb-2.5">Review each action</p>
          <div className="space-y-2 mb-4">
            {parsedActions.map((a) => (
              <div key={a._key} className={`rounded-xl border p-3 ${accepted[a._key] ? "border-stone-100 bg-white" : "border-stone-100 bg-stone-50 opacity-50"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Pill tone="neutral" className="capitalize">{a.type.replace("_", " ")}</Pill>
                      <span className="font-medium text-stone-900 text-sm capitalize">{resolutions[a._key] || a.item}</span>
                    </div>
                    {a.type !== "deplete" && (
                      <p className="text-xs text-stone-500 mt-1">{a.quantity} {a.unit}</p>
                    )}
                    {a.note && <p className="text-xs text-amber-700 mt-1">{a.note}</p>}
                    {a.ambiguous && (
                      <div className="mt-2">
                        <p className="text-xs text-stone-400 mb-1 flex items-center gap-1"><AlertCircle size={11} /> Did you mean:</p>
                        <div className="flex gap-1.5 flex-wrap">
                          {a.ambiguous.map((opt) => (
                            <button
                              key={opt}
                              onClick={() => setResolutions((r) => ({ ...r, [a._key]: opt }))}
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                                resolutions[a._key] === opt ? "bg-orange-600 text-white border-orange-600" : "border-stone-200 text-stone-600"
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => setAccepted((acc) => ({ ...acc, [a._key]: !acc[a._key] }))}
                    className="shrink-0"
                    aria-label={accepted[a._key] ? "Reject" : "Accept"}
                  >
                    {accepted[a._key] ? <CheckSquare size={20} className="text-orange-600" /> : <Square size={20} className="text-stone-300" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <SecondaryBtn onClick={() => setStage("explainer")} className="flex-1">Retry</SecondaryBtn>
            <PrimaryBtn onClick={applyAll} className="flex-1">
              <Check size={16} /> Confirm all
            </PrimaryBtn>
          </div>
        </div>
      )}
    </Modal>
  );
}

// =========================================================================
// RECIPES TAB
// =========================================================================

function RecipesTab({ ctx }) {
  const [query, setQuery] = useState("");
  const [mealFilter, setMealFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editRecipe, setEditRecipe] = useState(null);
  const [openRecipe, setOpenRecipe] = useState(null);

  const filtered = ctx.recipes.filter((r) => {
    if (mealFilter !== "all" && !r.meal_type.includes(mealFilter)) return false;
    if (!query) return true;
    const q = query.toLowerCase();
    return r.title.toLowerCase().includes(q) || r.ingredients.some((i) => i.ingredient_name.toLowerCase().includes(q));
  });

  return (
    <div className="px-5 pt-4">
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by title or ingredient" className={`${inputCls} pl-9`} />
      </div>
      <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1 -mx-5 px-5">
        {["all", ...MEAL_TYPES].map((m) => (
          <button
            key={m}
            onClick={() => setMealFilter(m)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${
              mealFilter === m ? "bg-orange-600 text-white" : "bg-white border border-stone-200 text-stone-600"
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={BookOpen} title="No recipes found" body="Add your first recipe to start getting meal suggestions." />
      ) : (
        <div className="grid grid-cols-2 gap-3 mb-20">
          {filtered.map((r) => {
            const feas = recipeFeasibility(r, ctx.inventory, false);
            return (
              <button key={r.id} onClick={() => setOpenRecipe(r)} className="bg-white rounded-2xl border border-stone-100 p-3 text-left active:scale-[0.98] transition">
                <div className="w-full aspect-square rounded-xl bg-stone-100 flex items-center justify-center mb-2.5">
                  <Flame size={22} className="text-stone-300" />
                </div>
                <p className="font-medium text-stone-900 text-sm leading-snug line-clamp-2">{r.title}</p>
                <div className="flex items-center gap-1 text-xs text-stone-400 mt-1.5">
                  <Clock size={11} /> {(r.prep_time_minutes || 0) + (r.cook_time_minutes || 0)}m
                </div>
                <Pill tone={feas.classification === "ready" ? "ready" : feas.classification === "almost" ? "almost" : "missing"} className="mt-2">
                  {feas.classification === "ready" ? "Ready to cook" : feas.classification === "almost" ? "Almost there" : "Missing items"}
                </Pill>
              </button>
            );
          })}
        </div>
      )}

      <button
        onClick={() => setShowForm(true)}
        className="fixed bottom-20 right-1/2 translate-x-[calc(50%+0px)] sm:translate-x-0"
        style={{ right: "max(1.25rem, calc(50% - 14rem))" }}
        aria-label="Add recipe"
      >
        <div className="w-14 h-14 rounded-full bg-orange-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition">
          <Plus size={24} />
        </div>
      </button>

      {showForm && <RecipeFormModal ctx={ctx} onClose={() => setShowForm(false)} />}
      {editRecipe && <RecipeFormModal ctx={ctx} recipe={editRecipe} onClose={() => setEditRecipe(null)} />}
      {openRecipe && (
        <RecipeDetailModal
          recipe={openRecipe}
          ctx={ctx}
          onClose={() => setOpenRecipe(null)}
          hideCook
        />
      )}
      {openRecipe && (
        <div className="fixed inset-0 pointer-events-none">
          {/* edit/delete affordance layered via footer buttons inside detail would be cleaner; keep simple actions below */}
        </div>
      )}
      {openRecipe && (
        <RecipeQuickActions
          recipe={openRecipe}
          ctx={ctx}
          onEdit={() => { setEditRecipe(openRecipe); setOpenRecipe(null); }}
          onDelete={() => { ctx.deleteRecipe(openRecipe.id); setOpenRecipe(null); ctx.showToast("Recipe deleted"); }}
        />
      )}
    </div>
  );
}

// small floating action row shown under the detail modal for edit/delete/cook
function RecipeQuickActions({ recipe, ctx, onEdit, onDelete }) {
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-full max-w-xs px-5 z-[60] flex gap-2">
      <button onClick={onEdit} className="flex-1 min-h-[44px] rounded-full bg-white border border-stone-200 shadow-lg text-sm font-medium text-stone-700 flex items-center justify-center gap-1.5">
        <Edit2 size={14} /> Edit
      </button>
      <button onClick={onDelete} className="flex-1 min-h-[44px] rounded-full bg-white border border-rose-200 shadow-lg text-sm font-medium text-rose-600 flex items-center justify-center gap-1.5">
        <Trash2 size={14} /> Delete
      </button>
    </div>
  );
}

function RecipeFormModal({ ctx, recipe, onClose }) {
  const isEdit = !!recipe;
  const [form, setForm] = useState(
    recipe
      ? { ...recipe }
      : {
          id: null, title: "", description: "", source_url: "", meal_type: [], servings: 2,
          prep_time_minutes: "", cook_time_minutes: "", instructions: "",
          ingredients: [{ id: uid(), ingredient_name: "", quantity: "", unit: "pcs", optional: false }],
        }
  );

  const toggleMeal = (m) => {
    setForm((f) => ({ ...f, meal_type: f.meal_type.includes(m) ? f.meal_type.filter((x) => x !== m) : [...f.meal_type, m] }));
  };

  const updateIngredient = (id, patch) => {
    setForm((f) => ({ ...f, ingredients: f.ingredients.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  };
  const addIngredientRow = () => {
    setForm((f) => ({ ...f, ingredients: [...f.ingredients, { id: uid(), ingredient_name: "", quantity: "", unit: "pcs", optional: false }] }));
  };
  const removeIngredientRow = (id) => {
    setForm((f) => ({ ...f, ingredients: f.ingredients.filter((i) => i.id !== id) }));
  };

  const submit = () => {
    if (!form.title.trim() || form.meal_type.length === 0) return;
    const cleanIngredients = form.ingredients
      .filter((i) => i.ingredient_name.trim())
      .map((i) => ({
        ...i,
        normalized_name: normalize(i.ingredient_name),
        quantity: i.quantity === "" ? null : parseFloat(i.quantity),
      }));
    const payload = {
      ...form,
      id: form.id || uid(),
      source_type: inferSourceType(form.source_url),
      servings: parseInt(form.servings) || 1,
      prep_time_minutes: form.prep_time_minutes === "" ? null : parseInt(form.prep_time_minutes),
      cook_time_minutes: form.cook_time_minutes === "" ? null : parseInt(form.cook_time_minutes),
      ingredients: cleanIngredients,
      created_at: form.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    ctx.saveRecipe(payload);
    ctx.showToast(isEdit ? "Recipe updated" : "Recipe added");
    onClose();
  };

  return (
    <Modal title={isEdit ? "Edit recipe" : "Add recipe"} onClose={onClose} wide>
      <Field label="Title">
        <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Lime Chicken Bowl" />
      </Field>

      <Field label="Meal type">
        <div className="flex gap-1.5 flex-wrap">
          {MEAL_TYPES.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => toggleMeal(m)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize border ${
                form.meal_type.includes(m) ? "bg-orange-600 text-white border-orange-600" : "border-stone-200 text-stone-600"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-3 gap-3">
        <Field label="Servings">
          <input type="number" className={inputCls} value={form.servings} onChange={(e) => setForm({ ...form, servings: e.target.value })} />
        </Field>
        <Field label="Prep (min)">
          <input type="number" className={inputCls} value={form.prep_time_minutes} onChange={(e) => setForm({ ...form, prep_time_minutes: e.target.value })} />
        </Field>
        <Field label="Cook (min)">
          <input type="number" className={inputCls} value={form.cook_time_minutes} onChange={(e) => setForm({ ...form, cook_time_minutes: e.target.value })} />
        </Field>
      </div>

      <Field label="Source link (optional)">
        <input className={inputCls} value={form.source_url || ""} onChange={(e) => setForm({ ...form, source_url: e.target.value })} placeholder="https://..." />
      </Field>
      {form.source_url && (
        <p className="text-xs text-stone-400 -mt-2.5 mb-3.5 flex items-center gap-1">
          {sourceIcon(inferSourceType(form.source_url))} Detected as {inferSourceType(form.source_url)} — content entered manually below, no auto-extraction in v1
        </p>
      )}

      <div className="mb-1.5 flex items-center justify-between">
        <span className="block text-sm font-medium text-stone-700">Ingredients</span>
      </div>
      <div className="space-y-2 mb-3">
        {form.ingredients.map((ing) => (
          <div key={ing.id} className="flex gap-1.5 items-center">
            <input
              className={`${inputCls} flex-1`}
              placeholder="Ingredient"
              value={ing.ingredient_name}
              onChange={(e) => updateIngredient(ing.id, { ingredient_name: e.target.value })}
            />
            <input
              type="number"
              className={`${inputCls} w-16`}
              placeholder="qty"
              value={ing.quantity}
              onChange={(e) => updateIngredient(ing.id, { quantity: e.target.value })}
            />
            <select className={`${inputCls} w-20`} value={ing.unit || "pcs"} onChange={(e) => updateIngredient(ing.id, { unit: e.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <button
              type="button"
              onClick={() => updateIngredient(ing.id, { optional: !ing.optional })}
              className={`shrink-0 w-9 h-9 rounded-lg border flex items-center justify-center ${ing.optional ? "bg-stone-900 text-white border-stone-900" : "border-stone-200 text-stone-400"}`}
              title="Optional ingredient"
            >
              <span className="text-[10px] font-bold">opt</span>
            </button>
            <button type="button" onClick={() => removeIngredientRow(ing.id)} className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-stone-400">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
      <button type="button" onClick={addIngredientRow} className="flex items-center gap-1.5 text-sm font-medium text-orange-600 mb-4">
        <Plus size={15} /> Add ingredient
      </button>

      <Field label="Instructions">
        <textarea
          className={`${inputCls} h-28 py-2`}
          value={form.instructions}
          onChange={(e) => setForm({ ...form, instructions: e.target.value })}
          placeholder="Step-by-step or freeform"
        />
      </Field>

      <PrimaryBtn onClick={submit} className="w-full mt-1">
        {isEdit ? "Save changes" : "Add recipe"}
      </PrimaryBtn>
    </Modal>
  );
}

// =========================================================================
// GROCERY TAB — "Help me with grocery list"
// =========================================================================

function GroceryTab({ ctx }) {
  const [days, setDays] = useState(3);
  const [plan, setPlan] = useState(null); // { [dayIndex]: { breakfast: recipeId|null, ... } }
  const [list, setList] = useState(null); // generated list
  const [purchased, setPurchased] = useState(new Set());

  const startPlanning = () => {
    const initial = {};
    for (let d = 0; d < days; d++) {
      initial[d] = { breakfast: null, lunch: null, dinner: null };
    }
    setPlan(initial);
    setList(null);
  };

  const autoSuggest = (dayIdx, meal) => {
    const candidates = ctx.recipes
      .filter((r) => r.meal_type.includes(meal))
      .map((r) => ({ recipe: r, ...recipeFeasibility(r, ctx.inventory, false) }))
      .sort((a, b) => ({ ready: 0, almost: 1, not_feasible: 2 }[a.classification] - { ready: 0, almost: 1, not_feasible: 2 }[b.classification]));
    if (candidates.length === 0) return;
    setPlan((p) => ({ ...p, [dayIdx]: { ...p[dayIdx], [meal]: candidates[0].recipe.id } }));
  };

  const pickRecipe = (dayIdx, meal, recipeId) => {
    setPlan((p) => ({ ...p, [dayIdx]: { ...p[dayIdx], [meal]: recipeId } }));
  };

  const generate = () => {
    const selectedRecipeIds = [];
    Object.values(plan).forEach((day) => Object.values(day).forEach((rid) => rid && selectedRecipeIds.push(rid)));
    const recipesUsed = selectedRecipeIds.map((id) => ctx.recipes.find((r) => r.id === id)).filter(Boolean);

    // aggregate needed quantities by normalized_name+unit-family
    const needed = {}; // normalized_name -> { name, unitFamily, qtyBase, unit, recipeNames:Set, nonConvertible: bool, rawUnit }
    for (const r of recipesUsed) {
      for (const ing of r.ingredients) {
        if (ing.optional || ing.quantity == null) continue;
        const fam = familyOf(ing.unit);
        const key = ing.normalized_name + "::" + (fam || ing.unit);
        if (!needed[key]) {
          needed[key] = { name: ing.ingredient_name, unitFamily: fam, qtyBase: 0, displayUnit: fam ? Object.keys(UNIT_FAMILIES[fam])[0] : ing.unit, recipeNames: new Set(), normalized_name: ing.normalized_name };
        }
        needed[key].qtyBase += fam ? toBase(ing.quantity, ing.unit) : ing.quantity;
        needed[key].recipeNames.add(r.title);
      }
    }

    // subtract inventory
    const items = [];
    for (const key of Object.keys(needed)) {
      const n = needed[key];
      const invMatches = ctx.inventory.filter((i) => i.normalized_name === n.normalized_name);
      let haveBase = 0;
      let hasIncompatible = false;
      for (const inv of invMatches) {
        if (n.unitFamily && familyOf(inv.unit) === n.unitFamily) {
          haveBase += toBase(inv.quantity, inv.unit);
        } else if (!n.unitFamily) {
          haveBase += inv.quantity;
        } else {
          hasIncompatible = true;
        }
      }
      let remainingBase = n.qtyBase - haveBase;
      // edge case: incompatible units -> list full recipe quantity to avoid under-shopping
      if (hasIncompatible && haveBase === 0) remainingBase = n.qtyBase;

      if (remainingBase > 0.0001) {
        const displayQty = n.unitFamily ? round2(remainingBase / UNIT_FAMILIES[n.unitFamily][n.displayUnit]) : round2(remainingBase);
        items.push({
          key,
          name: n.name,
          quantity: displayQty,
          unit: n.unitFamily ? n.displayUnit : "pcs",
          recipes: Array.from(n.recipeNames),
          category: guessCategory(n.normalized_name, ctx.inventory),
        });
      }
    }

    items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    setList(items);
    setPurchased(new Set());
  };

  const togglePurchased = (key) => {
    setPurchased((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const finalizePurchase = () => {
    const toAdd = list.filter((i) => purchased.has(i.key));
    ctx.addInventoryItems(toAdd.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, category: i.category, source: "manual" })));
    ctx.showToast(`Added ${toAdd.length} item${toAdd.length === 1 ? "" : "s"} to inventory`);
    setList((prev) => prev.filter((i) => !purchased.has(i.key)));
    setPurchased(new Set());
  };

  if (!plan) {
    return (
      <div className="px-5 pt-4">
        <p className="text-sm text-stone-500 mb-4">Plan meals for the next few days and Chefero will figure out what you still need to buy.</p>
        <Field label="How many days?">
          <div className="flex gap-2">
            {[1, 2, 3, 5, 7].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`flex-1 min-h-[44px] rounded-xl text-sm font-medium ${days === d ? "bg-orange-600 text-white" : "bg-white border border-stone-200 text-stone-600"}`}
              >
                {d}
              </button>
            ))}
          </div>
        </Field>
        <PrimaryBtn onClick={startPlanning} className="w-full mt-2">
          <CalendarDays size={16} /> Start planning
        </PrimaryBtn>
      </div>
    );
  }

  if (list) {
    const grouped = list.reduce((acc, item) => {
      (acc[item.category] = acc[item.category] || []).push(item);
      return acc;
    }, {});
    return (
      <div className="px-5 pt-4 pb-28">
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm text-stone-500">{list.length} item{list.length === 1 ? "" : "s"} needed</p>
          <button onClick={() => { setList(null); }} className="text-sm text-orange-600 font-medium flex items-center gap-1">
            <RefreshCw size={13} /> Re-plan
          </button>
        </div>

        {list.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="You're fully stocked" body="Your current inventory covers everything in this meal plan." />
        ) : (
          Object.entries(grouped).map(([cat, items]) => (
            <div key={cat} className="mb-4">
              <h3 className="text-xs font-semibold text-stone-400 uppercase tracking-wide mb-2 px-1">{cat}</h3>
              <div className="space-y-2">
                {items.map((item) => (
                  <div key={item.key} className="bg-white rounded-xl border border-stone-100 p-3 flex items-center gap-3">
                    <button onClick={() => togglePurchased(item.key)} aria-label="Mark purchased">
                      {purchased.has(item.key) ? <CheckSquare size={20} className="text-orange-600" /> : <Square size={20} className="text-stone-300" />}
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium ${purchased.has(item.key) ? "line-through text-stone-400" : "text-stone-900"} capitalize`}>{item.name}</p>
                      <p className="text-xs text-stone-400 truncate">For: {item.recipes.join(", ")}</p>
                    </div>
                    <span className="text-sm text-stone-600 tabular-nums shrink-0">{item.quantity} {item.unit}</span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}

        {purchased.size > 0 && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-5">
            <PrimaryBtn onClick={finalizePurchase} className="w-full shadow-lg">
              <Check size={16} /> Mark {purchased.size} as purchased → add to inventory
            </PrimaryBtn>
          </div>
        )}
      </div>
    );
  }

  const mealsLabel = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
  return (
    <div className="px-5 pt-4 pb-28">
      <p className="text-sm text-stone-500 mb-4">Pick a recipe for each meal, or skip — unplanned slots won't block the list.</p>
      <div className="space-y-4">
        {Object.keys(plan).map((dStr) => {
          const d = parseInt(dStr);
          const date = new Date(Date.now() + d * 86400000);
          return (
            <div key={d} className="bg-white rounded-2xl border border-stone-100 p-3.5">
              <p className="text-sm font-semibold text-stone-800 mb-2.5">{date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</p>
              <div className="space-y-2">
                {["breakfast", "lunch", "dinner"].map((meal) => {
                  const recipeId = plan[d][meal];
                  const recipe = ctx.recipes.find((r) => r.id === recipeId);
                  return (
                    <div key={meal} className="flex items-center gap-2">
                      <span className="text-xs text-stone-400 w-16 shrink-0">{mealsLabel[meal]}</span>
                      <select
                        value={recipeId || ""}
                        onChange={(e) => pickRecipe(d, meal, e.target.value || null)}
                        className={`${inputCls} flex-1 text-sm`}
                      >
                        <option value="">Skip</option>
                        {ctx.recipes.filter((r) => r.meal_type.includes(meal)).map((r) => (
                          <option key={r.id} value={r.id}>{r.title}</option>
                        ))}
                      </select>
                      {!recipe && (
                        <button onClick={() => autoSuggest(d, meal)} className="shrink-0 w-9 h-9 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center" aria-label="Suggest">
                          <Sparkles size={15} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-5">
        <PrimaryBtn onClick={generate} className="w-full shadow-lg">
          <ShoppingCart size={16} /> Generate grocery list
        </PrimaryBtn>
      </div>
    </div>
  );
}

function guessCategory(normalizedName, inventory) {
  const match = inventory.find((i) => i.normalized_name === normalizedName);
  if (match) return match.category;
  // very rough fallback guess
  if (/chicken|beef|pork|fish|shrimp|steak/.test(normalizedName)) return "meat";
  if (/milk|cheese|yogurt|butter|cream/.test(normalizedName)) return "dairy";
  if (/lime|lemon|tomato|onion|garlic|pepper|spinach|lettuce|carrot/.test(normalizedName)) return "produce";
  return "pantry";
}

// =========================================================================
// HISTORY TAB
// =========================================================================

function HistoryTab({ ctx }) {
  const [mealFilter, setMealFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [editEntry, setEditEntry] = useState(null);
  const [showTagMgmt, setShowTagMgmt] = useState(false);

  const filtered = ctx.history
    .filter((h) => (mealFilter === "all" ? true : h.meal_type === mealFilter))
    .filter((h) => (tagFilter ? h.tag_ids.includes(tagFilter) : true))
    .sort((a, b) => new Date(b.cooked_at) - new Date(a.cooked_at));

  return (
    <div className="px-5 pt-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-5 px-5 flex-1">
          {["all", "breakfast", "lunch", "dinner", "snack"].map((m) => (
            <button
              key={m}
              onClick={() => setMealFilter(m)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${
                mealFilter === m ? "bg-orange-600 text-white" : "bg-white border border-stone-200 text-stone-600"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <button onClick={() => setShowTagMgmt(true)} className="shrink-0 ml-2 text-xs font-medium text-stone-500 flex items-center gap-1">
          <TagIcon size={13} /> Tags
        </button>
      </div>

      {ctx.tags.length > 0 && (
        <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1 -mx-5 px-5">
          {ctx.tags.map((t) => (
            <button key={t.id} onClick={() => setTagFilter(tagFilter === t.id ? null : t.id)}>
              <TagChip tag={t} small />
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState icon={History} title="No dishes logged yet" body="Cook something from your recipes, or log a dish manually." />
      ) : (
        <div className="space-y-2.5 mb-24">
          {filtered.map((h) => (
            <HistoryRow key={h.id} entry={h} ctx={ctx} onEdit={() => setEditEntry(h)} />
          ))}
        </div>
      )}

      <button
        onClick={() => setShowLog(true)}
        className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-5 pointer-events-none flex justify-end"
      >
        <div className="pointer-events-auto w-14 h-14 rounded-full bg-orange-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition">
          <Plus size={24} />
        </div>
      </button>

      {showLog && <LogDishModal ctx={ctx} onClose={() => setShowLog(false)} />}
      {editEntry && <LogDishModal ctx={ctx} entry={editEntry} onClose={() => setEditEntry(null)} />}
      {showTagMgmt && <TagManagementModal ctx={ctx} onClose={() => setShowTagMgmt(false)} />}
    </div>
  );
}

function HistoryRow({ entry, ctx, onEdit }) {
  const date = new Date(entry.cooked_at);
  return (
    <button onClick={onEdit} className="w-full text-left bg-white rounded-2xl border border-stone-100 p-3.5 flex gap-3 active:scale-[0.99] transition">
      <div className="w-14 h-14 rounded-xl bg-stone-100 flex items-center justify-center shrink-0">
        <Flame size={18} className="text-stone-300" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium text-stone-900 truncate">{entry.dish_name}</p>
          {entry.rating && (
            <span className="flex items-center gap-0.5 text-xs text-amber-500 shrink-0">
              <Star size={11} fill="currentColor" /> {entry.rating}
            </span>
          )}
        </div>
        <p className="text-xs text-stone-400 capitalize mt-0.5">
          {entry.meal_type} • {date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </p>
        {entry.tag_ids.length > 0 && (
          <div className="flex gap-1 flex-wrap mt-1.5">
            {entry.tag_ids.map((tid) => {
              const t = ctx.tagById(tid);
              return t ? <TagChip key={tid} tag={t} small /> : null;
            })}
          </div>
        )}
      </div>
    </button>
  );
}

function LogDishModal({ ctx, entry, onClose }) {
  const isEdit = !!entry;
  const [form, setForm] = useState(
    entry
      ? { ...entry, cooked_date: entry.cooked_at.slice(0, 10) }
      : { dish_name: "", meal_type: "dinner", cooked_date: new Date().toISOString().slice(0, 10), notes: "", rating: null, recipe_id: null, tag_ids: [] }
  );
  const [tagInput, setTagInput] = useState("");

  const matchingTags = tagInput
    ? ctx.tags.filter((t) => t.normalized_name.includes(normalize(tagInput)) && !form.tag_ids.includes(t.id))
    : [];
  const exactMatch = ctx.tags.find((t) => t.normalized_name === normalize(tagInput));

  const addTag = (tag) => {
    setForm((f) => ({ ...f, tag_ids: [...f.tag_ids, tag.id] }));
    setTagInput("");
  };
  const createAndAddTag = () => {
    if (!tagInput.trim()) return;
    const tag = ctx.ensureTag(tagInput);
    addTag(tag);
  };
  const removeTag = (id) => setForm((f) => ({ ...f, tag_ids: f.tag_ids.filter((t) => t !== id) }));

  const submit = () => {
    if (!form.dish_name.trim()) return;
    const payload = {
      recipe_id: form.recipe_id || null,
      dish_name: form.dish_name,
      meal_type: form.meal_type,
      cooked_at: new Date(form.cooked_date).toISOString(),
      notes: form.notes,
      rating: form.rating,
      photo_url: form.photo_url || null,
      tag_ids: form.tag_ids,
    };
    if (isEdit) {
      ctx.updateHistoryEntry(entry.id, payload);
      ctx.showToast("Entry updated");
    } else {
      ctx.logDish(payload);
      ctx.showToast("Dish logged");
    }
    onClose();
  };

  return (
    <Modal title={isEdit ? "Edit dish" : "Log a dish"} onClose={onClose}>
      <Field label="Dish name">
        <input className={inputCls} value={form.dish_name} onChange={(e) => setForm({ ...form, dish_name: e.target.value })} placeholder="e.g. Sunday roast chicken" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Meal type">
          <select className={inputCls} value={form.meal_type} onChange={(e) => setForm({ ...form, meal_type: e.target.value })}>
            {["breakfast", "lunch", "dinner", "snack"].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Date">
          <input type="date" className={inputCls} value={form.cooked_date} onChange={(e) => setForm({ ...form, cooked_date: e.target.value })} />
        </Field>
      </div>

      <Field label="Rating">
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setForm({ ...form, rating: form.rating === n ? null : n })}>
              <Star size={26} className={n <= (form.rating || 0) ? "text-amber-400" : "text-stone-200"} fill={n <= (form.rating || 0) ? "currentColor" : "none"} />
            </button>
          ))}
        </div>
      </Field>

      <Field label="Photo">
        <label className="flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-dashed border-stone-300 text-stone-400 text-sm cursor-pointer">
          <Camera size={16} /> Take or choose a photo
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={() => ctx.showToast("Photo attached (simulated)")} />
        </label>
      </Field>

      <Field label="Tags">
        <div className="flex flex-wrap gap-1.5 mb-2">
          {form.tag_ids.map((tid) => {
            const t = ctx.tagById(tid);
            return t ? <TagChip key={tid} tag={t} onRemove={() => removeTag(tid)} /> : null;
          })}
        </div>
        <div className="relative">
          <input
            className={inputCls}
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="Type to find or create a tag"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); exactMatch ? addTag(exactMatch) : createAndAddTag(); } }}
          />
          {tagInput && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-stone-200 rounded-xl shadow-lg overflow-hidden">
              {matchingTags.map((t) => (
                <button key={t.id} onClick={() => addTag(t)} className="w-full text-left px-3 py-2 text-sm hover:bg-stone-50 flex items-center gap-2">
                  <TagChip tag={t} small /> <span className="text-stone-400 text-xs">existing</span>
                </button>
              ))}
              {!exactMatch && (
                <button onClick={createAndAddTag} className="w-full text-left px-3 py-2 text-sm hover:bg-stone-50 text-orange-600 flex items-center gap-1.5">
                  <Plus size={13} /> Create "{tagInput.trim()}"
                </button>
              )}
            </div>
          )}
        </div>
      </Field>

      <Field label="Notes">
        <textarea className={`${inputCls} h-20 py-2`} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional notes" />
      </Field>

      <div className="flex gap-2 mt-2">
        {isEdit && (
          <button
            onClick={() => { ctx.deleteHistoryEntry(entry.id); onClose(); ctx.showToast("Entry deleted"); }}
            className="min-h-[44px] px-4 rounded-xl border border-rose-200 text-rose-600 flex items-center"
          >
            <Trash2 size={16} />
          </button>
        )}
        <PrimaryBtn onClick={submit} className="flex-1">{isEdit ? "Save changes" : "Log dish"}</PrimaryBtn>
      </div>
    </Modal>
  );
}

function TagManagementModal({ ctx, onClose }) {
  const [mergeSource, setMergeSource] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameVal, setRenameVal] = useState("");

  const countFor = (tagId) => ctx.history.filter((h) => h.tag_ids.includes(tagId)).length;

  return (
    <Modal title="Manage tags" onClose={onClose}>
      {ctx.tags.length === 0 ? (
        <p className="text-sm text-stone-500">No tags yet — create one from a dish entry.</p>
      ) : (
        <div className="space-y-2">
          {ctx.tags.map((t) => (
            <div key={t.id} className="bg-stone-50 rounded-xl p-3">
              {renamingId === t.id ? (
                <div className="flex gap-2">
                  <input className={`${inputCls} flex-1`} value={renameVal} onChange={(e) => setRenameVal(e.target.value)} autoFocus />
                  <button
                    onClick={() => { ctx.renameTag(t.id, renameVal); setRenamingId(null); ctx.showToast("Tag renamed"); }}
                    className="px-3 rounded-lg bg-orange-600 text-white text-sm font-medium"
                  >
                    Save
                  </button>
                </div>
              ) : mergeSource === t.id ? (
                <div>
                  <p className="text-xs text-stone-500 mb-2">Merge "{t.name}" into:</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {ctx.tags.filter((o) => o.id !== t.id).map((o) => (
                      <button
                        key={o.id}
                        onClick={() => { ctx.mergeTags(t.id, o.id); setMergeSource(null); ctx.showToast(`Merged into "${o.name}"`); }}
                        className="px-2.5 py-1 rounded-full text-xs font-medium border border-stone-200"
                      >
                        {o.name}
                      </button>
                    ))}
                    <button onClick={() => setMergeSource(null)} className="px-2.5 py-1 rounded-full text-xs text-stone-400">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TagChip tag={t} small />
                    <span className="text-xs text-stone-400">{countFor(t.id)} dish{countFor(t.id) === 1 ? "" : "es"}</span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <IconBtn icon={Edit2} label="Rename" onClick={() => { setRenamingId(t.id); setRenameVal(t.name); }} />
                    <IconBtn icon={Merge} label="Merge" onClick={() => setMergeSource(t.id)} />
                    <IconBtn icon={Trash2} label="Delete" danger onClick={() => { ctx.deleteTag(t.id); ctx.showToast("Tag deleted"); }} />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
