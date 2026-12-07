document.addEventListener("DOMContentLoaded", function () {
  const slugOf = (el) => el.closest("[data-product]")?.dataset.product;

  // Quick View -> product modal (details, reviews, wishlist)
  document.querySelectorAll(".quick-view").forEach((button) => {
    button.addEventListener("click", function (e) {
      e.preventDefault();
      window.NC.openQuickView(slugOf(this));
    });
  });
  // Clicking the product image / name also opens Quick View
  document.querySelectorAll(".product-card h3").forEach((h) => {
    h.style.cursor = "pointer";
    h.addEventListener("click", () => window.NC.openQuickView(slugOf(h)));
  });

  // Cart buttons on product cards
  document.querySelectorAll(".product-card .ri-shopping-cart-line").forEach((icon) => {
    const button = icon.parentElement;
    button.setAttribute("aria-label", "Add to cart");
    button.addEventListener("click", function (e) {
      e.preventDefault();
      window.NC.addToCart(slugOf(this));
    });
  });

  // ---------------- search ----------------
  const searchInput = document.getElementById("searchInput");
  const searchResults = document.getElementById("searchResults");
  const searchResultsList = document.getElementById("searchResultsList");
  if (!searchInput) return;

  const esc = (v) =>
    String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => func(...args), wait);
    };
  }

  const handleSearch = debounce((searchTerm) => {
    const term = searchTerm.trim().toLowerCase();
    if (term.length < 1) {
      searchResults.classList.add("hidden");
      return;
    }

    const filteredProducts = window.NC.products.filter((p) =>
      [p.name, p.category, p.description, ...(p.tags || [])].join(" ").toLowerCase().includes(term)
    );

    searchResultsList.innerHTML = "";

    if (filteredProducts.length === 0) {
      searchResultsList.innerHTML = `
      <div class="p-4 text-center text-gray-500">
      No products found for "${esc(searchTerm)}"
      </div>`;
    } else {
      filteredProducts.forEach((product) => {
        const div = document.createElement("div");
        div.className = "p-3 hover:bg-gray-50 flex items-center justify-between cursor-pointer transition-colors";
        div.setAttribute("role", "option");
        div.tabIndex = 0;
        div.innerHTML = `
      <div>
      <div class="font-medium text-sm">${esc(product.name)}</div>
      <div class="text-xs text-gray-500">${esc(product.category)}</div>
      </div>
      <div class="text-sm font-medium">$${Number(product.price).toFixed(2)}</div>
      `;
        const open = () => {
          searchInput.value = product.name;
          searchResults.classList.add("hidden");
          window.NC.openQuickView(product.id);
        };
        div.addEventListener("click", open);
        div.addEventListener("keydown", (e) => e.key === "Enter" && open());
        searchResultsList.appendChild(div);
      });
    }

    searchResults.classList.remove("hidden");
  }, 300);

  searchInput.addEventListener("focus", () => {
    searchResults.classList.remove("hidden");
  });

  searchInput.addEventListener("input", (e) => {
    handleSearch(e.target.value);
  });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const first = searchResultsList.querySelector("[role=option]");
      if (first) first.click();
    }
    if (e.key === "Escape") searchResults.classList.add("hidden");
  });

  document.addEventListener("click", (e) => {
    if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
      searchResults.classList.add("hidden");
    }
  });

  document.querySelectorAll("#searchResults button").forEach((button) => {
    button.addEventListener("click", () => {
      searchInput.value = button.textContent.trim();
      handleSearch(searchInput.value);
      searchInput.focus();
    });
  });
});
