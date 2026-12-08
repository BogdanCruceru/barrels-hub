import { recipientCount } from "./presentation";
import { useEffect, useRef, useState } from "react";
import { Select, Checkbox } from "antd";
import {
  roleCodes,
  type DirectoryPerson,
  type RecipientCriteria,
  type CommunicationPreview,
} from "@barrels/contracts";
import { accessRoleLabels } from "../admin-user-access-model";
import { communicationApi } from "../api";

export const newCriteria = (): RecipientCriteria => ({
  all: false,
  people: [],
  roles: [],
  locations: [],
  divisions: [],
});
type Approval = { criteria: RecipientCriteria; fingerprint: string; total: number };
export function RecipientSelector({
  token,
  id,
  onChange,
  revision = 0,
  expandOnRefresh = false,
}: {
  token: string;
  id?: string;
  onChange: (value: Approval | undefined) => void;
  revision?: number;
  expandOnRefresh?: boolean;
}) {
  const [criteria, setCriteria] = useState(newCriteria);
  const [catalog, setCatalog] = useState<{
    locations: DirectoryPerson[];
    divisions: DirectoryPerson[];
  }>({ locations: [], divisions: [] });
  const [search, setSearch] = useState(""),
    [people, setPeople] = useState<DirectoryPerson[]>([]);
  const [directoryOffset, setDirectoryOffset] = useState(0),
    [directoryEnd, setDirectoryEnd] = useState(false);
  const [chosen, setChosen] = useState<DirectoryPerson[]>([]);
  const [preview, setPreview] = useState<CommunicationPreview>(),
    [offset, setOffset] = useState(0),
    [expanded, show] = useState(false);
  const [error, setError] = useState("");
  const report = useRef(onChange);
  report.current = onChange;
  useEffect(() => {
    if (expandOnRefresh && revision > 0) {
      setOffset(0);
      show(true);
    }
  }, [expandOnRefresh, revision]);
  useEffect(() => {
    const abort = new AbortController();
    void communicationApi<typeof catalog>(token, "/catalog", undefined, undefined, abort.signal)
      .then(setCatalog)
      .catch(() => {
        if (!abort.signal.aborted) setError("Catalog indisponibil.");
      });
    return () => abort.abort();
  }, [token]);
  useEffect(() => {
    const abort = new AbortController(),
      timer = setTimeout(() => {
        void communicationApi<DirectoryPerson[]>(
          token,
          "/directory?q=" + encodeURIComponent(search) + "&offset=" + directoryOffset,
          undefined,
          undefined,
          abort.signal,
        )
          .then((rows) => {
            if (!abort.signal.aborted) {
              setPeople((prev) => (directoryOffset ? [...prev, ...rows] : rows));
              setDirectoryEnd(rows.length < 30);
            }
          })
          .catch(() => {
            if (!abort.signal.aborted) setError("Director indisponibil.");
          });
      }, 160);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [token, search, directoryOffset]);
  useEffect(() => {
    const abort = new AbortController();
    setPreview(undefined);
    report.current(undefined);
    setError("");
    const timer = setTimeout(() => {
      void communicationApi<CommunicationPreview>(
        token,
        "/preview",
        { criteria, conversationId: id, offset },
        undefined,
        abort.signal,
      )
        .then((result) => {
          if (!abort.signal.aborted) {
            setPreview(result);
            report.current({ criteria, total: result.total, fingerprint: result.fingerprint });
          }
        })
        .catch(() => {
          if (!abort.signal.aborted) setError("Lista destinatarilor nu a putut fi verificată.");
        });
    }, 160);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [token, id, criteria, offset, revision]);
  function change<K extends keyof RecipientCriteria>(key: K, value: RecipientCriteria[K]) {
    report.current(undefined);
    setPreview(undefined);
    setOffset(0);
    setCriteria((old) => ({ ...old, [key]: value }));
  }
  const options = (rows: DirectoryPerson[]) => rows.map((p) => ({ value: p.id, label: p.name }));
  return (
    <fieldset className="communication-recipients" data-navigation-draft={Boolean(
      criteria.all || criteria.people.length || criteria.roles.length || criteria.locations.length || criteria.divisions.length
    )}>
      <legend>
        Destinatari <span aria-label="obligatoriu">*</span>
      </legend>
      <Checkbox checked={criteria.all} onChange={(e) => change("all", e.target.checked)}>
        Toți utilizatorii activi
      </Checkbox>
      {!criteria.all && (
        <>
          <label>
            Persoane
            <Select
              mode="multiple"
              aria-label="Persoane"
              placeholder="Caută colegi după nume"
              size="large"
              maxTagCount="responsive"
              value={criteria.people}
              showSearch={{
                filterOption: false,
                onSearch: (q) => {
                  setSearch(q);
                  setDirectoryOffset(0);
                },
              }}
              options={options([...new Map([...chosen, ...people].map((p) => [p.id, p])).values()])}
              onChange={(values: string[]) => {
                setChosen([...chosen, ...people].filter((p) => values.includes(p.id)));
                change("people", values);
              }}
            />
          </label>
          {!directoryEnd && (
            <button
              type="button"
              className="secondary compact"
              onClick={() => setDirectoryOffset((v) => v + 30)}
            >
              Mai multe persoane
            </button>
          )}
          {(["locations", "divisions"] as const).map((key) => (
            <label key={key}>
              {key === "locations" ? "Locații" : "Divizii"}
              <Select
                mode="multiple"
                aria-label={key === "locations" ? "Locații" : "Divizii"}
                size="large"
                maxTagCount="responsive"
                placeholder={key === "locations" ? "Alege locațiile" : "Alege diviziile"}
                options={options(catalog[key])}
                value={criteria[key]}
                onChange={(v) => change(key, v)}
              />
            </label>
          ))}
          <label>
            Roluri
            <Select
              mode="multiple"
              aria-label="Roluri"
              size="large"
              maxTagCount="responsive"
              placeholder="Alege rolurile"
              value={criteria.roles}
              options={roleCodes.map((value) => ({ value, label: accessRoleLabels[value] }))}
              onChange={(v) => change("roles", v)}
            />
          </label>
        </>
      )}
      <button
        type="button"
        className="secondary compact"
        onClick={() => show(!expanded)}
        aria-expanded={expanded}
      >
        <span aria-hidden="true">☷ </span>
        {preview
          ? recipientCount(preview.total) + (preview.total === 1 ? " selectat" : " selectați")
          : "Se verifică destinatarii…"}{" "}
        · {expanded ? "Ascunde lista" : "Vezi lista destinatarilor"}{" "}
        <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
      </button>
      {expanded && preview && (
        <>
          <ul className="communication-recipient-list">
            {preview.people.map((p) => (
              <li key={p.id}>{p.name}</li>
            ))}
          </ul>
          {offset > 0 && (
            <button
              className="secondary compact"
              type="button"
              onClick={() => setOffset(offset - 30)}
            >
              Înapoi
            </button>
          )}
          {offset + 30 < preview.total && (
            <button
              className="secondary compact"
              type="button"
              onClick={() => setOffset(offset + 30)}
            >
              Mai departe
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export type RecipientSelection = Approval;
