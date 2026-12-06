const paths = {
  back: "M20 12H4m7-7-7 7 7 7",
  chevron: "m6 9 6 6 6-6",
  home: "m2 11 10-8 10 8M5 10v11h14V10M10 21v-7h4v7",
  new: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 12h10m-5-5v10",
  requests: "M6 3h9l4 4v14H5V3h1Zm2 7h8m-8 4h6",
  tasks: "M8 5H5v16h14V5h-3M8 3h8v4H8zM8 12h8m-8 4h6",
  inbox: "m2 14 4-9h12l4 9v5H2v-5Zm0 0h6l2 3h4l2-3h6",
  workload: "M3 20h18M5 16v-5h3v5Zm6 0V7h3v9Zm6 0V3h3v13Z",
  attach: "M8 13V6a4 4 0 0 1 8 0v11a6 6 0 0 1-12 0V8m8-1v10a2 2 0 0 1-4 0v-4",
  send: "m21 3-7 18-3-8-8-3 18-7ZM11 13l10-10",
};

export function ChatIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
