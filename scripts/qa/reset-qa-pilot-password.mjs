import { createClient } from '@supabase/supabase-js';

const projectUrl = 'https://dvhunjdjfvowkbtmmvsf.supabase.co';
const targetUserId = '1d0a5632-9ec2-415e-a00f-ae2eccedbe0b';
const targetEmail = 'qa+pilot2026qa@awfishub.test';

let input = '';
for await (const chunk of process.stdin) input += chunk;

try {
  const { secretKey, password } = JSON.parse(input);
  if (typeof secretKey !== 'string' || !secretKey || typeof password !== 'string' || password.length < 12) {
    throw new Error('Required secure input is missing or the password is shorter than 12 characters.');
  }

  const supabase = createClient(projectUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const { data: lookup, error: lookupError } = await supabase.auth.admin.getUserById(targetUserId);
  if (lookupError || !lookup?.user) throw new Error('Could not verify the target Auth account.');
  const user = lookup.user;
  if (user.id !== targetUserId || user.email?.toLowerCase() !== targetEmail || !user.email_confirmed_at || user.deleted_at) {
    throw new Error('The Auth account identity or verification state no longer matches the verified target.');
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, { password });
  if (updateError) throw new Error('Supabase rejected the password update. No further details are printed.');

  process.stdout.write('Password updated for the verified synthetic QA Pilot Auth account.\n');
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Password reset failed.'}\n`);
  process.exitCode = 1;
} finally {
  input = '';
}
