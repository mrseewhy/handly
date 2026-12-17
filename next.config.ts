import type { NextConfig } from "next";
import { SERVER_ACTION_BODY_LIMIT_BYTES } from "./lib/attachments-config.ts";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Ticket and reply attachments are sent through server actions, whose
      // default 1 MB body limit rejected any file over 1 MB. Derived from the
      // attachment budget so the two cannot drift apart.
      bodySizeLimit: SERVER_ACTION_BODY_LIMIT_BYTES,
    },
  },
};

export default nextConfig;
