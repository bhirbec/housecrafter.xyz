const key: unknown = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

/** The Clerk publishable key, or null when the build was not given one. */
export const clerkPublishableKey: string | null =
  typeof key === "string" && key.trim() !== "" ? key.trim() : null;
