// Start the v22 reader with normal text and operational photos, while freezing chat photo writes and cleanup.
process.env.API_SCHEMA_POLICY = "verify";
process.env.TASK_CONVERSATION_PHOTOS_ENABLED = "false";
void import("./main.js");
