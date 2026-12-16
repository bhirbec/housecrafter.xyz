/** Local-storage key under which a signed-in account's house is saved. */
export function houseStorageKey(clerkUserId: string): string {
  return `housecrafter:house:${clerkUserId}`;
}
