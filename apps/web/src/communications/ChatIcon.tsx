const paths = {
  back: "M20 12H4m7-7-7 7 7 7",
  chevron: "m6 9 6 6 6-6",
  home: "m2 11 10-8 10 8M5 10v11h14V10M10 21v-7h4v7",
  warning: "M10.3 4.7a2 2 0 0 1 3.4 0l7.7 13.1A2 2 0 0 1 19.7 21H4.3a2 2 0 0 1-1.7-3.2zM12 9v4m0 4h.01",
  messages: "M21 11.5a8.6 8.6 0 0 1-8.8 8.5 9.5 9.5 0 0 1-3.7-.7L3 21l1.6-4.7A8.3 8.3 0 0 1 3 11.5 8.6 8.6 0 0 1 11.8 3H12a8.6 8.6 0 0 1 9 8.5ZM8 12h8",
  approval: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 12l2.5 2.5L16 9",
  bulb: "M9 18h6m-5 4h4m-5-7.5a6 6 0 1 1 6 0V18H9z",
  requests: "M6 3h9l4 4v14H5V3h1Zm2 7h8m-8 4h6",
  tasks: "M8 5H5v16h14V5h-3M8 3h8v4H8zM8 12h8m-8 4h6",
  inbox: "m2 14 4-9h12l4 9v5H2v-5Zm0 0h6l2 3h4l2-3h6",
  workload: "M3 20h18M5 16v-5h3v5Zm6 0V7h3v9Zm6 0V3h3v13Z",
  attach: "M8 13V6a4 4 0 0 1 8 0v11a6 6 0 0 1-12 0V8m8-1v10a2 2 0 0 1-4 0v-4",
  send: "m21 3-7 18-3-8-8-3 18-7ZM11 13l10-10",
  squarePen: "M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7m-1.5-8.5a2.1 2.1 0 0 1 3 3L13 14l-4 1 1-4Z",
  bookmark: "M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z",
  bookmarkCheck: "M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Zm3 6 2 2 4-4",
  history: "M3 12a9 9 0 1 1 2.6 6.4M3 4v8h8m1-5v5l3 2",
  close: "m6 6 12 12M6 18 18 6",
  expand: "M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6",
  collapse: "M20 4l-6 6m0-6v6h6M4 20l6-6m0 6v-6H4",
};

export function ChatIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
