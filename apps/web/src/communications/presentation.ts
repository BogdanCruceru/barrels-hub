export const unreadConversations = (n: number) =>
  n === 1 ? "1 conversație necitită" : n + " conversații necitite";
export const recipientCount = (n: number) => (n === 1 ? "1 destinatar" : n + " destinatari");
const time = new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", year: "numeric" });
export const messageTime = (at: string) => time.format(new Date(at));
export const messageDay = (at: string) => day.format(new Date(at));
