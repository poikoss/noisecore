document.addEventListener("DOMContentLoaded", function () {
        const proToggle = document.getElementById("pro-billing-toggle");
        const audiophileToggle = document.getElementById("audiophile-billing-toggle");
        proToggle.addEventListener("change", function () {
          const priceElement = proToggle
            .closest(".membership-card")
            .querySelector(".text-4xl");
          if (proToggle.checked) {
            priceElement.innerHTML =
              '$80 <span class="text-sm font-normal text-gray-300">/year</span>';
          } else {
            priceElement.innerHTML =
              '$10 <span class="text-sm font-normal text-gray-300">/month</span>';
          }
        });
        audiophileToggle.addEventListener("change", function () {
          const priceElement = audiophileToggle
            .closest(".membership-card")
            .querySelector(".text-4xl");
          if (audiophileToggle.checked) {
            priceElement.innerHTML =
              '$400 <span class="text-sm font-normal text-gray-500">/year</span>';
          } else {
            priceElement.innerHTML =
              '$50 <span class="text-sm font-normal text-gray-500">/month</span>';
          }
        });
      });