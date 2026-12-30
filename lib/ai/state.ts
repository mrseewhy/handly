/**
 * Whether AI is on for a workspace, and what staff are told when it is not.
 * Pure: used by the DAL, server actions and client components alike.
 */
export type AiState = "on" | "off" | "unavailable";

/** The server's key comes first: a workspace can't switch on what isn't there. */
export function aiState(configured: boolean, enabledByWorkspace: boolean): AiState {
  if (!configured) return "unavailable";
  return enabledByWorkspace ? "on" : "off";
}

export const AI_OFF_MESSAGE: Record<Exclude<AiState, "on">, string> = {
  off: "AI is switched off for this workspace. An owner or admin can turn it on under AI in the menu.",
  unavailable: "AI isn't available on Handly right now. Everything else works as usual.",
};
