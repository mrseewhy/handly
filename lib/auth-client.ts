"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser auth client. Calls go to /api/auth/* on the current workspace's host
 * (see app/api/auth/[...all]/route.ts).
 */
export const authClient = createAuthClient();

export const { signIn, signUp, signOut, useSession } = authClient;
