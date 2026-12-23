/** Whether the server made this username up for an account that has not chosen one ("Envoy 4821"). */
export function isGeneratedName(name: string): boolean {
  return /^Envoy \d{4,}$/.test(name);
}
