import { serve } from "inngest/next";
import { inngest } from "@/lib/jobs/client";
import { functions } from "@/inngest/functions";

// Inngest calls this route to run functions; requests are verified with INNGEST_SIGNING_KEY.
export const { GET, POST, PUT } = serve({ client: inngest(), functions: functions() });
