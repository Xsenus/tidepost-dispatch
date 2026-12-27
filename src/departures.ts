// The chart and these larger targets consume the very same forecast. Never
// infer a route from the finger's proximity to a port or run another solver.
export function mountDepartures(row: HTMLElement, fallback: HTMLElement, name: (id: string) => string,
  order: (id: string) => void) {
  const phone = window.matchMedia("(max-width: 960px)");
  let options = new Map<string, number>();
  let ship = "";
  row.onkeydown = event => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  };
  function paint() {
    const visible = phone.matches && options.size > 0;
    if (!visible && row.hidden) return;
    row.hidden = !visible;
    row.replaceChildren();
    if (!visible) return;
    for (const [id, at] of options) {
      const button = document.createElement("button");
      const time = document.createElement("small");
      button.type = "button";
      button.dataset.destination = id;
      time.textContent = "такт " + at;
      button.append(name(id), time);
      button.setAttribute("aria-label", ship + " → " + name(id) + ". Прибытие на такте " + at);
      button.onclick = event => {
        if (!row.contains(button) || !options.has(id)) return;
        order(id);
        // Redrawing removes the initiating button. Preserve a keyboard user's
        // place without scrolling the chart in response to a tap.
        if (!event.detail) (row.querySelector("button") ?? fallback).focus();
      };
      row.append(button);
    }
  }
  phone.addEventListener("change", paint);
  return (next: Map<string, number>, boat: string) => {
    options = next;
    ship = boat;
    paint();
  };
}
