import { useId, useRef, useState } from "react";

const copyNotice = "Verifică informațiile și destinatarii înainte de a lipi în Informări.";

export function AiHelpCopy({ fragments, total, conversation = false, wholeResponse = false }: {
  fragments: readonly string[];
  total?: number;
  conversation?: boolean;
  wholeResponse?: boolean;
}) {
  const id = useId();
  const [previewing, setPreviewing] = useState(false);
  const [status, setStatus] = useState("");
  const openingButton = useRef<HTMLButtonElement>(null);
  const text = fragments.join("\n\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Textul eligibil a fost copiat.");
    } catch {
      setStatus("Clipboardul nu este disponibil. Textul nu a fost copiat.");
    }
  }

  if (!text) return null;
  return <div className="ai-help-copy">
    <button className="ai-help-action" ref={openingButton} type="button" aria-describedby={id}
      aria-expanded={conversation ? previewing : undefined} onClick={() => {
        setStatus("");
        if (conversation) setPreviewing(value => !value);
        else void copy();
      }}>
      {conversation ? "Copiază părțile eligibile" : wholeResponse ? "Copiază" : "Copiază fragmentul"}
    </button>
    <p id={id} className={conversation && !previewing ? "sr-only" : "ai-help-action-note"}>{copyNotice}</p>
    {conversation && previewing && <div className="ai-help-copy-preview">
      <label htmlFor={id + "-preview"}>
        {fragments.length === total ? "Fragmentele eligibile ale conversației" : `Selecție parțială · ${fragments.length} din ${total} schimburi`}
      </label>
      <textarea id={id + "-preview"} readOnly rows={4} value={text} />
      <div>
        <button className="ai-help-action" type="button" onClick={() => void copy()}>Copiază selecția</button>
        <button className="ai-help-action" type="button" onClick={() => {
          setPreviewing(false);
          setStatus("");
          openingButton.current?.focus();
        }}>Închide</button>
      </div>
    </div>}
    {status && <p className="ai-help-action-note" role="status">{status}</p>}
  </div>;
}
