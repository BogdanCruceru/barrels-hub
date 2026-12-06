import { useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { appNavigationState } from "./app-navigation";
import {
  detachedFollowUps, dismissFollowUpFeedback, executeFollowUp, subscribeDetachedFollowUps,
} from "./follow-up-operations";

export function FollowUpFeedback({ userId, token }: { userId: string; token: string }) {
  // A Task can be refreshed or leave the review list while its request settles.
  // Keep the original result visible and replay only an explicitly chosen retry.
  const location = useLocation();
  const operations = useSyncExternalStore(subscribeDetachedFollowUps, detachedFollowUps)
    .filter(operation => operation.userId === userId);
  return operations.map(operation => {
    const feedback = operation.feedback;
    if (!feedback) return null;
    return (
      <aside className="notification-navigation-notice" key={operation.input.idempotencyKey}
        data-pwa-draft={feedback.kind === "pending" || feedback.kind === "uncertain"}
        data-navigation-pending={feedback.kind === "pending"} data-navigation-uncertain={feedback.kind === "uncertain"}
        role={feedback.kind === "uncertain" || feedback.kind === "rejected" ? "alert" : "status"}>
        {feedback.kind === "pending" && <p>Se verifică rezultatul intervenției suplimentare.</p>}
        {feedback.kind === "created" && <p>Lucrarea a fost acceptată. Taskul nou {feedback.result.task.code} a fost creat.</p>}
        {"message" in feedback && <p>{feedback.message}</p>}
        <div className="action-row">
          {feedback.kind === "uncertain" && <button className="secondary compact" type="button"
            onClick={() => void executeFollowUp(operation, token)}>Reîncearcă aceeași intervenție</button>}
          {feedback.kind === "created" && <Link className="secondary compact" state={appNavigationState(location)}
            to={"/tasks?taskId=" + encodeURIComponent(feedback.result.task.id)}>Deschide taskul nou</Link>}
          {(feedback.kind === "created" || feedback.kind === "rejected") && <button className="secondary compact"
            type="button" onClick={() => dismissFollowUpFeedback(operation)}>Închide</button>}
        </div>
      </aside>
    );
  });
}
