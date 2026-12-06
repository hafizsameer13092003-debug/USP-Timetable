// Greeting + live highlight of the current class (Monday only)
function greeting() {
  const h = new Date().getHours();
  let text;
  if (h < 5) text = "Good Night 🌙";
  else if (h < 12) text = "Good Morning ☀️";
  else if (h < 17) text = "Good Afternoon 🌤️";
  else if (h < 21) text = "Good Evening 🌇";
  else text = "Good Night 🌙";
  document.getElementById("hello").textContent = text;
}

function highlightNow() {
  const now = new Date();
  const day = now.getDay(); // 0 = Sunday, 1 = Monday
  const minutes = now.getHours() * 60 + now.getMinutes();

  document.querySelectorAll("[data-start]").forEach(function (el) {
    const start = Number(el.dataset.start);
    const end = Number(el.dataset.end);
    const isNow = Number(el.dataset.day) === day && minutes >= start && minutes < end;
    el.classList.toggle("is-now", isNow);
  });
}

greeting();
highlightNow();
setInterval(function () {
  greeting();
  highlightNow();
}, 30000);
