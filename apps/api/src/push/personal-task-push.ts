import type { DatabaseTransaction } from "../database/database.service";
import { webPushDeliveryEnabled, webPushTtlSeconds } from "./push-delivery.config";
import { personalTaskPushEventTypes, taskPushNotificationUrl, type PersonalTaskNoticeType } from "./push-delivery.types";

// Called in the transaction that creates these specific Inbox rows. The worker
// never derives personal Push intents from historical Inbox or lifecycle data.
export async function enqueuePersonalTaskPush(
  tx: DatabaseTransaction,
  taskId: string,
  type: PersonalTaskNoticeType,
  noticeIds: readonly string[],
): Promise<void> {
  if (!noticeIds.length || !webPushDeliveryEnabled(process.env.WEB_PUSH_DELIVERY_ENABLED)) return;
  // PostgreSQL's integer interval multiplier and Web Push TTL are bounded at int32.
  const ttlSeconds = Math.min(webPushTtlSeconds(process.env.PUSH_TTL_SECONDS), 2_147_483_647);
  await tx.query(
    `INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
     SELECT gen_random_uuid(),n.task_id,$4::text,n.created_at,jsonb_build_object(
       'v',1,'type',n.notification_type,'taskId',n.task_id,'url',$5::text,
       'recipientUserId',n.payload->>'recipientUserId','sourceEventId',n.id,
       'expected',jsonb_build_object('kind','TASK_NOTICE',
         'expiresAt',n.created_at + ($6::int * interval '1 second'))
     ),'push.task.notice:'||n.id::text
     FROM manager_notifications n
     WHERE n.id=ANY($1::uuid[]) AND n.task_id=$2 AND n.notification_type=$3
     ON CONFLICT(deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING`,
    [
      [...noticeIds], taskId, type, personalTaskPushEventTypes[type],
      taskPushNotificationUrl(type, taskId), ttlSeconds,
    ],
  );
}
