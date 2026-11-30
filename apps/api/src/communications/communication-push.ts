import type { DatabaseTransaction } from "../database/database.service";

// Publications hold the conversation row lock. A dispatcher locks that same row before
// deciding eligibility. A later publisher therefore either joins the open minute or creates the next one.
export async function queueCommunicationPush(
  tx: DatabaseTransaction,
  id: string,
  author: string,
  message: string,
  seq: number,
) {
  await tx.query(
    `WITH boundary AS MATERIALIZED (SELECT date_trunc('minute',created_at)+interval '1 minute' AS until FROM communication_messages WHERE id=$3),
    eligible AS MATERIALIZED (
      SELECT p.user_id,s.id AS subscription FROM communication_participants p JOIN users u ON u.id=p.user_id AND u.active
      JOIN push_subscriptions s ON s.user_id=u.id AND s.active AND (s.expiration_time IS NULL OR s.expiration_time>now())
      WHERE p.conversation_id=$1 AND p.user_id<>$2 AND NOT p.muted),
    events AS (
      INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
      SELECT gen_random_uuid(),$1,'push.communication.message',now(),jsonb_build_object('v',1,'type','COMMUNICATION_MESSAGE',
        'conversationId',$1::uuid,'recipientUserId',u.user_id,'sourceEventId',$3::uuid,'url','/communications/'||$1::text,
        'expected',jsonb_build_object('kind','COMMUNICATION','firstSeq',$4::int,'until',b.until)),
        'communication:'||$1::text||':'||u.user_id||':'||extract(epoch from b.until)::bigint
      FROM (SELECT DISTINCT user_id FROM eligible) u CROSS JOIN boundary b
      ON CONFLICT(deduplication_key) WHERE deduplication_key IS NOT NULL DO UPDATE SET aggregate_id=excluded.aggregate_id
      RETURNING id,payload->>'recipientUserId' AS recipient)
    INSERT INTO push_deliveries(outbox_event_id,subscription_id,available_at)
    SELECT e.id,s.subscription,b.until FROM events e JOIN eligible s ON s.user_id=e.recipient::uuid CROSS JOIN boundary b
    ON CONFLICT(outbox_event_id,subscription_id) DO NOTHING`,
    [id, author, message, seq],
  );
}
