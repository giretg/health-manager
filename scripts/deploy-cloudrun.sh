#!/usr/bin/env bash
# Egészség-wiki telepítése a saját Google Cloud projektedbe (Cloud Run).
# Használat: PROJECT_ID=... GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... ALLOWED_EMAILS=te@gmail.com ./scripts/deploy-cloudrun.sh
# Részletes útmutató: docs/FELHO.md
set -euo pipefail
: "${PROJECT_ID:?Add meg a PROJECT_ID-t}"
: "${GOOGLE_CLIENT_ID:?Add meg a GOOGLE_CLIENT_ID-t}"
: "${GOOGLE_CLIENT_SECRET:?Add meg a GOOGLE_CLIENT_SECRET-et}"
: "${ALLOWED_EMAILS:?Add meg az ALLOWED_EMAILS-t (vesszővel elválasztva)}"
REGION="${REGION:-europe-west1}"
SERVICE="${SERVICE:-egeszseg-wiki}"

gcloud config set project "$PROJECT_ID" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com drive.googleapis.com picker.googleapis.com

secret() { # név érték
  if gcloud secrets describe "$1" >/dev/null 2>&1; then
    printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
  else
    printf '%s' "$2" | gcloud secrets create "$1" --data-file=- --replication-policy=automatic >/dev/null
  fi
}
# A tokenkulcs csak egyszer jön létre; cseréje minden felhasználót kijelentkeztet.
gcloud secrets describe hw-token-key >/dev/null 2>&1 || secret hw-token-key "$(openssl rand -base64 32)"
secret hw-google-client-secret "$GOOGLE_CLIENT_SECRET"

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
gcloud secrets add-iam-policy-binding hw-token-key --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null
gcloud secrets add-iam-policy-binding hw-google-client-secret --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null

# Az első telepítésnél még nem ismert a szolgáltatás címe: utána frissítjük.
URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)
# „;” az elválasztó, mert az ALLOWED_EMAILS vesszőt tartalmazhat.
ENV_VARS="GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID};ALLOWED_EMAILS=${ALLOWED_EMAILS};PUBLIC_URL=${URL:-https://placeholder.invalid};GOOGLE_PROJECT_NUMBER=${PROJECT_NUMBER}"
if [ -n "${GOOGLE_API_KEY:-}" ]; then ENV_VARS="${ENV_VARS};GOOGLE_API_KEY=${GOOGLE_API_KEY}"; fi

# Egy példány: a felhasználónkénti sorba állítás és az engedélykódok egyszeri felhasználása
# példányon belül érvényes. Egy család kiszolgálásához ez bőven elég (80 párhuzamos kérés).
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --memory 1Gi --cpu 1 --min-instances 0 --max-instances 1 --concurrency 80 --timeout 300 \
  --set-env-vars "^;^${ENV_VARS}" \
  --set-secrets "TOKEN_KEY=hw-token-key:latest,GOOGLE_CLIENT_SECRET=hw-google-client-secret:latest"

NEW_URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')
if [ "$NEW_URL" != "${URL:-}" ]; then
  gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars "PUBLIC_URL=${NEW_URL}" >/dev/null
fi
echo
echo "Kész: ${NEW_URL}"
echo "Google OAuth kliens engedélyezett átirányítási címe: ${NEW_URL}/oauth/google/callback"
echo "Claude egyéni connector címe: ${NEW_URL}/mcp"
