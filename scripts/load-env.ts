import { config } from "dotenv";

export function loadLocalEnvironment() {
  config({ path: ".env.local", quiet: true });
}
