# Releasing NarraLeaf Studio

English | [简体中文](RELEASING.zh-CN.md)

A release takes three steps: a tag builds a draft, the update feeds are signed, and a second run of the release workflow publishes it. **Pushing the tag alone publishes nothing.**

An installed Studio reads an update only from a feed (`latest.yml`, `latest-mac.yml`) signed by a key compiled into it; a feed that fails the check is refused with an error and nothing is downloaded. The private key is kept offline, so CI cannot sign. The release therefore waits as a draft until someone who holds a key has signed it.

The workflow is [.github/workflows/release.yml](.github/workflows/release.yml). The tagged commit decides which version of that file runs.

## Before the tag

- The same version is in all four manifests: `package.json`, `src/main/package.json`, `src/renderer/apps/package.json` and `packages/plugin-types/package.json`. `src/shared/studioVersion.test.ts` fails when they differ.
- `develop` has been merged into `master` through a pull request, and `verify` is green on `master`.
- The tag is `v` followed by that version, exactly. A version with a suffix (`2.0.0-Beta`) is released as a pre-release.

## Steps

1. **Push the tag.** Anyone with push access.

    ```
    git tag vX.Y.Z origin/master
    git push origin vX.Y.Z
    ```

    The workflow builds the Windows x64 and macOS arm64 installers and attaches them to a **draft** release. A draft is invisible outside the repository, and no installed Studio is offered it. The run's summary carries a notice with the command for step 3.

2. **Sign the feeds.** Someone who holds an update key.

    ```
    gh release download vX.Y.Z -R NarraLeaf/NarraLeaf-Studio -p "latest*.yml" -D <dir>
    node scripts/sign-update-manifest.mjs sign --key <private key file> <dir>/latest.yml <dir>/latest-mac.yml
    gh release upload vX.Y.Z <dir>/latest.yml.sig <dir>/latest-mac.yml.sig -R NarraLeaf/NarraLeaf-Studio
    ```

    When the key has a passphrase, the script asks for it in the terminal. It never writes the key anywhere.

3. **Publish.** Anyone with push access.

    ```
    gh workflow run release.yml -R NarraLeaf/NarraLeaf-Studio --ref vX.Y.Z -f publish=true
    ```

    The `publish` job checks both signatures the way an installed Studio will, and only then takes the release out of draft. The copy to GitCode and the `narraleaf-studio` types package on npm follow it. The same run can be started from the Actions page: Run workflow, choose the tag, tick `publish`.

A run started by hand without `publish` is a trial build: it produces installers as run artifacts and touches no release.

## Who can sign

The keys Studio trusts are listed in [updateManifestKeys.ts](src/main/app/application/managers/updateManifestKeys.ts); there can be several. A private key never enters the repository or CI, and is never sent over chat or email.

A maintainer who needs to sign makes a key of their own and adds its public half to that list through a pull request, instead of asking for someone else's key:

```
openssl genpkey -algorithm ed25519 -aes-256-cbc -out <private key file>
node scripts/sign-update-manifest.mjs public-key --key <private key file>
```

The second command prints the line to paste into the list. A new key is trusted only by the version that first contains it and by later ones, so:

- the version that adds a key is still signed with a key that was already listed;
- later versions are best signed with both (`--key` given twice), so that older and newer installations both accept them.

To check a key once it is in the list, from a checkout that contains the change:

```
node scripts/sign-update-manifest.mjs keys
node scripts/sign-update-manifest.mjs sign --key <private key file> <any file>
node scripts/sign-update-manifest.mjs verify <any file>
```

`keys` prints the fingerprint of every key the checkout trusts. The new key's fingerprint, which `public-key` printed after `//`, must be among them. `sign` refuses a key that is not in the list, so a signature it writes and `verify` accepts shows that the entry matches the private key. Each key stays on a line of its own, as `public-key` prints it; the tests in `updateManifestSignature.test.ts` reject a malformed or repeated entry, and a list of more than three keys.

## After publishing

- The release is no longer a draft. A stable version is marked Latest; a version with a suffix is marked Pre-release.
- The release holds eight files: the `.exe`, the `.dmg`, a `.blockmap` for each, `latest.yml`, `latest-mac.yml`, `latest.yml.sig` and `latest-mac.yml.sig`.
- The GitCode mirror holds the same files. In Beijing's daytime the copy often runs out of time; a nightly run finishes it, and "Mirror to GitCode" can be run by hand.
- `narraleaf-studio` on npm shows the new version.

Anyone can check the signatures from a checkout of the tag, without a private key:

```
node scripts/sign-update-manifest.mjs verify <dir>/latest.yml <dir>/latest-mac.yml
```

## When something goes wrong

The step most easily forgotten is the third: without it the release stays a draft, and nothing reports an error.

| What you see | Cause | What to do |
| --- | --- | --- |
| The release stays a draft | Step 3 was not run | Check both `.sig` files are attached, then run `publish` |
| `publish` stops at "Require a release tag" | It was started from a branch | Start it again with `--ref vX.Y.Z` |
| `publish` stops at "Check the feeds are signed" | A `.sig` is missing, or the tag build ran again after signing | Download the feeds again, sign, upload with `--clobber`, run `publish` |
| The tag build stops at "Check the update keys" | The list of public keys is empty | Restore the keys in `updateManifestKeys.ts` and release again |
| Re-running the tag build fails with "already published" | A published release's files are not replaced | Cut a new version |
| Someone pressed Publish on the release page | The signature check, the GitCode copy and the types package were skipped | Make sure the feeds are signed, then run step 3 |
| The `plugin-types` job fails | The npm publish failed; the release itself is out | `gh run rerun <run id> --failed` re-runs only that job |
| Users report "not signed" or "invalid signature" | A published release lacks a `.sig`, or a feed was replaced | Sign and upload again; find out why the feed changed |

Re-running the tag build while the release is still a draft is allowed. It replaces the files and removes the old `.sig` files, so the feeds must be signed again.
