// On the phone the actual chart comes first. Move the existing controls so
// tab order follows the page and browsing a chapter survives rotation.
export function mountPhone() {
  const phone = window.matchMedia("(max-width: 960px)");
  const get = (id: string) => document.getElementById(id)!;
  const catalog = document.querySelector<HTMLElement>(".catalog-navigation")!;
  const slots = [
    [catalog, get("voyage-catalog")],
    [get("storm-open"), get("voyage-extras")],
    [get("return-open"), get("voyage-extras")],
    [get("beacon-open"), get("phone-voyages")],
  ].map(([item, host]) => {
    const marker = document.createComment(item.id || "catalog");
    item.before(marker);
    return { item, host, marker };
  });
  function place() {
    const focused = document.activeElement;
    const restore = focused instanceof HTMLElement && slots.some(({item}) => item.contains(focused));
    get("phone-voyages").hidden = !phone.matches;
    for (const {item, host, marker} of slots) {
      if (phone.matches) host.append(item);
      else marker.after(item);
    }
    if (restore) focused.focus();
  }
  place();
  phone.addEventListener("change", place);
}
