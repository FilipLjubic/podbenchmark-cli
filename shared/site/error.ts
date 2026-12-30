export class SiteDataError extends Error {
  constructor(
    readonly code: "invalid_input" | "not_found" | "unavailable",
    message: string
  ) {
    super(message);
    this.name = "SiteDataError";
  }
}
