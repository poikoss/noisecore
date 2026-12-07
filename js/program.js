document.addEventListener("DOMContentLoaded", function () {
  const mobileMenuButton = document.getElementById("mobile-menu-button");
  const mobileMenu = document.getElementById("mobile-menu");
  if (!mobileMenuButton || !mobileMenu) return;
  mobileMenuButton.setAttribute("aria-label", "Menu");
  mobileMenuButton.setAttribute("aria-expanded", "false");
  mobileMenuButton.addEventListener("click", function () {
    mobileMenu.classList.toggle("hidden");
    mobileMenuButton.setAttribute("aria-expanded", String(!mobileMenu.classList.contains("hidden")));
  });
});
