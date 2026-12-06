import type { TaskFollowUpInput, TaskFollowUpResultDto } from "@barrels/contracts";
import { ApiError, createTaskFollowUp } from "./api";

export type FollowUpFeedback =
  | { kind: "pending" }
  | { kind: "uncertain" | "rejected"; message: string }
  | { kind: "created"; result: TaskFollowUpResultDto };

export interface FollowUpOperation {
  userId: string;
  taskId: string;
  input: TaskFollowUpInput;
  feedback?: FollowUpFeedback;
}

let detached: readonly FollowUpOperation[] = [];
const changes = new EventTarget();

export const detachedFollowUps = () => detached;
export function subscribeDetachedFollowUps(listener: () => void): () => void {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}

function publish(next: readonly FollowUpOperation[]) {
  detached = next;
  changes.dispatchEvent(new Event("change"));
}

export function detachFollowUp(operation: FollowUpOperation) {
  if ((operation.feedback?.kind === "pending" || operation.feedback?.kind === "uncertain") &&
      !detached.includes(operation)) publish([...detached, operation]);
}

export function dismissFollowUpFeedback(operation: FollowUpOperation) {
  if (operation.feedback?.kind === "created" || operation.feedback?.kind === "rejected")
    publish(detached.filter(item => item !== operation));
}

function followUpError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Nu mai ai permisiunea de a crea această intervenție.";
    if (error.status === 404) return "Taskul nu mai este disponibil. Reîncarcă lista.";
    if (error.status === 409) return "Taskul s-a schimbat sau intervenția a fost deja creată. Reîncarcă lista înainte de a continua.";
    if (error.status === 400) return "Verifică instrucțiunea, divizia, executantul eligibil și termenul în viitor.";
  }
  return "Intervenția nu a putut fi creată. Încearcă din nou; lucrarea nu este confirmată de acest mesaj.";
}

export async function executeFollowUp(operation: FollowUpOperation, token: string): Promise<FollowUpFeedback> {
  const before = operation.feedback?.kind;
  if (before === "pending" || before === "created") return operation.feedback!;
  const update = (feedback: FollowUpFeedback) => {
    operation.feedback = feedback;
    if (detached.includes(operation)) publish([...detached]);
    return feedback;
  };
  update({ kind: "pending" });
  try {
    const result = await createTaskFollowUp(token, operation.taskId, operation.input);
    const feedback = update({ kind: "created", result });
    if (detached.includes(operation)) {
      window.dispatchEvent(new Event("barrels:notifications-changed"));
      window.dispatchEvent(new Event("barrels:tasks-changed"));
    }
    return feedback;
  } catch (error) {
    const status = error instanceof ApiError ? error.status : undefined;
    // Access errors during a retry cannot confirm an earlier attempt.
    const uncertain = status === undefined ||
      ![400, 401, 403, 404, 409, 422].includes(status) ||
      (before === "uncertain" && [401, 403, 404].includes(status));
    const message = followUpError(error);
    return update(uncertain
      ? { kind: "uncertain", message: message + " Rezultatul rămâne neconfirmat." }
      : { kind: "rejected", message });
  }
}
