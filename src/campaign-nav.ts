type Entry = { id: string; title: string };
type Chapter = { number: string; name: string };
type Indexed = Entry & { group: Chapter; number: number };
type Group = { name: string; entries: Indexed[] };

export function indexCampaign(
  entries: readonly Entry[],
  chapterOf: (id: string) => Chapter,
) {
  const groups = new Map<string, Group>();
  const byId = new Map<string, Indexed>();
  for (const item of entries) {
    const group = chapterOf(item.id);
    const entry = { ...item, group, number: Number(item.id.slice(3)) };
    byId.set(entry.id, entry);
    const existing = groups.get(group.number);
    if (existing) existing.entries.push(entry);
    else groups.set(group.number, { name: group.name, entries: [entry] });
  }
  return { groups, byId };
}

/** Browse and open are deliberately separate. Only opening calls the game. */
export function mountCampaignNavigation(
  chapterSelect: HTMLSelectElement,
  contractSelect: HTMLSelectElement,
  note: HTMLElement,
  entries: readonly Entry[],
  chapterOf: (id: string) => Chapter,
  initial: string,
  isCompleted: (id: string) => boolean,
  onOpen: (id: string) => void,
) {
  const { groups, byId } = indexCampaign(entries, chapterOf);
  const start = byId.get(initial);
  if (!start) throw Error("Unknown active campaign contract");
  let active = start;
  let shown = start.group.number;
  const visible = new Map<string, HTMLOptionElement>();
  const marker = (entry: Indexed) =>
    entry.number + ". " + entry.title + (isCompleted(entry.id) ? " ✓" : "");

  const option = (select: HTMLSelectElement, value: string, label: string) => {
    const op = select.ownerDocument.createElement("option");
    op.value = value;
    op.textContent = label;
    return op;
  };
  function updateNote() {
    note.classList.toggle("browsing", active.group.number !== shown);
    note.textContent =
      active.group.number === shown
        ? "Открыт контракт " + active.id.slice(3) + "."
        : "Открыт контракт " +
          active.id.slice(3) +
          " из главы " +
          active.group.number +
          ". Выберите контракт, чтобы перейти.";
  }
  function showGroup() {
    const group = groups.get(shown);
    if (!group) return;
    visible.clear();
    const placeholder = option(contractSelect, "", "Выберите контракт");
    placeholder.disabled = true;
    for (const entry of group.entries)
      visible.set(entry.id, option(contractSelect, entry.id, marker(entry)));
    contractSelect.replaceChildren(placeholder, ...visible.values());
    contractSelect.value = visible.has(active.id) ? active.id : "";
    updateNote();
  }

  chapterSelect.replaceChildren(
    ...Array.from(groups, ([number, group]) =>
      option(chapterSelect, number, number + ". " + group.name),
    ),
  );
  chapterSelect.value = shown;
  showGroup();
  chapterSelect.onchange = () => {
    const next = chapterSelect.value;
    if (!groups.has(next)) {
      chapterSelect.value = shown;
      return;
    }
    if (next === shown) return;
    shown = next;
    showGroup();
  };
  function open(id: string) {
    const selected = byId.get(id);
    if (!selected || selected.id === active.id) return false;
    active = selected;
    if (shown !== selected.group.number) {
      shown = selected.group.number;
      chapterSelect.value = shown;
      showGroup();
    } else {
      contractSelect.value = id;
      updateNote();
    }
    onOpen(id);
    return true;
  }
  contractSelect.onchange = () => {
    const selected = byId.get(contractSelect.value);
    if (!selected || selected.group.number !== shown) {
      contractSelect.value = visible.has(active.id) ? active.id : "";
      return;
    }
    open(selected.id);
  };

  return {
    open,
    refreshCompletion(id: string) {
      const op = visible.get(id),
        entry = byId.get(id);
      if (op && entry) op.textContent = marker(entry);
    },
  };
}
