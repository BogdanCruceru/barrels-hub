import { useEffect, useState } from "react";

type ReadFeedback = { text: string; confirmed: boolean };

export function useReadFeedback(dismissSuccess = true) {
  const [feedback, setFeedback] = useState<ReadFeedback | null>(null);

  useEffect(() => {
    if (!dismissSuccess || !feedback?.confirmed) return;
    const timer = window.setTimeout(() => setFeedback(null), 8000);
    return () => window.clearTimeout(timer);
  }, [dismissSuccess, feedback]);

  return [feedback?.text, setFeedback] as const;
}
