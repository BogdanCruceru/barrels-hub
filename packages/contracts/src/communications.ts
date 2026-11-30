import { z } from "zod";
import { roleCodes } from "./roles";

const ids = z
  .array(z.uuid())
  .max(2000)
  .transform((values) => [...new Set(values.map((id) => id.toLowerCase()))].sort());
export const recipientCriteria = z.strictObject({
  all: z.boolean(),
  people: ids,
  locations: ids,
  divisions: ids,
  roles: z.array(z.enum(roleCodes)).max(roleCodes.length),
});
export type RecipientCriteria = z.infer<typeof recipientCriteria>;
export const recipientApproval = z.strictObject({
  criteria: recipientCriteria,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  confirmedAll: z.boolean(),
});
const messageFields = {
  operationId: z.uuid(),
  body: z.string().trim().max(2000),
  media: z
    .array(z.uuid())
    .max(10)
    .refine((v) => new Set(v).size === v.length),
};
export const communicationWrite = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("FIRST"),
    ...messageFields,
    subject: z.string().trim().min(1).max(180),
    recipients: recipientApproval,
  }),
  z.strictObject({ kind: z.literal("REPLY"), ...messageFields }),
  z.strictObject({
    kind: z.literal("ADDED"),
    operationId: z.uuid(),
    recipients: recipientApproval,
    confirmedHistory: z.literal(true),
  }),
]);
export type CommunicationWrite = z.infer<typeof communicationWrite>;
export const communicationReadSelection = z.strictObject({
  threads: z.array(z.strictObject({
    id: z.uuid(),
    through: z.number().int().positive().max(2147483647),
  })).min(1).max(500),
});
export type CommunicationReadCutoff = z.infer<typeof communicationReadSelection>["threads"][number];
export const communicationPreference = z.strictObject({
  muted: z.boolean().optional(),
  archived: z.boolean().optional(),
  readThrough: z.number().int().min(0).max(2147483647).optional(),
});
export const communicationReservation = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["PDF", "PHOTO"]),
  filename: z.string().min(1).max(255),
  bytes: z.number().int().min(1).max(10485760),
});
export const communicationPreview = z.strictObject({
  criteria: recipientCriteria,
  conversationId: z.uuid().optional(),
  offset: z.number().int().min(0).max(1000000).default(0),
});
export interface DirectoryPerson {
  id: string;
  name: string;
}
export interface ParticipantReadPage {
  people: (DirectoryPerson & { hasUnread: boolean })[];
  recipients: number;
  upToDate: number;
}
export interface CommunicationPreview {
  people: DirectoryPerson[];
  total: number;
  fingerprint: string;
}
export interface MediaItem {
  id: string;
  kind: "PHOTO" | "PDF";
  filename: string;
  bytes: number;
  owner: string;
  at: string;
}
export interface CommunicationMessage {
  id: string;
  seq: number;
  author: string;
  authorId?: string;
  at: string;
  body: string | null;
  kind: "FIRST" | "REPLY" | "ADDED";
  added: string[];
  media: MediaItem[];
}
// Only opaque delivery metadata leaves the participant-scoped foreground query.
export interface CommunicationSignal {
  id: string;
  key: string;
  conversationId: string;
  at: string;
  alreadyRead?: boolean;
}
export interface CommunicationSummary {
  id: string;
  subject: string;
  creator: string;
  lastSeq: number;
  at: string;
  participants: number;
  muted: boolean;
  archived: boolean;
  unread: number;
  lastRead: number;
  excerpt: string;
  photoCount?: number;
  pdfCount?: number;
}
