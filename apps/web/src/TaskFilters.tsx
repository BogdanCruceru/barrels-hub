import { useState } from "react";
import {
  activeTaskFilterCount, deadlineChoices, defaultTaskFilters, sortChoices, statusChoices, typeChoices,
  type FilterOption, type TaskFilterOptions, type TaskFilters as Filters,
} from "./task-filters";

export function TaskFilters({ filters, options, actorId, onChange }: {
  filters: Filters; options: TaskFilterOptions; actorId: string;
  onChange(filters: Filters, replace?: boolean): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const count = activeTaskFilterCount(filters);
  const toggle = (key: "loc" | "div" | "st", id: string) => onChange({
    ...filters, [key]: (filters[key] as string[]).includes(id) ? filters[key].filter(value => value !== id) : [...filters[key], id],
  });
  const name = (values: FilterOption[], id: string) => values.find(value => value.id === id)?.name ?? "Valoare indisponibilă";
  const chips: { key: string; label: string; remove(): void }[] = [
    ...filters.loc.map(id => ({ key: `loc:${id}`, label: name(options.locations, id), remove: () => toggle("loc", id) })),
    ...filters.div.map(id => ({ key: `div:${id}`, label: name(options.divisions, id), remove: () => toggle("div", id) })),
    ...filters.st.map(id => ({ key: `st:${id}`, label: statusChoices[id], remove: () => toggle("st", id) })),
  ];
  if (filters.who) chips.push({ key: "who", label: filters.who === actorId ? "Taskurile mele" : name(options.assignees, filters.who), remove: () => onChange({ ...filters, who: "" }) });
  if (filters.due !== "all") chips.push({ key: "due", label: deadlineChoices[filters.due], remove: () => onChange({ ...filters, due: "all" }) });
  if (filters.type !== "all") chips.push({ key: "type", label: typeChoices[filters.type], remove: () => onChange({ ...filters, type: "all" }) });
  const multi = (label: string, key: "loc" | "div" | "st", values: FilterOption[]) => (
    <fieldset>
      <legend>{label}</legend>
      <div className="task-filter-choices">
        {values.map(value => <label className="task-filter-choice" key={value.id}>
          <input type="checkbox" checked={(filters[key] as string[]).includes(value.id)} onChange={() => toggle(key, value.id)} />
          <span>{value.name}</span>
        </label>)}
        {!values.length && <p className="muted">Nu există opțiuni disponibile.</p>}
      </div>
    </fieldset>
  );
  return <div className="task-filters">
    <label>Căutare
      <input type="search" placeholder="Titlu, descriere sau număr task / sesizare" value={filters.q}
        onChange={event => onChange({ ...filters, q: event.target.value }, true)} />
    </label>
    <div className="task-filter-toolbar">
      <button type="button" className="secondary" aria-expanded={expanded} aria-controls="task-filter-panel" onClick={() => setExpanded(value => !value)}>
        {count ? `Filtre (${count})` : "Filtre"}
      </button>
      <label>Sortare
        <select value={filters.sort} onChange={event => onChange({ ...filters, sort: event.target.value as Filters["sort"] })}>
          {Object.entries(sortChoices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    {chips.length > 0 && <div className="task-filter-chips" aria-label="Filtre active">
      {chips.map(chip => <button key={chip.key} className="secondary compact" type="button" onClick={chip.remove} aria-label={`Elimină filtrul ${chip.label}`}>
        {chip.label} <span aria-hidden="true">×</span>
      </button>)}
    </div>}
    {(count > 0 || filters.q || filters.sort !== "newest") && <button type="button" className="secondary compact" onClick={() => onChange(defaultTaskFilters())}>Resetează filtrele</button>}
    <div id="task-filter-panel" className="task-filter-panel" hidden={!expanded}>
      {multi("Locație", "loc", options.locations)}
      {multi("Divizie", "div", options.divisions)}
      <label>Responsabil
        <select value={filters.who} onChange={event => onChange({ ...filters, who: event.target.value })}>
          <option value="">Toți</option>
          {actorId && <option value={actorId}>Taskurile mele</option>}
          {options.assignees.filter(option => option.id !== actorId).map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </label>
      {multi("Status", "st", Object.entries(statusChoices).map(([id, name]) => ({ id, name })))}
      <p className="muted">Un task poate fi în lucru sau blocat și să aștepte încă preluarea explicită.</p>
      <label>Termen
        <select value={filters.due} onChange={event => onChange({ ...filters, due: event.target.value as Filters["due"] })}>
          {Object.entries(deadlineChoices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p className="muted">Zilele sunt calculate în fusul Europe/Bucharest. Următoarele 7 zile includ azi și următoarele șase zile.</p>
      <label>Tip task
        <select value={filters.type} onChange={event => onChange({ ...filters, type: event.target.value as Filters["type"] })}>
          {Object.entries(typeChoices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
  </div>;
}
