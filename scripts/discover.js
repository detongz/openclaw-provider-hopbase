import { discoverModels } from "../models.js";

const keyName = process.argv.includes("--claude") ? "HOPBASE_CLAUDE_API_KEY" : "HOPBASE_API_KEY";
try {
  const ids = await discoverModels(process.env[keyName]);
  console.log(JSON.stringify(ids, null, 2));
} catch (error) {
  console.error(keyName, error.message);
  process.exitCode = 1;
}
