import { ConfigService } from "@nestjs/config";
import type { DatabaseTransaction } from "../database/database.service";
import { TASK_CONVERSATION_PARTICIPANT_SQL } from "../authorization/task-read.policy";

export function canReadConversationPhotos(config?: ConfigService): boolean {
  return config?.get("ATTACHMENTS_ENABLED") === "true" && config.get("TASK_CONVERSATION_ENABLED") === "true";
}
export function canWriteConversationPhotos(config?: ConfigService): boolean {
  return canReadConversationPhotos(config) && config?.get("TASK_CONVERSATION_PHOTOS_ENABLED") === "true";
}

// The caller locks the Task first for all writes, the same order as chat and reassignment.
export async function hasPhotoParticipant(db: DatabaseTransaction, taskId: string, userId: string, lock = false) {
  if (lock) {
    await db.query("SELECT id FROM users WHERE id=$1 FOR SHARE", [userId]);
    await db.query("SELECT l.id FROM locations l JOIN tasks t ON t.location_id=l.id WHERE t.id=$1 FOR SHARE OF l",[taskId]);
    await db.query("SELECT d.id FROM divisions d JOIN tasks t ON t.responsible_division_id=d.id WHERE t.id=$1 FOR SHARE OF d",[taskId]);
    await db.query("SELECT ld.location_id FROM location_divisions ld JOIN tasks t ON t.location_id=ld.location_id AND t.responsible_division_id=ld.division_id WHERE t.id=$1 FOR SHARE OF ld",[taskId]);
  }
  return (await db.query(`SELECT 1 FROM tasks t JOIN users u ON u.id=$2 WHERE t.id=$1 AND ${TASK_CONVERSATION_PARTICIPANT_SQL}`,[taskId,userId])).rows.length === 1;
}
