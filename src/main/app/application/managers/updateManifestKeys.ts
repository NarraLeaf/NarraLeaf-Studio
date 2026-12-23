/**
 * The public keys an update manifest (`latest.yml`, `latest-mac.yml`) must be signed by before
 * Studio reads it. See `updateManifestSignature.ts` for the check and
 * `scripts/sign-update-manifest.mjs` for the tool that signs.
 *
 * Each entry is one Ed25519 public key: the 32 raw bytes in base64, on a line of its own, which is
 * what `node scripts/sign-update-manifest.mjs public-key --key <private key>` prints. The private
 * halves are never in this repository, in CI, or on any machine that builds a release.
 *
 * A manifest signed by any one of these is accepted, which is what makes replacing a key possible:
 * add the new key here one release before the first release signed with it, and remove the old key
 * only once no supported version still depends on it. A Studio from before the new key was added
 * cannot read a manifest signed with it alone, so while such versions are still in use, sign with
 * both keys (the signing tool takes `--key` more than once).
 *
 * With no key here Studio refuses every update. `release.yml` fails a tag build in that state, so
 * no such Studio is published.
 *
 * The signing tool reads this file as text: keep one quoted key per line inside the brackets.
 */
export const UPDATE_MANIFEST_PUBLIC_KEYS: readonly string[] = [
    "k+19wGwK3bw55tupAiP+JyF/BmOkQFTko+i6gdjz17A=", // c5d5abd3
];
