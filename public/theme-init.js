// Runs before the page paints so dark mode doesn't flash. Kept as a file because the CSP forbids inline scripts.
try {
  var p = localStorage.getItem("matchday:theme");
  if (p === "dark" || ((!p || p === "system") && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.classList.add("dark");
  }
} catch (e) {}
