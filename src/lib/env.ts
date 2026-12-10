// Central access to environment variables. Throws a clear error when one is missing.
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable: ${name}`);
  return v;
}

export const env = {
  supabaseUrl: () => req('NEXT_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: () => req('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
  supabaseServiceKey: () => req('SUPABASE_SERVICE_ROLE_KEY'),
  anthropicKey: () => req('ANTHROPIC_API_KEY'),
  anthropicModel: () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  googleClientId: () => req('GOOGLE_CLIENT_ID'),
  googleClientSecret: () => req('GOOGLE_CLIENT_SECRET'),
  appUrl: () => req('APP_URL').replace(/\/$/, ''),
  appSecret: () => req('APP_SECRET'),
  cronSecret: () => req('CRON_SECRET'),
  senderEmail: () => process.env.SENDER_EMAIL || 'sales@zydoo.ai',
  telegramToken: () => process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: () => process.env.TELEGRAM_CHAT_ID || '',
};
