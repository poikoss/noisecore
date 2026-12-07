/* Noisecore: interactivity + Supabase data layer.
   Exposes window.NC for the smaller scripts (search, quick view, cart buttons). */
(function () {
  "use strict";

  // ------------------------------------------------------------------ helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "$" + Number(n || 0).toFixed(2);
  const DISCOUNT = { free: 0, pro: 0.1, audiophile: 0.2 };
  const PLAN_LABEL = { free: "Audio Free", pro: "Audio Pro", audiophile: "Audiophile" };

  // ------------------------------------------------------------------ state
  const cfg = window.NOISECORE_CONFIG || {};
  let db = null;
  try {
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
      db = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    }
  } catch (e) {
    console.error("Supabase init failed", e);
  }

  const state = {
    user: null,
    profile: null,
    products: new Map(), // id -> product
    ratings: new Map(), // id -> {avg, count}
    cart: new Map(), // id -> qty
    wishlist: new Set(),
    plan: "free",
    billing: "monthly",
  };

  // Products are first read from the page itself, so everything works even before the DB loads.
  function readProductsFromPage() {
    $$("[data-product]").forEach((el, i) => {
      const id = el.dataset.product;
      const name = $("h3", el).textContent.trim();
      const prices = $$("span", el)
        .map((s) => s.textContent.trim())
        .filter((t) => /^\$\d/.test(t))
        .map((t) => parseFloat(t.slice(1)));
      const img = $("img", el);
      const desc = $("p", el).textContent.replace(/\s+/g, " ").trim();
      const isDeal = !el.classList.contains("product-card");
      const hint = desc + " " + (img ? img.getAttribute("alt") : "");
      const category = /speaker/i.test(hint) ? "Speakers" : /earbud|buds/i.test(hint) ? "Earbuds" : "Headphones";
      state.products.set(id, {
        id,
        name,
        category,
        price: prices[0],
        compare_price: isDeal ? prices[1] : null,
        description: desc,
        image_url: img ? img.getAttribute("src") : "",
        tags: img ? [img.getAttribute("alt") || ""] : [],
        is_deal: isDeal,
        is_new: id === "euterpe",
        sort_order: i + 1,
      });
    });
  }

  // ------------------------------------------------------------------ toast
  let toastTimer;
  function toast(msg, type = "info") {
    let t = $("#nc-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "nc-toast";
      t.setAttribute("role", "status");
      t.className =
        "fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] px-5 py-3 rounded-full shadow-lg text-sm font-medium transition-all duration-300 opacity-0 translate-y-4 pointer-events-none";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.toggle("bg-primary", type !== "error");
    t.classList.toggle("bg-red-600", type === "error");
    t.classList.add("text-white");
    requestAnimationFrame(() => t.classList.remove("opacity-0", "translate-y-4"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("opacity-0", "translate-y-4"), 2800);
  }

  // ------------------------------------------------------------------ modal + drawer
  let lastFocus = null;
  function closeModal() {
    const m = $("#nc-modal");
    if (!m) return;
    m.remove();
    if (m._onClose) m._onClose();
    document.body.style.overflow = "";
    if (lastFocus) lastFocus.focus?.();
  }
  function openModal(innerHtml, { wide = false, onClose } = {}) {
    closeModal();
    closeDrawer();
    lastFocus = document.activeElement;
    const m = document.createElement("div");
    m.id = "nc-modal";
    m.className = "fixed inset-0 z-[60] flex items-start md:items-center justify-center bg-black/50 p-4 overflow-y-auto";
    m.innerHTML = `
      <div class="relative bg-white rounded-lg shadow-xl w-full ${wide ? "max-w-5xl" : "max-w-lg"} my-8" role="dialog" aria-modal="true">
        <button type="button" data-close class="absolute top-3 right-3 w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors z-10" aria-label="Close">
          <i class="ri-close-line"></i>
        </button>
        <div class="nc-modal-body">${innerHtml}</div>
      </div>`;
    m._onClose = onClose;
    m.addEventListener("click", (e) => {
      if (e.target === m || e.target.closest("[data-close]")) closeModal();
    });
    document.body.appendChild(m);
    document.body.style.overflow = "hidden";
    const first = $("input, textarea, button:not([data-close])", m);
    (first || $("[data-close]", m)).focus();
    return $(".nc-modal-body", m);
  }

  function closeDrawer() {
    const d = $("#nc-drawer");
    if (!d) return;
    d.remove();
    document.body.style.overflow = "";
  }
  function openDrawer() {
    closeModal();
    closeDrawer();
    const d = document.createElement("div");
    d.id = "nc-drawer";
    d.className = "fixed inset-0 z-[60] bg-black/50 flex justify-end";
    d.innerHTML = `
      <aside class="bg-white w-full max-w-md h-full shadow-xl flex flex-col" role="dialog" aria-modal="true" aria-label="Your cart">
        <div class="flex items-center justify-between p-6 border-b border-gray-100">
          <h3 class="text-xl font-bold">Your Cart</h3>
          <button type="button" data-close class="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors" aria-label="Close"><i class="ri-close-line"></i></button>
        </div>
        <div class="flex-1 overflow-y-auto p-6" id="nc-cart-items"></div>
        <div class="p-6 border-t border-gray-100" id="nc-cart-footer"></div>
      </aside>`;
    d.addEventListener("click", (e) => {
      if (e.target === d || e.target.closest("[data-close]")) closeDrawer();
    });
    document.body.appendChild(d);
    document.body.style.overflow = "hidden";
    renderCart();
    $("[data-close]", d).focus();
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal();
      closeDrawer();
    }
  });

  // shared button styles (copied from the existing design)
  const BTN_PRIMARY =
    "bg-primary text-white px-6 py-3 rounded-button font-medium hover:bg-primary/90 transition-colors whitespace-nowrap disabled:opacity-50";
  const BTN_OUTLINE =
    "bg-white border border-gray-300 text-gray-700 px-6 py-3 rounded-button font-medium hover:bg-gray-50 transition-colors whitespace-nowrap";
  const INPUT =
    "w-full px-4 py-3 rounded-button border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary/20 text-sm";

  function needDb() {
    if (db) return true;
    toast("Database is not connected yet", "error");
    return false;
  }
  function needLogin(reason) {
    if (!needDb()) return false;
    if (state.user) return true;
    openAuth("login", reason);
    return false;
  }

  // ------------------------------------------------------------------ stars
  function starsHtml(avg) {
    let out = "";
    for (let i = 1; i <= 5; i++) {
      out += `<i class="${avg >= i ? "ri-star-fill" : avg >= i - 0.5 ? "ri-star-half-fill" : "ri-star-line"}"></i>`;
    }
    return out;
  }
  function paintCardRatings() {
    if (!db) return; // keep the original design values until real data exists
    $$(".product-card[data-product]").forEach((card) => {
      const r = state.ratings.get(card.dataset.product) || { avg: 0, count: 0 };
      const stars = $(".text-yellow-400", card);
      const count = $(".text-gray-500.text-sm.ml-1", card);
      if (stars) stars.innerHTML = starsHtml(r.avg);
      if (count) count.textContent = `(${r.count})`;
    });
  }

  // ------------------------------------------------------------------ wishlist hearts on cards
  function heartBtn(id, extra = "") {
    const on = state.wishlist.has(id);
    return `<button type="button" data-wish="${esc(id)}" data-extra="${esc(extra)}" aria-label="${on ? "Remove from" : "Add to"} wishlist" aria-pressed="${on}"
      class="w-10 h-10 flex items-center justify-center rounded-full bg-white/90 text-primary hover:bg-white shadow transition-colors ${extra}">
      <i class="${on ? "ri-heart-fill text-red-500" : "ri-heart-line"}"></i></button>`;
  }
  function paintHearts() {
    $$("[data-product]").forEach((el) => {
      const holder = $(".relative", el) || $("img", el)?.parentElement;
      if (!holder) return;
      holder.classList.add("relative");
      let slot = $(".nc-heart-slot", holder);
      if (!slot) {
        slot = document.createElement("div");
        slot.className = "nc-heart-slot absolute top-3 right-3 z-10";
        holder.appendChild(slot);
      }
      slot.innerHTML = heartBtn(el.dataset.product);
    });
    $$("#nc-modal [data-wish]").forEach((b) => (b.outerHTML = heartBtn(b.dataset.wish, b.dataset.extra || "")));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-wish]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(b.dataset.wish);
  });

  async function toggleWishlist(id) {
    if (!needLogin("Sign in to save products to your wishlist.")) return;
    const p = state.products.get(id);
    if (state.wishlist.has(id)) {
      const { error } = await db.from("wishlist").delete().eq("user_id", state.user.id).eq("product_id", id);
      if (error) return toast(error.message, "error");
      state.wishlist.delete(id);
      toast(`${p.name} removed from wishlist`);
    } else {
      const { error } = await db.from("wishlist").insert({ product_id: id });
      if (error) return toast(error.message, "error");
      state.wishlist.add(id);
      toast(`${p.name} added to wishlist`);
    }
    paintHearts();
  }

  // ------------------------------------------------------------------ cart
  const LS_CART = "noisecore_cart";
  function loadLocalCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_CART) || "{}");
      return new Map(Object.entries(raw).filter(([id, q]) => q > 0));
    } catch {
      return new Map();
    }
  }
  function saveLocalCart() {
    localStorage.setItem(LS_CART, JSON.stringify(Object.fromEntries(state.cart)));
  }
  function cartCount() {
    let n = 0;
    state.cart.forEach((q) => (n += q));
    return n;
  }
  function paintCartBadge() {
    const b = $("#cartCount");
    if (!b) return;
    const n = cartCount();
    b.textContent = n > 99 ? "99+" : n;
    b.style.display = n ? "" : "none";
  }

  // DB writes are queued so rapid clicks are saved in order, and each write sends
  // the latest quantity at the moment it runs (last click always wins).
  let cartSync = Promise.resolve();
  function syncCartItem(id) {
    cartSync = cartSync.then(async () => {
      if (!state.user || !db) return;
      const qty = state.cart.get(id) || 0;
      const res = qty
        ? await db.from("cart_items").upsert({ user_id: state.user.id, product_id: id, quantity: qty, updated_at: new Date().toISOString() })
        : await db.from("cart_items").delete().eq("user_id", state.user.id).eq("product_id", id);
      if (res.error) {
        toast(res.error.message, "error");
        await reloadCartFromDb();
      }
    });
    return cartSync;
  }
  async function reloadCartFromDb() {
    const { data, error } = await db.from("cart_items").select("product_id,quantity");
    if (error) return;
    state.cart = new Map(data.map((r) => [r.product_id, r.quantity]));
    paintCartBadge();
    renderCart();
  }

  async function setQty(id, qty) {
    qty = Math.max(0, Math.min(99, qty));
    if (qty) state.cart.set(id, qty);
    else state.cart.delete(id);
    paintCartBadge();
    renderCart();
    if (state.user && db) await syncCartItem(id);
    else saveLocalCart();
  }

  async function addToCart(id, qty = 1) {
    const p = state.products.get(id);
    if (!p) return;
    await setQty(id, (state.cart.get(id) || 0) + qty);
    toast(`${p.name} added to cart!`);
  }

  function cartTotals() {
    let subtotal = 0;
    state.cart.forEach((q, id) => (subtotal += (state.products.get(id)?.price || 0) * q));
    const pct = state.user ? DISCOUNT[state.plan] || 0 : 0;
    const discount = Math.round(subtotal * pct * 100) / 100;
    return { subtotal, pct, discount, total: subtotal - discount };
  }

  function renderCart() {
    const list = $("#nc-cart-items");
    const foot = $("#nc-cart-footer");
    if (!list) return;
    if (!state.cart.size) {
      list.innerHTML = `<div class="text-center text-gray-500 py-16">
        <div class="text-4xl mb-4"><i class="ri-shopping-cart-line"></i></div>
        <p class="mb-6">Your cart is empty.</p>
        <button type="button" class="${BTN_PRIMARY}" data-go="products">Explore Products</button></div>`;
      foot.innerHTML = "";
      return;
    }
    list.innerHTML = [...state.cart]
      .map(([id, q]) => {
        const p = state.products.get(id);
        if (!p) return "";
        return `<div class="flex gap-4 mb-6">
          <img src="${esc(p.image_url)}" alt="${esc(p.name)}" class="w-20 h-20 rounded-lg object-cover object-top bg-gray-100">
          <div class="flex-1 min-w-0">
            <div class="flex justify-between gap-2"><h4 class="font-semibold truncate">${esc(p.name)}</h4>
              <button type="button" data-remove="${esc(id)}" class="text-gray-400 hover:text-primary" aria-label="Remove ${esc(p.name)}"><i class="ri-delete-bin-line"></i></button></div>
            <div class="text-sm text-gray-500 mb-2">${esc(p.category)} · ${money(p.price)}</div>
            <div class="flex items-center justify-between">
              <div class="flex items-center border border-gray-300 rounded-button">
                <button type="button" data-dec="${esc(id)}" class="w-8 h-8 flex items-center justify-center hover:bg-gray-50" aria-label="Decrease"><i class="ri-subtract-line"></i></button>
                <span class="w-8 text-center text-sm font-medium" aria-live="polite">${q}</span>
                <button type="button" data-inc="${esc(id)}" class="w-8 h-8 flex items-center justify-center hover:bg-gray-50" aria-label="Increase"><i class="ri-add-line"></i></button>
              </div>
              <span class="font-bold">${money(p.price * q)}</span>
            </div>
          </div></div>`;
      })
      .join("");
    const t = cartTotals();
    foot.innerHTML = `
      <div class="flex justify-between text-gray-600 mb-2"><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
      ${t.pct ? `<div class="flex justify-between text-green-600 mb-2"><span>${PLAN_LABEL[state.plan]} discount (${t.pct * 100}%)</span><span>-${money(t.discount)}</span></div>` : ""}
      <div class="flex justify-between text-lg font-bold mb-4"><span>Total</span><span>${money(t.total)}</span></div>
      <button type="button" id="nc-checkout" class="w-full ${BTN_PRIMARY}">${state.user ? "Checkout" : "Sign in to Checkout"}</button>
      <p class="text-center text-xs text-gray-500 mt-3">Demo store: no real payment is taken.</p>`;
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-inc],[data-dec],[data-remove],#nc-checkout,[data-go]");
    if (!t) return;
    if (t.dataset.inc) setQty(t.dataset.inc, (state.cart.get(t.dataset.inc) || 0) + 1);
    else if (t.dataset.dec) setQty(t.dataset.dec, (state.cart.get(t.dataset.dec) || 0) - 1);
    else if (t.dataset.remove) setQty(t.dataset.remove, 0);
    else if (t.id === "nc-checkout") checkout();
    else if (t.dataset.go) {
      closeModal();
      closeDrawer();
      scrollToSection(t.dataset.go);
    }
  });

  async function checkout() {
    if (!needLogin("Sign in to complete your order.")) return;
    const btn = $("#nc-checkout");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Placing order…";
    }
    await cartSync; // make sure every cart change has reached the server first
    const { data, error } = await db.rpc("place_order");
    if (error) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Checkout";
      }
      return toast(error.message, "error");
    }
    state.cart.clear();
    paintCartBadge();
    openModal(`<div class="p-8 text-center">
      <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-primary text-white flex items-center justify-center text-3xl"><i class="ri-check-line"></i></div>
      <h3 class="text-2xl font-bold mb-2">Order confirmed!</h3>
      <p class="text-gray-600 mb-6">Order #${esc(data)} is saved to your account.</p>
      <div class="flex gap-3 justify-center"><button type="button" class="${BTN_OUTLINE}" data-close>Keep Shopping</button>
      <button type="button" class="${BTN_PRIMARY}" data-account-tab="orders">View Orders</button></div></div>`);
  }

  // ------------------------------------------------------------------ quick view + reviews
  async function openQuickView(id) {
    const p = state.products.get(id);
    if (!p) return;
    const r = state.ratings.get(id) || { avg: 0, count: 0 };
    const body = openModal(
      `<div class="flex flex-col md:flex-row">
        <div class="md:w-1/2 relative">
          <img src="${esc(p.image_url)}" alt="${esc(p.name)}" class="w-full h-72 md:h-full object-cover object-top rounded-t-lg md:rounded-l-lg md:rounded-tr-none">
        </div>
        <div class="md:w-1/2 p-8">
          <div class="text-sm text-gray-500 mb-1">${esc(p.category)}${p.is_new ? " · New Release" : ""}</div>
          <h3 class="text-2xl font-bold mb-2 pr-10">${esc(p.name)}</h3>
          <div class="flex items-center mb-4"><div class="flex text-yellow-400">${starsHtml(r.avg)}</div>
            <span class="text-gray-500 text-sm ml-1">${r.count ? `${r.avg.toFixed(1)} · ${r.count} review${r.count > 1 ? "s" : ""}` : "No reviews yet"}</span></div>
          <div class="flex items-center mb-4"><span class="text-2xl font-bold">${money(p.price)}</span>
            ${p.compare_price ? `<span class="ml-3 text-lg text-gray-500 line-through">${money(p.compare_price)}</span>
            <span class="ml-3 text-green-500 font-medium">${Math.round((1 - p.price / p.compare_price) * 100)}% OFF</span>` : ""}</div>
          <p class="text-gray-600 text-sm mb-6">${esc(p.description)}</p>
          <div class="flex items-center gap-3 mb-8">
            <button type="button" class="flex-1 ${BTN_PRIMARY}" data-add="${esc(id)}"><i class="ri-shopping-cart-line mr-2"></i>Add to Cart</button>
            ${heartBtn(id, "static border border-gray-300")}
          </div>
          <h4 class="text-lg font-bold mb-4">Reviews</h4>
          <div id="nc-review-form"></div>
          <div id="nc-reviews" class="space-y-4 max-h-64 overflow-y-auto pr-1"><p class="text-sm text-gray-500">Loading…</p></div>
        </div></div>`,
      { wide: true }
    );
    await renderReviews(id, body);
  }

  async function renderReviews(id, body) {
    const list = $("#nc-reviews", body);
    const formSlot = $("#nc-review-form", body);
    if (!db) {
      list.innerHTML = `<p class="text-sm text-gray-500">Reviews will appear once the database is connected.</p>`;
      return;
    }
    const { data, error } = await db
      .from("reviews")
      .select("id,user_id,author_name,rating,comment,created_at")
      .eq("product_id", id)
      .order("created_at", { ascending: false });
    if (error) {
      list.innerHTML = `<p class="text-sm text-red-600">${esc(error.message)}</p>`;
      return;
    }
    const mine = state.user ? data.find((r) => r.user_id === state.user.id) : null;
    list.innerHTML = data.length
      ? data
          .map(
            (r) => `<div class="border-b border-gray-100 pb-4">
          <div class="flex items-center justify-between"><span class="font-medium text-sm">${esc(r.author_name)}${mine && r.id === mine.id ? " (you)" : ""}</span>
          <span class="text-xs text-gray-500">${new Date(r.created_at).toLocaleDateString()}</span></div>
          <div class="flex text-yellow-400 text-sm my-1">${starsHtml(r.rating)}</div>
          ${r.comment ? `<p class="text-sm text-gray-600">${esc(r.comment)}</p>` : ""}</div>`
          )
          .join("")
      : `<p class="text-sm text-gray-500">Be the first to review this product.</p>`;

    if (!state.user) {
      formSlot.innerHTML = `<button type="button" class="text-sm font-medium text-primary underline mb-4" data-open-auth>Sign in to write a review</button>`;
      return;
    }
    let rating = mine ? mine.rating : 0;
    formSlot.innerHTML = `<form class="mb-6 space-y-3" novalidate>
      <div class="flex items-center gap-1 text-2xl text-yellow-400" role="radiogroup" aria-label="Your rating">
        ${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-star="${i}" role="radio" aria-label="${i} star${i > 1 ? "s" : ""}"><i class="ri-star-line"></i></button>`).join("")}
      </div>
      <textarea name="comment" rows="3" maxlength="1000" placeholder="What did you think?" class="${INPUT}">${esc(mine?.comment || "")}</textarea>
      <div class="flex gap-3"><button type="submit" class="${BTN_PRIMARY}">${mine ? "Update Review" : "Post Review"}</button>
      ${mine ? `<button type="button" data-del-review class="${BTN_OUTLINE}">Delete</button>` : ""}</div></form>`;
    const form = $("form", formSlot);
    const paintStars = () =>
      $$("[data-star]", form).forEach((b) => {
        const on = +b.dataset.star <= rating;
        b.innerHTML = `<i class="${on ? "ri-star-fill" : "ri-star-line"}"></i>`;
        b.setAttribute("aria-checked", +b.dataset.star === rating);
      });
    paintStars();
    form.addEventListener("click", async (e) => {
      const s = e.target.closest("[data-star]");
      if (s) {
        rating = +s.dataset.star;
        paintStars();
      }
      if (e.target.closest("[data-del-review]")) {
        const { error } = await db.from("reviews").delete().eq("id", mine.id);
        if (error) return toast(error.message, "error");
        toast("Review deleted");
        await loadRatings();
        renderReviews(id, body);
      }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!rating) return toast("Pick a star rating first", "error");
      const row = {
        product_id: id,
        rating,
        comment: form.comment.value.trim(),
        author_name: state.profile?.display_name || state.user.email.split("@")[0],
      };
      const { error } = mine
        ? await db.from("reviews").update(row).eq("id", mine.id)
        : await db.from("reviews").insert(row);
      if (error) return toast(error.message, "error");
      toast(mine ? "Review updated" : "Thanks for your review!");
      await loadRatings();
      renderReviews(id, body);
    });
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-add]");
    if (a) addToCart(a.dataset.add);
    const q = e.target.closest("[data-quick]");
    if (q) openQuickView(q.dataset.quick);
    if (e.target.closest("[data-open-auth]")) openAuth("login");
    const t = e.target.closest("[data-account-tab]");
    if (t && !t.closest("#nc-account")) openAccount(t.dataset.accountTab);
  });

  // ------------------------------------------------------------------ catalog (View All Products / Deals / footer categories)
  function openCatalog(filter = "All") {
    const filters = ["All", "Headphones", "Earbuds", "Speakers", "Accessories", "New Releases", "Deals"];
    const body = openModal(
      `<div class="p-8">
        <h3 class="text-3xl font-bold text-center mb-6">All Products</h3>
        <div class="flex flex-wrap justify-center gap-2 mb-8" role="tablist">
          ${filters.map((f) => `<button type="button" role="tab" data-filter="${f}" class="px-4 py-2 text-sm rounded-full transition-colors whitespace-nowrap">${f}</button>`).join("")}
        </div>
        <div id="nc-catalog" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"></div></div>`,
      { wide: true }
    );
    const paint = (f) => {
      $$("[data-filter]", body).forEach((b) => {
        const on = b.dataset.filter === f;
        b.className = `px-4 py-2 text-sm rounded-full transition-colors whitespace-nowrap ${on ? "bg-primary text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-700"}`;
        b.setAttribute("aria-selected", on);
      });
      const items = [...state.products.values()]
        .filter((p) =>
          f === "All" ? true : f === "Deals" ? p.is_deal : f === "New Releases" ? p.is_new : p.category === f
        )
        .sort((a, b) => a.sort_order - b.sort_order);
      $("#nc-catalog", body).innerHTML = items.length
        ? items
            .map((p) => {
              const r = state.ratings.get(p.id) || { avg: 0, count: 0 };
              return `<div class="bg-white rounded-lg shadow-md overflow-hidden border border-gray-100">
            <div class="relative"><img src="${esc(p.image_url)}" alt="${esc(p.name)}" class="w-full h-48 object-cover object-top">
              <div class="absolute top-3 right-3">${heartBtn(p.id)}</div>
              ${p.is_deal ? `<span class="absolute top-3 left-3 bg-red-500 text-white text-xs font-bold px-2 py-1 rounded">${Math.round((1 - p.price / p.compare_price) * 100)}% OFF</span>` : ""}</div>
            <div class="p-4"><div class="flex justify-between items-start mb-2"><h4 class="font-semibold">${esc(p.name)}</h4><span class="font-bold">${money(p.price)}</span></div>
              <div class="flex items-center text-sm mb-4"><div class="flex text-yellow-400">${starsHtml(r.avg)}</div><span class="text-gray-500 ml-1">(${r.count})</span></div>
              <div class="flex gap-2"><button type="button" class="flex-1 ${BTN_OUTLINE} !px-3 !py-2 text-sm" data-quick="${esc(p.id)}">Quick View</button>
              <button type="button" class="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-primary hover:bg-gray-200 transition-colors" data-add="${esc(p.id)}" aria-label="Add ${esc(p.name)} to cart"><i class="ri-shopping-cart-line"></i></button></div></div></div>`;
            })
            .join("")
        : `<p class="col-span-full text-center text-gray-500 py-12">No ${esc(f.toLowerCase())} available yet. Stay tuned!</p>`;
    };
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-filter]");
      if (b) paint(b.dataset.filter);
    });
    paint(filter);
  }

  // ------------------------------------------------------------------ auth
  function openAuth(mode = "login", reason = "") {
    if (!needDb()) return;
    const isLogin = mode === "login";
    const body = openModal(`<div class="p-8">
      <h3 class="text-2xl font-bold mb-2">${isLogin ? "Welcome back" : "Create your account"}</h3>
      <p class="text-gray-600 text-sm mb-6">${esc(reason || (isLogin ? "Sign in to sync your cart, wishlist and orders." : "Join Noisecore to save your cart, wishlist, reviews and membership."))}</p>
      <form class="space-y-4" novalidate>
        ${isLogin ? "" : `<input name="name" type="text" maxlength="60" required placeholder="Display name" autocomplete="nickname" class="${INPUT}">`}
        <input name="email" type="email" required placeholder="Email address" autocomplete="email" class="${INPUT}">
        <input name="password" type="password" required minlength="6" placeholder="Password${isLogin ? "" : " (min. 6 characters)"}" autocomplete="${isLogin ? "current-password" : "new-password"}" class="${INPUT}">
        <p class="text-sm text-red-600 hidden" data-err></p>
        <button type="submit" class="w-full ${BTN_PRIMARY}">${isLogin ? "Sign In" : "Create Account"}</button>
      </form>
      <div class="flex justify-between text-sm mt-4">
        <button type="button" class="text-primary underline" data-switch>${isLogin ? "Create an account" : "I already have an account"}</button>
        ${isLogin ? `<button type="button" class="text-gray-500 hover:text-primary" data-forgot>Forgot password?</button>` : ""}
      </div></div>`);
    const form = $("form", body);
    const err = $("[data-err]", body);
    const showErr = (m) => {
      err.textContent = m;
      err.classList.remove("hidden");
    };
    $("[data-switch]", body).addEventListener("click", () => openAuth(isLogin ? "register" : "login", reason));
    $("[data-forgot]", body)?.addEventListener("click", async () => {
      const email = form.email.value.trim();
      if (!email) return showErr("Type your email first, then press “Forgot password?”.");
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
      if (error) return showErr(error.message);
      toast("Password reset link sent. Check your email.");
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.classList.add("hidden");
      const email = form.email.value.trim();
      const password = form.password.value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showErr("Enter a valid email address.");
      if (password.length < 6) return showErr("Password must be at least 6 characters.");
      const btn = $("button[type=submit]", form);
      btn.disabled = true;
      if (isLogin) {
        const { error } = await db.auth.signInWithPassword({ email, password });
        btn.disabled = false;
        if (error) return showErr(error.message);
        closeModal();
        toast("Signed in. Welcome back!");
      } else {
        const name = form.name.value.trim();
        if (!name) {
          btn.disabled = false;
          return showErr("Enter a display name.");
        }
        const { data, error } = await db.auth.signUp({ email, password, options: { data: { display_name: name }, emailRedirectTo: location.href.split("#")[0] } });
        btn.disabled = false;
        if (error) return showErr(error.message);
        if (!data.session) {
          openModal(`<div class="p-8 text-center"><div class="text-4xl mb-4"><i class="ri-mail-check-line"></i></div>
            <h3 class="text-2xl font-bold mb-2">Check your email</h3><p class="text-gray-600">We sent a confirmation link to <b>${esc(email)}</b>. Open it, then sign in.</p></div>`);
        } else {
          closeModal();
          toast(`Welcome to Noisecore, ${name}!`);
        }
      }
    });
  }

  function openNewPassword() {
    const body = openModal(`<div class="p-8"><h3 class="text-2xl font-bold mb-4">Set a new password</h3>
      <form class="space-y-4"><input name="password" type="password" minlength="6" required placeholder="New password" autocomplete="new-password" class="${INPUT}">
      <button type="submit" class="w-full ${BTN_PRIMARY}">Save Password</button></form></div>`);
    $("form", body).addEventListener("submit", async (e) => {
      e.preventDefault();
      const { error } = await db.auth.updateUser({ password: e.target.password.value });
      if (error) return toast(error.message, "error");
      closeModal();
      toast("Password updated");
    });
  }

  // ------------------------------------------------------------------ account
  async function openAccount(tab = "profile") {
    if (!state.user) return openAuth("login");
    const tabs = { profile: "Profile", orders: "Orders", wishlist: "Wishlist" };
    const body = openModal(`<div class="p-8" id="nc-account">
      <h3 class="text-2xl font-bold mb-1 pr-10">Hi, ${esc(state.profile?.display_name || state.user.email)}</h3>
      <p class="text-sm text-gray-500 mb-6">${esc(state.user.email)} · ${PLAN_LABEL[state.plan]} member</p>
      <div class="flex gap-2 mb-6" role="tablist">${Object.entries(tabs)
        .map(([k, v]) => `<button type="button" role="tab" data-account-tab="${k}" class="px-4 py-2 text-sm rounded-full whitespace-nowrap">${v}</button>`)
        .join("")}</div>
      <div id="nc-account-panel"></div></div>`);
    const panel = $("#nc-account-panel", body);
    const show = async (t) => {
      $$("[data-account-tab]", body).forEach((b) => {
        const on = b.dataset.accountTab === t;
        b.className = `px-4 py-2 text-sm rounded-full whitespace-nowrap transition-colors ${on ? "bg-primary text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-700"}`;
        b.setAttribute("aria-selected", on);
      });
      if (t === "profile") {
        panel.innerHTML = `<form class="space-y-4"><label class="block text-sm font-medium">Display name
          <input name="name" maxlength="60" value="${esc(state.profile?.display_name || "")}" class="${INPUT} mt-1"></label>
          <div class="flex gap-3"><button type="submit" class="${BTN_PRIMARY}">Save</button>
          <button type="button" data-signout class="${BTN_OUTLINE}">Sign Out</button></div></form>`;
        $("form", panel).addEventListener("submit", async (e) => {
          e.preventDefault();
          const display_name = e.target.name.value.trim();
          if (!display_name) return toast("Name can't be empty", "error");
          const { error } = await db.from("profiles").update({ display_name }).eq("id", state.user.id);
          if (error) return toast(error.message, "error");
          state.profile = { ...state.profile, display_name };
          toast("Profile saved");
          openAccount("profile");
        });
        $("[data-signout]", panel).addEventListener("click", async () => {
          await db.auth.signOut();
          closeModal();
          toast("Signed out");
        });
      } else if (t === "orders") {
        panel.innerHTML = `<p class="text-sm text-gray-500">Loading…</p>`;
        const { data, error } = await db
          .from("orders")
          .select("id,total,discount,status,created_at,order_items(product_name,unit_price,quantity)")
          .order("created_at", { ascending: false });
        if (error) return (panel.innerHTML = `<p class="text-sm text-red-600">${esc(error.message)}</p>`);
        panel.innerHTML = data.length
          ? `<div class="space-y-4 max-h-96 overflow-y-auto">${data
              .map(
                (o) => `<div class="border border-gray-200 rounded-lg p-4">
              <div class="flex justify-between mb-2"><span class="font-semibold">Order #${o.id}</span><span class="text-sm text-gray-500">${new Date(o.created_at).toLocaleString()}</span></div>
              ${o.order_items.map((i) => `<div class="flex justify-between text-sm text-gray-600"><span>${i.quantity} × ${esc(i.product_name)}</span><span>${money(i.unit_price * i.quantity)}</span></div>`).join("")}
              ${Number(o.discount) ? `<div class="flex justify-between text-sm text-green-600 mt-1"><span>Member discount</span><span>-${money(o.discount)}</span></div>` : ""}
              <div class="flex justify-between font-bold mt-2 pt-2 border-t border-gray-100"><span class="capitalize">${esc(o.status)}</span><span>${money(o.total)}</span></div></div>`
              )
              .join("")}</div>`
          : `<p class="text-gray-500 text-sm">No orders yet.</p>`;
      } else {
        const items = [...state.wishlist].map((id) => state.products.get(id)).filter(Boolean);
        panel.innerHTML = items.length
          ? `<div class="space-y-4">${items
              .map(
                (p) => `<div class="flex items-center gap-4"><img src="${esc(p.image_url)}" alt="" class="w-16 h-16 rounded-lg object-cover object-top">
              <div class="flex-1"><div class="font-semibold">${esc(p.name)}</div><div class="text-sm text-gray-500">${money(p.price)}</div></div>
              <button type="button" class="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-primary hover:bg-gray-200" data-add="${esc(p.id)}" aria-label="Add to cart"><i class="ri-shopping-cart-line"></i></button>
              <button type="button" class="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-red-500 hover:bg-gray-200" data-unwish="${esc(p.id)}" aria-label="Remove"><i class="ri-heart-fill"></i></button></div>`
              )
              .join("")}</div>`
          : `<p class="text-gray-500 text-sm">Your wishlist is empty. Tap the ♥ on any product.</p>`;
        $$("[data-unwish]", panel).forEach((b) =>
          b.addEventListener("click", async () => {
            await toggleWishlist(b.dataset.unwish);
            show("wishlist");
          })
        );
      }
    };
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-account-tab]");
      if (b) show(b.dataset.accountTab);
    });
    show(tab);
  }

  // ------------------------------------------------------------------ membership
  const membershipButtons = () => {
    const cards = $$(".membership-card");
    return { free: $("button", cards[0]), pro: $("button", cards[1]), audiophile: $("button", cards[2]) };
  };
  const DEFAULT_LABEL = { free: "You are now!", pro: "Join Pro", audiophile: "Join Audiophile" };
  function paintMembership() {
    const btns = membershipButtons();
    Object.entries(btns).forEach(([plan, b]) => {
      if (!b) return;
      if (!state.user) b.textContent = DEFAULT_LABEL[plan];
      else if (plan === state.plan) b.textContent = "You are now!";
      else b.textContent = plan === "free" ? "Switch to Free" : DEFAULT_LABEL[plan];
    });
    if (state.user && state.plan !== "free") {
      const t = $(state.plan === "pro" ? "#pro-billing-toggle" : "#audiophile-billing-toggle");
      if (t && t.checked !== (state.billing === "annual")) {
        t.checked = state.billing === "annual";
        t.dispatchEvent(new Event("change"));
      }
    }
  }
  async function choosePlan(plan) {
    if (plan === "free" && !state.user) return toast("Everyone starts on Audio Free. Sign in to upgrade any time.");
    if (!needLogin(`Sign in to join ${PLAN_LABEL[plan]}.`)) return;
    if (plan === state.plan) return toast(`You're already on ${PLAN_LABEL[plan]}`);
    const toggle = plan === "pro" ? $("#pro-billing-toggle") : plan === "audiophile" ? $("#audiophile-billing-toggle") : null;
    const billing = toggle && toggle.checked ? "annual" : "monthly";
    const { error } = await db.from("memberships").upsert({ user_id: state.user.id, plan, billing, updated_at: new Date().toISOString() });
    if (error) return toast(error.message, "error");
    state.plan = plan;
    state.billing = billing;
    paintMembership();
    renderCart();
    toast(plan === "free" ? "Switched to Audio Free" : `Welcome to ${PLAN_LABEL[plan]} (${billing})! Your discount is now active.`);
  }

  // ------------------------------------------------------------------ newsletter + contact
  function wireNewsletter() {
    const form = $("#newsletterForm");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a valid email address", "error");
      if (!needDb()) return;
      const btn = $("button[type=submit]", form);
      btn.disabled = true;
      const { error } = await db.from("newsletter_subscribers").insert({ email: email.toLowerCase() });
      btn.disabled = false;
      if (error && error.code !== "23505") return toast(error.message, "error");
      form.reset();
      toast(error ? "You're already in the Harmonia!" : "Subscribed! Welcome to the Harmonia.");
    });
  }

  function openContact() {
    const body = openModal(`<div class="p-8"><h3 class="text-2xl font-bold mb-2">Contact Us</h3>
      <p class="text-gray-600 text-sm mb-6">Questions about an order or a product? We usually reply within 1–2 business days.</p>
      <form class="space-y-4" novalidate>
        <input name="name" required maxlength="100" placeholder="Your name" autocomplete="name" value="${esc(state.profile?.display_name || "")}" class="${INPUT}">
        <input name="email" type="email" required placeholder="Your email address" autocomplete="email" value="${esc(state.user?.email || "")}" class="${INPUT}">
        <textarea name="message" required maxlength="2000" rows="5" placeholder="How can we help?" class="${INPUT}"></textarea>
        <button type="submit" class="w-full ${BTN_PRIMARY}">Send Message</button></form></div>`);
    $("form", body).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const row = { name: f.name.value.trim(), email: f.email.value.trim(), message: f.message.value.trim() };
      if (!row.name || !row.message) return toast("Please fill in your name and message", "error");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return toast("Enter a valid email address", "error");
      if (!needDb()) return;
      const { error } = await db.from("contact_messages").insert(row);
      if (error) return toast(error.message, "error");
      closeModal();
      toast("Message sent. Thank you!");
    });
  }

  // ------------------------------------------------------------------ info pages
  const INFO = {
    FAQs: [
      ["How long does shipping take?", "Orders ship within 1–2 business days. Delivery usually takes 3–7 business days."],
      ["Do member discounts apply automatically?", "Yes. Audio Pro members get 10% off and Audiophile members get 20% off, applied at checkout."],
      ["Can I change my membership?", "Any time, from the Membership section. Your new plan applies right away."],
      ["Is this a real store?", "Noisecore is a demo store. Checkout creates an order in your account, but no payment is taken."],
    ],
    Warranty: [["2-year warranty", "Every Noisecore product is covered for 2 years against manufacturing defects. Audiophile members get an extended 3-year warranty."], ["How to claim", "Contact us with your order number and a short description of the issue."]],
    Shipping: [["Rates", "Free standard shipping on orders over $100. Express shipping is available at checkout."], ["Tracking", "You'll receive a tracking link by email as soon as your order ships."]],
    Returns: [["30-day returns", "Not in love with it? Return any product within 30 days in its original packaging for a full refund."], ["Start a return", "Contact us with your order number and we'll send a return label."]],
    "About Us": [["Our story", "Noisecore builds premium audio inspired by the muses and gods of Greek myth: Orpheus, Apollo, Hermes and Euterpe. Our mission is simple: let you hear only what matters."]],
    Careers: [["Join the band", "We don't have open positions right now. Send us a message through Contact Us and we'll keep you in mind."]],
    Press: [["Press enquiries", "For interviews, review units and media assets, reach out through Contact Us."]],
    "Privacy Policy": [
      ["What we store", "Your email and display name (account), cart, wishlist, reviews, membership plan and order history. Newsletter and contact forms store the email and message you send."],
      ["How it's protected", "Data is stored in Supabase with Row Level Security: only you can read or change your own cart, wishlist, orders and membership. Passwords are handled by Supabase Auth and are never stored by us."],
      ["Your choices", "You can delete your reviews and wishlist items at any time, and unsubscribe from the newsletter by contacting us."],
    ],
    "Terms of Service": [["Demo store", "Noisecore is a demonstration website. Orders and memberships are simulated and no payment is processed."], ["Reviews", "Keep reviews honest and respectful. We may remove content that is abusive or spam."]],
  };
  function openInfo(title) {
    const items = INFO[title];
    if (!items) return;
    openModal(`<div class="p-8"><h3 class="text-2xl font-bold mb-6 pr-10">${esc(title)}</h3>
      <div class="space-y-5">${items.map(([h, p]) => `<div><h4 class="font-semibold mb-1">${esc(h)}</h4><p class="text-gray-600 text-sm">${esc(p)}</p></div>`).join("")}</div>
      ${title === "FAQs" || title === "Warranty" || title === "Returns" ? `<button type="button" class="mt-8 ${BTN_PRIMARY}" data-contact>Contact Us</button>` : ""}</div>`);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-contact]")) openContact();
  });

  // ------------------------------------------------------------------ technology + interactive ANC demo
  function openTechnology() {
    openModal(`<div class="p-8"><h3 class="text-2xl font-bold mb-2 pr-10">Polyhymnia ANC Technology</h3>
      <p class="text-gray-600 text-sm mb-6">How Noisecore removes the world and keeps the music.</p>
      <div class="space-y-5">
        ${[
          ["ri-mic-line", "Listen", "Six microphones sample the noise around you 50,000 times per second."],
          ["ri-equalizer-line", "Invert", "Our chip creates the exact opposite sound wave of that noise."],
          ["ri-sound-module-line", "Cancel", "Both waves meet and cancel out, so only your music remains."],
        ]
          .map(([i, h, p]) => `<div class="flex gap-4"><div class="w-10 h-10 shrink-0 flex items-center justify-center rounded-full bg-gray-100 text-primary"><i class="${i}"></i></div>
          <div><h4 class="font-semibold">${h}</h4><p class="text-gray-600 text-sm">${p}</p></div></div>`)
          .join("")}
      </div>
      <div class="flex gap-3 mt-8"><button type="button" class="${BTN_PRIMARY}" data-demo>Try the Demo</button>
      <button type="button" class="${BTN_OUTLINE}" data-go="products">See Products</button></div></div>`);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-demo]")) openDemo();
  });

  function openDemo() {
    const body = openModal(
      `<div class="p-8"><h3 class="text-2xl font-bold mb-2 pr-10">Hear the Difference</h3>
      <p class="text-gray-600 text-sm mb-6">Play the demo, then switch noise cancelling on and off. The busy street fades and the melody stays.</p>
      <div class="bg-primary rounded-lg p-6 mb-6"><canvas id="nc-wave" width="600" height="120" class="w-full h-28" aria-hidden="true"></canvas></div>
      <div class="flex flex-wrap items-center gap-4">
        <button type="button" id="nc-play" class="${BTN_PRIMARY}"><i class="ri-play-fill mr-1"></i>Play</button>
        <label class="flex items-center gap-3 text-sm font-medium"><span>Noise Cancelling</span>
          <span class="toggle-switch"><input type="checkbox" id="nc-anc"><span class="toggle-slider"></span></span></label>
      </div>
      <p class="text-xs text-gray-500 mt-4">Sound is generated live in your browser. Lower your volume first.</p></div>`,
      { onClose: () => stop() }
    );
    let ctx, noiseGain, musicGain, analyser, raf, timer, playing = false;
    const canvas = $("#nc-wave", body);
    const g = canvas.getContext("2d");
    const draw = () => {
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.strokeStyle = "#ffffff";
      g.lineWidth = 2;
      g.beginPath();
      if (analyser) {
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        data.forEach((v, i) => {
          const x = (i / data.length) * canvas.width;
          const y = (v / 255) * canvas.height;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        });
      } else {
        g.moveTo(0, canvas.height / 2);
        g.lineTo(canvas.width, canvas.height / 2);
      }
      g.stroke();
      raf = requestAnimationFrame(draw);
    };
    draw();
    function start() {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.connect(ctx.destination);
      // street noise: filtered brown noise
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      noiseGain = ctx.createGain();
      noiseGain.gain.value = $("#nc-anc", body).checked ? 0.03 : 0.9;
      noise.connect(noiseGain).connect(analyser);
      noise.start();
      // melody: simple arpeggio
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.12;
      musicGain.connect(analyser);
      const notes = [261.63, 329.63, 392, 523.25, 392, 329.63, 293.66, 349.23, 440, 349.23];
      let n = 0;
      const tick = () => {
        const o = ctx.createOscillator();
        const env = ctx.createGain();
        o.type = "triangle";
        o.frequency.value = notes[n++ % notes.length];
        env.gain.setValueAtTime(0.0001, ctx.currentTime);
        env.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
        o.connect(env).connect(musicGain);
        o.start();
        o.stop(ctx.currentTime + 0.5);
      };
      tick();
      timer = setInterval(tick, 300);
      playing = true;
      $("#nc-play", body).innerHTML = `<i class="ri-pause-fill mr-1"></i>Pause`;
    }
    function stop() {
      clearInterval(timer);
      if (ctx) ctx.close();
      ctx = analyser = null;
      playing = false;
      const b = $("#nc-play", body);
      if (b) b.innerHTML = `<i class="ri-play-fill mr-1"></i>Play`;
      if (!document.body.contains(canvas)) cancelAnimationFrame(raf);
    }
    $("#nc-play", body).addEventListener("click", () => (playing ? stop() : start()));
    $("#nc-anc", body).addEventListener("change", (e) => {
      if (noiseGain) noiseGain.gain.setTargetAtTime(e.target.checked ? 0.03 : 0.9, ctx.currentTime, 0.15);
      toast(e.target.checked ? "Noise cancelling ON" : "Noise cancelling OFF");
    });
  }

  // ------------------------------------------------------------------ navigation
  function scrollToSection(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  }
  const NAV_ON = ["text-primary", "font-medium", "border-b-2", "border-primary"];
  const NAV_OFF = ["text-gray-600"];
  function setActiveNav(id) {
    $$("[data-nav]").forEach((a) => {
      const on = a.dataset.nav === id;
      const desktop = a.closest("header nav.hidden") !== null;
      if (on) {
        a.classList.remove(...NAV_OFF);
        a.classList.add(...(desktop ? NAV_ON : ["text-primary", "font-medium"]));
        a.setAttribute("aria-current", "true");
      } else {
        a.classList.remove(...NAV_ON);
        a.classList.add(...NAV_OFF);
        if (desktop) a.classList.add("hover:text-primary", "transition-colors");
        a.removeAttribute("aria-current");
      }
    });
  }
  function wireNav() {
    $$("[data-nav]").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        // close the mobile menu first so the scroll target isn't shifted by its height
        $("#mobile-menu")?.classList.add("hidden");
        $("#mobile-menu-button")?.setAttribute("aria-expanded", "false");
        scrollToSection(a.dataset.nav);
        history.replaceState(null, "", "#" + a.dataset.nav);
      })
    );
    $('header a[href="#home"]')?.addEventListener("click", (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    const ids = ["home", "products", "about", "membership", "deals"];
    const update = () => {
      const y = window.scrollY + 120;
      let current = "home";
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= y) current = id;
      });
      setActiveNav(current);
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  // Wire every button/link that used to do nothing, matched by its visible text.
  function wireButtons() {
    const byText = (sel, text) => $$(sel).filter((el) => el.textContent.replace(/\s+/g, " ").trim() === text);
    const on = (els, fn) =>
      els.forEach((el) =>
        el.addEventListener("click", (e) => {
          e.preventDefault();
          fn(el, e);
        })
      );
    on(byText("#home button", "Shop Now"), () => scrollToSection("products"));
    on(byText("#home button", "Learn More"), () => scrollToSection("about"));
    on(byText("button", "View All Products"), () => openCatalog("All"));
    on(byText("button", "Discover Technology"), openTechnology);
    on(byText("button", "Watch Demo"), openDemo);
    on(byText("button", "View All Deals"), () => openCatalog("Deals"));
    on(byText("#deals button", "Shop Now"), (el) => {
      const id = el.closest("[data-product]").dataset.product;
      addToCart(id).then(openDrawer);
    });
    // membership
    const mb = membershipButtons();
    Object.entries(mb).forEach(([plan, b]) => b && b.addEventListener("click", () => choosePlan(plan)));
    // header icons
    const userBtn = $("#userButton");
    const cartBtn = $("#cartButton");
    const activate = (el, fn) => {
      el?.addEventListener("click", fn);
      el?.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fn();
        }
      });
    };
    activate(userBtn, () => (state.user ? openAccount() : openAuth("login")));
    activate(cartBtn, openDrawer);
    // footer
    const footerLinks = $$("footer ul a");
    footerLinks.forEach((a) => {
      const t = a.textContent.trim();
      a.setAttribute("href", "#");
      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (["Headphones", "Earbuds", "Speakers", "Accessories", "New Releases"].includes(t)) openCatalog(t);
        else if (t === "Contact Us") openContact();
        else openInfo(t);
      });
    });
    const socials = { "ri-facebook-fill": "Facebook", "ri-twitter-x-fill": "X", "ri-instagram-fill": "Instagram", "ri-youtube-fill": "YouTube" };
    Object.entries(socials).forEach(([icon, name]) => {
      const a = $(`footer .${icon}`)?.closest("a");
      if (!a) return;
      a.setAttribute("aria-label", `Noisecore on ${name}`);
      a.addEventListener("click", (e) => {
        e.preventDefault();
        toast(`Noisecore on ${name} is coming soon`);
      });
    });
  }

  // ------------------------------------------------------------------ data loading
  async function loadProducts() {
    if (!db) return;
    const { data, error } = await db.from("products").select("*").order("sort_order");
    if (error) return console.warn("products:", error.message);
    data.forEach((p) => state.products.set(p.id, { ...p, price: +p.price, compare_price: p.compare_price ? +p.compare_price : null }));
  }
  async function loadRatings() {
    if (!db) return;
    const { data, error } = await db.from("product_ratings").select("*");
    if (error) return console.warn("ratings:", error.message);
    state.ratings.clear();
    data.forEach((r) => state.ratings.set(r.product_id, { avg: +r.avg_rating, count: r.review_count }));
    paintCardRatings();
  }
  async function loadUserData() {
    const uid = state.user.id;
    const [prof, cart, wish, mem] = await Promise.all([
      db.from("profiles").select("*").eq("id", uid).maybeSingle(),
      db.from("cart_items").select("product_id,quantity"),
      db.from("wishlist").select("product_id"),
      db.from("memberships").select("plan,billing").maybeSingle(),
    ]);
    state.profile = prof.data || { display_name: state.user.user_metadata?.display_name };
    // merge the guest cart into the account cart
    const local = loadLocalCart();
    state.cart = new Map((cart.data || []).map((r) => [r.product_id, r.quantity]));
    if (local.size) {
      const rows = [...local].map(([id, q]) => ({ user_id: uid, product_id: id, quantity: Math.min(99, (state.cart.get(id) || 0) + q) }));
      const { error } = await db.from("cart_items").upsert(rows);
      if (!error) {
        rows.forEach((r) => state.cart.set(r.product_id, r.quantity));
        localStorage.removeItem(LS_CART);
      }
    }
    state.wishlist = new Set((wish.data || []).map((r) => r.product_id));
    state.plan = mem.data?.plan || "free";
    state.billing = mem.data?.billing || "monthly";
  }
  async function onAuthChange(session) {
    const newId = session?.user?.id || null;
    if (newId === (state.user?.id || null) && state.profile) return;
    state.user = session?.user || null;
    if (state.user) {
      await loadUserData();
    } else {
      state.profile = null;
      state.cart = loadLocalCart();
      state.wishlist = new Set();
      state.plan = "free";
      state.billing = "monthly";
    }
    paintCartBadge();
    paintHearts();
    paintMembership();
    renderCart();
    const u = $("#userButton");
    if (u) {
      u.innerHTML = state.user
        ? `<span class="text-sm font-bold uppercase">${esc((state.profile?.display_name || state.user.email)[0])}</span>`
        : `<i class="ri-user-line"></i>`;
      u.setAttribute("aria-label", state.user ? "My account" : "Sign in");
    }
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    readProductsFromPage();
    state.cart = loadLocalCart();
    wireNav();
    wireButtons();
    wireNewsletter();
    paintCartBadge();
    paintHearts();
    if (!db) {
      console.info("Noisecore: Supabase is not configured (js/config.js). Running in offline mode.");
      return;
    }
    await Promise.all([loadProducts(), loadRatings()]);
    const { data } = await db.auth.getSession();
    await onAuthChange(data.session);
    db.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") openNewPassword();
      setTimeout(() => onAuthChange(session), 0); // avoid deadlock inside the auth callback
    });
  }

  window.NC = {
    get products() {
      return [...state.products.values()];
    },
    openQuickView,
    addToCart,
    toast,
    get ready() {
      return ready;
    },
  };
  const ready = new Promise((res) => document.addEventListener("DOMContentLoaded", () => boot().then(res, res)));
})();
