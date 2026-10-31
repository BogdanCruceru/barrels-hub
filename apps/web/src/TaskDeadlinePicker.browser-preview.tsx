import { createRoot } from "react-dom/client";
import { useState } from "react";
import { TaskDeadlinePicker, type TaskDeadlineParts } from "./TaskDeadlinePicker";

const initialDeadline: TaskDeadlineParts = {
  date: "2030-09-03",
  hour: "17",
  minute: "00",
};

const emptyDeadline: TaskDeadlineParts = {
  date: "",
  hour: "",
  minute: "00",
};

function Preview(): React.JSX.Element {
  const [committed, setCommitted] = useState(initialDeadline);
  const [confirmationCount, setConfirmationCount] = useState(0);
  const [clearResult, setClearResult] = useState("Not cleared");

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", margin: "2rem auto", maxWidth: 560, padding: "0 1rem" }}>
      <h1>TaskDeadlinePicker browser preview</h1>
      <p>Local synthetic values only. No application session or API is loaded.</p>
      <TaskDeadlinePicker
        onClear={() => {
          setCommitted(emptyDeadline);
          setClearResult(JSON.stringify(emptyDeadline));
        }}
        onConfirm={(nextValue) => {
          setCommitted(nextValue);
          setConfirmationCount((count) => count + 1);
          setClearResult("Not cleared");
        }}
        value={committed}
      />
      <dl>
        <dt>Parent committed date</dt>
        <dd data-testid="committed-date">{committed.date || "(empty)"}</dd>
        <dt>Parent committed hour</dt>
        <dd data-testid="committed-hour">{committed.hour || "(empty)"}</dd>
        <dt>Parent committed minute</dt>
        <dd data-testid="committed-minute">{committed.minute}</dd>
        <dt>Confirmation count</dt>
        <dd data-testid="confirmation-count">{confirmationCount}</dd>
        <dt>Clear/reset result</dt>
        <dd data-testid="clear-result">{clearResult}</dd>
      </dl>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Preview root is missing.");

createRoot(root).render(<Preview />);
