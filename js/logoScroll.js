document.addEventListener("DOMContentLoaded", function () {
  const footerLogo = document.getElementById("footerLogo");
  if (!footerLogo) return;
  footerLogo.addEventListener("click", function (e) {
    e.preventDefault();
    // Works on any path (local file, GitHub Pages sub-folder, custom domain)
    window.scrollTo({ top: 0, behavior: "smooth" });
    history.replaceState(null, "", location.pathname + location.search);
  });
});
