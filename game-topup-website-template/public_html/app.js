// Search on the home page and the "Copy" button. The shop works without this file too.
const search = document.getElementById("search");
if (search) {
  search.hidden = false;
  search.addEventListener("input", () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const card of document.querySelectorAll(".card")) card.hidden = !words.every((word) => card.dataset.name.includes(word));
  });
}
const copy = document.getElementById("copy");
if (copy && navigator.clipboard) {
  copy.hidden = false;
  copy.addEventListener("click", () => navigator.clipboard.writeText(document.querySelector("pre").textContent).then(() => { copy.disabled = true; }));
}
