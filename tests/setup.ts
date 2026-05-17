import "dotenv/config";

export const HAS_API_KEY = Boolean(process.env.ANTHROPIC_API_KEY);
