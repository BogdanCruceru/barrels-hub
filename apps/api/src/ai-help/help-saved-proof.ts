import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { aiHelpSavedCapsuleSchema, aiHelpSavedSnapshotSchema, type AiHelpSavedSnapshot } from "@barrels/contracts";

// Capsules attest the exact API-authored snapshot. A capsule alone never authorizes replay.
export class SavedConversationProof {
  constructor(private readonly key: Buffer, private readonly instance: string) {}

  private scope(ownerId: string) {
    return Buffer.from(JSON.stringify(["barrels-ai-saved-v1", this.instance, ownerId]));
  }

  seal(ownerId: string, value: AiHelpSavedSnapshot): string | undefined {
    const snapshot = aiHelpSavedSnapshotSchema.safeParse(value);
    if (!snapshot.success) return;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(this.scope(ownerId));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(snapshot.data), "utf8"), cipher.final()]);
    const capsule = "v1." + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
    return aiHelpSavedCapsuleSchema.safeParse(capsule).success ? capsule : undefined;
  }

  open(ownerId: string, capsule: string): AiHelpSavedSnapshot | undefined {
    if (!aiHelpSavedCapsuleSchema.safeParse(capsule).success) return;
    const wire = Buffer.from(capsule.slice(3), "base64url");
    if (wire.length <= 28) return;
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, wire.subarray(0, 12));
      decipher.setAAD(this.scope(ownerId));
      decipher.setAuthTag(wire.subarray(12, 28));
      const plaintext = Buffer.concat([decipher.update(wire.subarray(28)), decipher.final()]).toString("utf8");
      const result = aiHelpSavedSnapshotSchema.safeParse(JSON.parse(plaintext));
      if (result.success) return result.data;
    } catch { /* Authentication, old keys and incompatible snapshots fail closed. */ }
  }
}
