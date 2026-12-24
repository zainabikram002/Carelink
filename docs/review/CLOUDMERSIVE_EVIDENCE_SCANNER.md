# Cloudmersive evidence scanner rollout

## Contract

`a-evidence-scan` accepts an authenticated service-role request containing only raw PDF, JPEG, or PNG bytes. It checks the request length, MIME, signature, and SHA-256 before forwarding the bytes to Cloudmersive `POST https://api.cloudmersive.com/virus/scan/file` as multipart field `inputFile`, with `Apikey` from `CLOUDMERSIVE_API_KEY`. It returns `{ clean: true, sha256 }` only when the provider returns HTTP success, JSON, and boolean `CleanResult: true`. A provider detection returns a rejection; key errors, rate limits, timeouts, and malformed responses return unavailable. There is no local fallback or retry.

The public doctor onboarding validates the same 3,500,000-byte maximum. The Edge Function independently enforces it. The corrective migration sets the private `a-doctor-evidence` Storage bucket to the same limit and preserves PDF/JPEG/PNG restrictions.

Malware scanning does not verify that a licence is authentic or authorize a doctor. Manual credential review and the separate enrollment/evidence gates remain required.

## Deployment checklist

1. Create a Cloudmersive free API key in the team's owned account. Current free-tier terms list 600 API calls per month, one call per second, one concurrent request, and a maximum file size of 3.5 MB. The free tier is an evaluation service with lower availability. Each doctor application scans three files, so budget roughly 200 complete applications/month before other API use.
2. Add the key to Supabase Edge Function secrets as `CLOUDMERSIVE_API_KEY`. Keep `CARELINK_SCAN_ENABLED=false` while configuring. Do not set a Vite variable or commit the key.
3. Deploy the migration and `a-evidence-scan` function using the reviewed branch. Deploy the doctor-enrollment function with it so its staging timeout and file limit match.
4. Test through a non-production Supabase project first. Use a valid synthetic PDF/image for a clean result. Put the standard EICAR test string in a synthetic PDF that begins with a PDF signature, so the CareLink signature check allows the scanner to forward it; expect `CleanResult: false` and no upload. Send a body over 3,500,000 bytes and expect rejection before the provider call. Use an invalid Cloudmersive key only in that test project, and expect an unavailable result. Also exercise a simulated timeout, 429, malformed JSON, and wrong service-role bearer.
5. Confirm `a-doctor-enrollment` does not write any Storage object when a scan fails. Keep the hosted scan and enrollment gates closed until the evidence above passes.
6. After team review, store the valid key and enable `CARELINK_SCAN_ENABLED=true` only when the connected deployment and privacy decision are approved. Recheck the clean synthetic, EICAR, oversize, and wrong-key cases against the deployed endpoint. Never upload a real licence as a scanner smoke test.
7. After confirming the deployed Edge Function no longer references it, remove the obsolete `CARELINK_SCAN_WORKER_TOKEN` secret. Keep the new Cloudmersive key and internal Supabase service-role secret.

## Manual Supabase deployment

From the reviewed repository checkout:

1. In Supabase Dashboard → Edge Functions → Secrets, add `CLOUDMERSIVE_API_KEY` and paste the key directly into the secret field. Do not put it in the repository, Vite variables, a command line, shell history, or a screenshot. Do not use the service-role key as the Cloudmersive key.
2. From the reviewed repository checkout, run `supabase db push`.
3. Deploy the functions with `supabase functions deploy a-evidence-scan` and `supabase functions deploy a-doctor-enrollment`.
4. Leave `CARELINK_SCAN_ENABLED=false` until the tests above pass, then enable it only after team review and the privacy decision.

## Privacy and availability

Document bytes leave Supabase and are sent to Cloudmersive's North America public endpoint. Its product page describes in-memory/stateless processing, but this is still an external processor and requires the team's privacy and data-handling approval before any real professional evidence is sent. Synthetic demo documents are the only test material. The free tier's monthly quota and one-request concurrency can cause fail-closed enrollment errors; it does not justify accepting unscanned files.
