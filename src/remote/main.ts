import '../polyfills.js'
import { createApp } from './app.js'
import { RealGoogleAuth } from './google.js'

function required(name: string): string {
  const v = process.env[name]?.trim()
  if (!v) { console.error(`Hiányzó környezeti változó: ${name}`); process.exit(1) }
  return v
}

const clientId = required('GOOGLE_CLIENT_ID')
const allowedEmails = (process.env.ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
const allowAnyAccount = process.env.ALLOW_ANY_GOOGLE_ACCOUNT === 'true'
if (!allowedEmails.length && !allowAnyAccount) {
  console.error('Add meg az ALLOWED_EMAILS változót (vesszővel elválasztott e-mail-címek), vagy ALLOW_ANY_GOOGLE_ACCOUNT=true.')
  process.exit(1)
}

const app = createApp({
  publicUrl: required('PUBLIC_URL'),
  tokenKey: required('TOKEN_KEY'),
  allowedEmails,
  allowAnyAccount,
  picker: process.env.GOOGLE_API_KEY && process.env.GOOGLE_PROJECT_NUMBER
    ? { apiKey: process.env.GOOGLE_API_KEY, appId: process.env.GOOGLE_PROJECT_NUMBER, clientId }
    : undefined,
}, { google: new RealGoogleAuth(clientId, required('GOOGLE_CLIENT_SECRET')) })

const port = Number(process.env.PORT ?? 8080)
app.listen(port, () => console.log(`Egészség-wiki felhős szerver: :${port}`))
