// Request bodies are parsed JSON, so a field can arrive as an object such as
// {"$gt": ""}, which MongoDB would run as a query instead of comparing it.
export const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;
