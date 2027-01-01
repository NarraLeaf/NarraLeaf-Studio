/** `build` - production build dialog, platform/format labels, and status toasts. */
export const build = {
    railAttention: {
        warning: "Something in this section needs a look",
        error: "Something in this section stops the build",
    },
    dialog: {
        title: "Build for distribution",
        start: "Build",
        runningTitle: "Build in progress",
        runningBody: "A build is already running for this project. Its progress is in the console.",
        viewConsole: "View console",
        cancelBuild: "Cancel build",
        cancelBuildConfirm: "Cancel the build in progress?",
        cancelBuildDetail: "What has been built so far is discarded and the build starts over next time.",
    },
    platform: {
        windows: "Windows",
        macos: "macOS",
        linux: "Linux",
        web: "Web",
        player: "NarraLeaf Player",
        android: "Android",
        ios: "iOS",
    },
    unavailable: {
        windows: "Cannot build Windows apps on this machine.",
        macos: "Cannot build macOS apps on this machine.",
        linux: "Cannot build Linux apps on this machine.",
        web: "Web builds are available on every machine.",
        player: "Player packages are available on every machine.",
        android: "Android builds are available on every machine.",
        ios: "iOS builds are available on every machine.",
    },
    // A format a platform offers that this machine cannot produce, shown on its greyed-out chip.
    formatUnavailable: {
        windows: "Not available on this machine.",
        macos: "Requires a Mac.",
        linux: "Not available on Windows.",
        web: "Not available on this machine.",
        player: "Not available on this machine.",
        android: "Not available on this machine.",
        ios: "Not available on this machine.",
    },
    format: {
        zip: "Portable ZIP",
        nsis: "Installer",
        dmg: "Disk image",
        appimage: "AppImage",
        dir: "Folder",
        nlgame: "NarraLeaf Player game",
        apk: "APK",
        aab: "AAB",
        ipa: "IPA",
        "android-project": "Android project (Gradle)",
    },
    outputDir: "Output folder",
    chooseFolder: "Choose folder…",
    // The rail. Six of these name a section a finding can be filed against; `variant` names the page
    // that picks which edition every other page describes, and is shown only for a project that has
    // an edition to pick. `plugins` is shown only where an installed plugin asks for a value.
    section: {
        variant: "Variant",
        targets: "Targets",
        identity: "Identity",
        // Short enough for the rail; the section itself covers protection too.
        content: "Content",
        // The values plugins ask for. What ships is listed under Content, which is a different fact.
        plugins: "Plugins",
        signing: "Signing",
        output: "Output",
    },
    arch: {
        label: "Architecture",
        x64: "Intel / AMD (x64)",
        arm64: "ARM (arm64)",
        universal: "Universal",
    },
    // The first page: which edition is being built, and what that edition comes to.
    variant: {
        // Beside a value the selected variant does not state, so a reading that matches the App page
        // says why on the same line that an overridden one does.
        inherited: "From the project",
        // Where this variant's story stops. Counted from the cut points naming it, so the release
        // variant - which no cut point can name - always reads as the whole story.
        boundary: "Story end",
        endsNever: "Plays to the end of the story.",
        endsAt: {
            one: "Ends at {count} cut point. Nothing after it is in this build.",
            other: "Ends at {count} cut points. Nothing after them is in this build.",
        },
        variantRows: {
            one: "{count} row reads the variant and can differ between builds.",
            other: "{count} rows read the variant and can differ between builds.",
        },
        blocking: "Blocking this build",
        blockingNone: "Nothing is blocking this build.",
    },
    identity: {
        // Names the choice made on the first page, and labels the list that makes it.
        variant: "Build variant",
        // Sits beside a reading the selected variant states rather than inherits, so a value that
        // differs from the App page has its reason on the same line.
        fromVariant: "From the build variant",
        version: "Version",
        productName: "Product name",
        productNameSource: "From the project name",
        appId: "App ID",
        playerGameId: "Player game id",
        copyright: "Copyright",
        icons: "Icons",
        iconsHint: "Click an icon to change it in Project ▸ App",
        iconUnset: "Not set",
        // What an empty version or copyright reads as. The section only reports these now, so a blank
        // field has to say it is blank rather than look like a control waiting for input.
        notSet: "Not set",
        editInProject: "Edit in Project ▸ App",
    },
    content: {
        protection: "Asset protection",
        protectionOn: "Assets are encrypted in desktop builds.",
        protectionOff: "Assets ship unencrypted.",
        plugins: "Bundled plugins",
        pluginsNone: "No plugins are bundled with this game.",
        pluginsRescanUnavailable: "The plugin list cannot be rescanned in this window.",
        locales: "Bundled languages",
        localesNone: "No localization is set up. The game ships in one language.",
        localeSource: "{name} (source)",
        network: "Network policy",
        networkPolicyName: {
            off: "No network",
            allowlist: "Allowlist",
            any: "Any address",
        },
        networkPolicy: {
            off: "The packaged game refuses every HTTP and HTTPS request.",
            allowlist: "The packaged game reaches only the addresses on the project allowlist.",
            any: "The packaged game can reach any address over HTTP or HTTPS.",
        },
        // Media a platform ticked on Targets cannot play. {names} is the first few file names.
        mediaGap: {
            someSafari: {
                one: "{names} does not play in some versions of Safari ({platforms}).",
                other: "{count} files do not play in some versions of Safari ({platforms}): {names}",
            },
            never: {
                one: "{names} does not play on {platforms}.",
                other: "{count} files do not play on {platforms}: {names}",
            },
        },
        // Overlay clips (/vfx) whose transparency a platform ticked on Targets does not draw.
        opaqueOverlay: {
            one: "{names} loses its transparency in Safari and covers the stage ({platforms}).",
            other: "{count} overlay clips lose their transparency in Safari and cover the stage ({platforms}): {names}",
        },
    },
    /**
     * The plugins page. Field labels and descriptions come from the plugin's manifest, so the only
     * words here are the ones about a secret, which is the one value the page cannot show.
     */
    pluginConfig: {
        secretUnset: "Not set",
        // While the vault has not answered yet. "Set" is all that is known then; either of the two
        // readings below would be a claim that withdraws itself a moment later.
        secretSet: "Set",
        secretHere: "Set on this machine",
        secretElsewhere: "Set on another machine; its value is not here",
        secretEnter: "Enter a new value",
        clear: "Clear",
        secretFailed: "The value could not be stored on this machine.",
    },
        patch: {
            title: "Export patch",
            // What this dialog is exporting. Only offered where the project has DLC to offer.
            kindLabel: "Export",
            kindPatch: "Patch",
            // Stated rather than picked: the DLC record says which build it loads into, and a
            // second place to say it is a second place for the two to disagree.
            dlcVariantHint: "Set on the DLC in Project \u25B8 App.",
            dlcOutputHint: "Written as {file}, in the DLC folder beside the path above.",
            // The first question: which build this file installs into, and how that build is
            // arrived at. Building it here is the answer for an edition upgrade or a DLC; naming a
            // folder is the answer for a fix to something that already shipped.
            baselineModeLabel: "Build this patch updates",
            baselineModeVariant: "Built as part of this export",
            baselineModeArtifact: "An existing build folder",
            baselineModeVariantHint: "The variant below is built first, and the patch carries what differs from it.",
            baselineModeArtifactHint: "The patch carries only what differs from that folder.",
            targetLabel: "Variant it installs into",
            targetHint: "A patch opens only in builds of the variant it was exported for.",
            artifactLabel: "Build folder",
            artifactPlaceholder: "Leave empty to include the whole game",
            artifactReading: "Reading the build\u2026",
            // Two spellings rather than a placeholder for an absent version: a build made before
            // the project had one would otherwise read as a product called "Skeleton \u2014".
            artifactRead: "{product}, built {date}",
            artifactReadVersioned: "{product} {version}, built {date}",
            artifactVariantStated: "Read from the build folder.",
            artifactVariantUnknown: "This build does not state its variant. Select it below.",
            // A build made before the project had a key. Stated, not refused: the export still runs.
            artifactNoKey: "This build was made without a distribution key. The game ignores any patch exported for it.",
            artifactVariantMismatch: "This build is {build}. The DLC attaches to {variant}.",
            artifactWholeGame: "The patch includes the whole game.",
            /** The second question: whose content goes in. Only asked where a project has variants. */
            contentLabel: "Variant the content comes from",
            contentHint: "The scenes, variant conditions and art of this variant go into the patch.",
            sameVariant: "The content and the build it updates are the same variant. The patch carries no changes.",
            // The same fact for a project with one variant, where the content field is not drawn.
            sameProject: "The build it updates is made from the current project. The patch carries no changes. For a build already released, choose An existing build folder.",
            outputLabel: "Save as",
            nameLabel: "Name",
            namePlaceholder: "Shown in the game's log",
            layerLabel: "Layer",
            layerHint: "Where two patches change the same thing, the higher layer applies over the lower one.",
            browse: "Browse…",
            // Why the export cannot start, shown beside the button rather than on it - a disabled
            // control takes no pointer events, so a tooltip there reaches nobody.
            blocked: {
                output: "Choose where to write the file.",
                reading: "Reading the build folder.",
                artifact: "That folder holds no build of this game.",
                artifactAccess: "Choose that folder with Browse to read it.",
                dlcBaseline: "Select the build this DLC adds to.",
                dlcVariant: "That build is not the variant this DLC attaches to.",
            },
            exportAction: "Export",
            busy: "A build is already running.",
            noKey: "This project has no distribution key. Create one, then build the game again. Only builds produced after the key exists accept patches.",
            // The notification carries the way there, so the message above no longer has to
            // name the page.
            noKeyAction: "Open the Project page",
        },
    signing: {
        empty: "Select a target that can be signed.",
        // Filed under "linux" in the project config, but it is not about Linux:
        // the signatures sit beside every artifact the build writes.
        detached: "Detached signatures",
        none: "Not signed",
        missing: "Missing on this machine",
        import: "Import…",
        // The dialog reports the selection; choosing and importing happen in the panel.
        editInProject: "Manage in Project ▸ Settings",
        remove: "Remove from this machine",
        removeConfirm: "Remove {label} from this machine?",
        removeConfirmDetail: "Its key material is deleted from this machine. Projects that use it build unsigned until it is imported again.",
        removeAction: "Remove",
        chooseFile: "Choose…",
        noFile: "None",
        expires: "Expires {date}",
        expired: "Expired {date}",
        certUnsupported: "Studio cannot open this container format.",
        certUnreadable: "The certificate could not be read.",
        alias: "Key {alias}",
        keyId: "Key {keyId}",
        azure: "{account} / {profile}",
        importTitle: "Import for {platform}",
        importAction: "Import",
        aliasLocked: "Enter the keystore password",
        aliasEmpty: "No signing key in this keystore",
        keyPasswordSame: "Same as the keystore password",
        macIdentityLoading: "Reading the keychain…",
        macIdentityEmpty: "No code-signing certificate in this Mac's keychain. Install one in Keychain Access, or import a certificate file.",
        macIdentityNotDeveloperId: "not for distribution",
        notarized: "Notarized with Apple",
        notNotarized: "Not notarized; Gatekeeper warns players on first launch",
        // Electron can only verify app.asar on signed Windows and macOS builds.
        linuxIntegrity: "Linux builds are never integrity-checked, signed or not: anyone holding one can alter its game files and read the packed content",
        fingerprint: "Fingerprint {fingerprint}",
        generateKey: "Generate new key…",
        generateKeyTitle: "Save the Player publisher key",
        generateKeyHint: "Studio saves the private key where you choose, as your backup, then adds it to this machine's vault. Keep that file safe: installed copies of your games pin this key, and replacing it shows every player a warning on the next update.",
        generateKeyNeedsLabel: "Enter a name first",
        generateKeyInProject: "The key cannot be saved inside the project: anyone the project is shared with could sign as you. Choose a folder outside it.",
        kind: {
            "windows-pfx": "Certificate file",
            "windows-store": "Windows certificate store",
            "windows-azure": "Azure Trusted Signing",
            "macos-keychain": "Certificate in the keychain",
            "macos-apple": "Certificate file",
            "android-keystore": "Release keystore",
            "ios-apple": "Apple identity",
            "linux-gpg": "GPG key",
            "player-ed25519": "Player publisher key",
        },
        field: {
            kind: "Type",
            label: "Name",
            pfx: "Certificate (.pfx / .p12)",
            keystore: "Keystore",
            appleCertificate: "Certificate (.p12)",
            provisioningProfile: "Provisioning profile",
            password: "Password",
            storePassword: "Keystore password",
            keyPassword: "Key password",
            alias: "Key",
            subjectName: "Subject name",
            sha1: "Thumbprint",
            endpoint: "Endpoint",
            account: "Account",
            profile: "Certificate profile",
            publisher: "Publisher",
            keyId: "Key ID",
            gpgPath: "gpg path",
            macIdentity: "Certificate",
            notaryKey: "Notary key (.p8)",
            notaryKeyId: "Notary key ID",
            notaryIssuerId: "Notary issuer ID",
            playerKey: "Private key (.pem)",
        },
    },
    output: {
        artifacts: "Artifacts",
        artifactsEmpty: "Select a target to list the files it produces.",
            includeDlc: "Build this variant's DLC too",
            includeDlcDesktopOnly: "DLC is built with the Windows, macOS and Linux games only.",
            includeDlcHint: {
                one: "{count} DLC, into its own folder beside the installers.",
                other: "{count} DLC, each into its own folder beside the installers.",
            },
        openWhenDone: "Open the output folder when done",
    },
    /**
     * What a finished build came to on disk, printed under the list of artifacts in the console.
     *
     * The numbers themselves are not translated - the shared byte formatting is the same three
     * letters in every locale Studio ships - so only the words around them live here.
     */
    size: {
        /**
         * Stands where a size would be for an artifact that could not be measured. Never "0 B":
         * an author who reads that believes the build wrote nothing.
         */
        unknown: "size unknown",
        /**
         * The one total line. It counts the artifacts it managed to measure rather than all of
         * them, so the sentence stays true when one of them could not be read.
         */
        totalOne: "Total size: {size} in 1 artifact.",
        totalMany: "Total size: {size} in {count} artifacts.",
    },
    mirror: {
        official: "official source",
        change: "Change",
        /**
         * Printed under a build that failed fetching a toolset, Electron or Zig. `{section}` is the
         * settings category's own label, so the path reads the way the settings window does.
         */
        downloadFailed:
            "A file the build needed could not be downloaded. If this network reaches github.com slowly or not at all, choose a mirror for the build's downloads in Settings › {section} and build again.",
        /** Added after `downloadFailed` when the failure was a certificate that would not verify. */
        certificateFailed:
            "The download's certificate could not be verified. That usually means a proxy, network accelerator or antivirus program on this computer is intercepting HTTPS; turning it off may fix this without a mirror.",
    },
    preflight: {
        "no-targets": "Select at least one platform and format.",
        "unbuildable-platform": "This machine cannot build for {platform}.",
        "unbuildable-format": "This machine cannot build the {format} format for {platform}.",
        "version-invalid": "Version {version} is not a valid semantic version; the build will fail.",
        "version-missing": "No version set; the game builds as 0.0.0.",
        "identifier-missing": "No project identifier; using the app id {appId}.",
        "player-publisher-missing": "There is no publisher ID and no author, so the game id starts with @narraleaf. In NarraLeaf Player, a game by someone else with the same identifier would replace this one. Enter a publisher ID in Project ▸ Settings ▸ NarraLeaf Player.",
        // The build refuses the same file, so this says what stopped rather than what was assumed.
        "variants-unreadable": "The project's build variants could not be read: {reason}",
        // Platform-neutral: a mobile build falls back to the shell's own
        // placeholder icon, not to Electron's.
        "icon-missing": "No app icon set; the NarraLeaf icon ships instead.",
        "icon-unusable": "The {platform} icon could not be read; the NarraLeaf icon ships instead.",
        "icon-low-resolution": "The {platform} icon is smaller than {minimum}×{minimum} and ships upscaled.",
        "icon-stale": "The {platform} icon has not been prepared; open Project ▸ App to bake it.",
        // The row reads as an ending and produces the same package as no row at all, so the whole
        // book ships. Names the scene rather than the row number: a build dialog has no gutter to
        // count lines in, and the scene is what the author opens.
        "cut-point-inert":
            "The cut point in {scene} ({story}) removes nothing from {variant}, so that build carries the whole story.",
        // Only for a variant that shortens the story, and answerable either way: pick a page, or
        // pick "show nothing" on the variant to keep the last frame on screen.
        "variant-ending-missing":
            "{variant} ends the story early and no page is shown when it ends. Choose one under Project ▸ App ▸ Build variants.",
        // No count in the sentence: the dialog renders findings through the plain translator, which
        // has no plural form to pick, and the number adds nothing the scene name does not.
        "variant-branch-uncut":
            "Some routes from {scene} ({story}) never reach a cut point, so {variant} ships them whole.",
        "plugins-invalid": "Plugin validation failed:\n{errors}",
        // `{platforms}` is what this one value has to be filled in for: the platform it is keyed by,
        // or every platform of the build where one value covers them all. Never empty, so the
        // sentence reads the same either way.
        "plugin-config-missing": "{plugin} needs a value for {field} to build {platforms}.",
        "plugin-secret-unavailable": "{plugin}'s {field} was set on another machine and its value is not here. Enter it again to build {platforms}.",
        // Carries the cache path so an author on an offline machine still has a
        // way through: download the file elsewhere and save it there.
        "build-dependency-unavailable":
            "{plugin} needs {dependency} for {platform}. It is not cached here, and fetching it from {url} failed "
            + "({reason}). Save it as {path} to build without a network.",
        // Not an error: the game still builds and runs. What it loses is
        // whatever that program did, with nothing in the artifact to say so.
        "sidecar-target-missing":
            "{plugin} ships no {sidecar} program for {platform}, so anything it provides is missing from that build.",
        "sidecar-crossbuild-exec-bit":
            "{plugin}'s {sidecar} program ships into the {platform} artifact unable to run. Build the "
            + "{targetPlatform} target on a {targetPlatform} machine.",
        "web-unprotected": "Asset protection does not apply to the web export; its files ship unprotected.",
        "player-unprotected": "Asset protection does not apply to a NarraLeaf Player game.",
        "mobile-unprotected": "Asset protection does not apply to Android or iOS packages.",
        // Shown beside a Create button, so the sentence states the consequence and leaves the
        // remedy to the button.
        "distribution-key-missing": "No distribution key. The game this build produces will not accept patches.",
        "progress-carry-unsupported":
            "{blueprints} carries progress between editions, and a {platform} build refuses it. Both nodes take "
            + "their failure branch.",
        "lossy-images": "Images are re-encoded at quality {setting} and lose detail permanently.",
        "lossy-audio": "Audio is re-encoded at {setting} kbit/s and loses detail permanently.",
        "lossy-video": "Video is re-encoded at CRF {setting} and loses detail permanently.",
        "mobile-template-missing": "The mobile shell templates are unavailable: {reason}",
        "mobile-payload-too-large": "This project's assets ({size}) exceed what a mobile package can hold.",
        "version-uncodable": "Version {version} cannot be encoded as an Android version code (major up to 2099, minor and patch up to 999).",
        "appid-android-adjusted": "The app id {appId} is not a valid Android package name; the build ships {applicationId}.",
        "bundleid-ios-adjusted": "The app id {appId} is not a valid iOS bundle identifier; the build ships {bundleId}.",
        // Names the vendors' security prompts no longer: "Gatekeeper" and "SmartScreen" are their
        // vocabulary, not the author's, and what to expect is the same either way. The `build`
        // help topic carries the longer version.
        unsigned: "Not code-signed. Players may see a security prompt the first time they open it, and the game files are not integrity-checked, so anyone holding the build can alter them and read the packed content.",
        "unsigned-android": "Signed with a local debug identity. It works for sideloading, and an AAB signed with it is not usable as a Google Play upload key. Choose a release keystore to sign under a release identity.",
        // The chain caveat belongs here rather than on a later error: this is
        // what an author reads while they are exporting the .p12, and a leaf-only
        // export fails the signing step outright.
        "unsigned-ios": "This .ipa is unsigned, and iOS installs nothing unsigned. Choose an Apple signing credential. Export the .p12 from Keychain Access with its issuing certificate chain, or signing fails.",
        "unsigned-player": "The Player package is unsigned. Players can install it, but cannot tell an update came from you, and a package from someone else raises no warning. Generate or import a Player publisher key in Project ▸ Settings ▸ Signing.",
        "signing-credential-missing": "The {platform} signing credential is not on this machine. Import it here, or clear the selection to build {platform} unsigned.",
        "signing-credential-expired": "The {platform} signing certificate is not valid today ({notBefore} to {notAfter}), so signing will fail. Renew it with the issuer and import the replacement.",
        "signing-credential-expiring": "The {platform} signing certificate expires on {notAfter}. Builds signed before then stay valid; later ones need a renewed certificate.",
        "signing-secret-unavailable": "The password for the {platform} signing credential cannot be read on this machine. Import the credential again to store it afresh.",
        "signing-tool-missing": "Signing the {platform} build needs {tool}, which is not installed on this machine. Install it, add it to PATH, then reopen this dialog.",
        "signing-host-unsupported": "This machine runs {host} and cannot sign for {platform} with the selected credential. Build this target on a {platform} machine.",
        "signing-needs-network": "Signing the {platform} build needs a network connection. Everything else about this build works offline.",
        "signing-macos-identity-missing": "No certificate named {identity} is in this Mac's keychain. Install it in Keychain Access, or choose another certificate here.",
        "signing-macos-identity-unusable": "The certificate {identity} cannot sign: it has expired, its private key is missing, or its issuing chain is incomplete. Open it in Keychain Access to see which.",
        "signing-macos-not-developer-id": "{identity} is not a \"Developer ID Application\" certificate. The build runs on this Mac. It is refused on other Macs and cannot be notarized.",
        "signing-android-not-play": "A signed APK works for sideloading and for stores such as itch.io. Google Play accepts only AAB packages. Turn on the AAB format under the Android target to produce one.",
        "signing-ios-profile-mismatch": "The app id {bundleId} is not covered by the provisioning profile, which is issued for {profileAppId}. Change the project identifier, or import the profile that covers it.",
        "cross-build-download": "Cross-building for {platforms} downloads Electron on first use (cached afterwards).",
        "output-not-writable": "Cannot write to {outputDir}.",
        "output-not-empty": "The output folder is not empty. This build overwrites files with matching names.",
        "android-project-output-exists": "The Android project folder already exists: {outputDir}. Move or remove it before building; this build will not overwrite it.",
    },
    webStaticNotice: "The Web build is a static site for any web server. Asset encryption and the HTTP restriction do not apply to it.",
    playerTargetHint: "One .nlgame file. Players install NarraLeaf Player first and open the file in it. It carries no DLC, and asset encryption and the network policy do not apply to it.",
    androidProjectHint: "Android project (Gradle) exports an editable Android Studio project. Studio does not compile it and does not need the Android toolchain. The first Gradle build needs JDK 17, Android SDK 35 and network access for dependencies.",
    playerStaticNotice: "Asset encryption and the network policy do not apply to the Player package.",
    toast: {
        submitted: "Build started. Progress is in the console.",
        done: "Build finished.",
        failed: "Build failed.",
        patchDone: "Patch exported.",
        patchFailed: "Patch export failed.",
        // Buttons on the notification. The message above each one stands without it: the
        // workspace notifications panel keeps the message and drops the button.
        openReport: "Open report",
    },
    /**
     * The build report: one finished run, what it produced, and what it carried out of the asset
     * library. Opened from the notification that run posts.
     *
     * Two words are used precisely and mean different things: an artifact is a file the build wrote,
     * an asset is an entry of the project's library. The report states both.
     */
    report: {
        loadFailed: "The last build's record could not be read.",
        title: "Build report",
        empty: "No finished build to report.",
        outcome: {
            done: "Succeeded",
            error: "Failed",
            cancelled: "Stopped",
        },
        kind: {
            build: "Production build",
            patch: "Patch export",
        },
        summary: "Summary",
        variant: "Variant",
        platforms: "Platforms",
        duration: "Duration",
        artifacts: "Artifacts",
        artifactsEmpty: "This run wrote no artifacts.",
        outputDir: "Output folder",
        durationSeconds: "{seconds}s",
        durationMinutes: "{minutes}m {seconds}s",
        /**
         * What the two asset passes took off the package, stated here rather than in the console.
         * The console reports the steps a build takes; these are the figures those steps came to.
         *
         * Every count is a file in the package. Both passes read the library and write into
         * Studio's cache, so nothing here describes a change to the project's own files - and the
         * labels say "compressed" and "removed" about the package for that reason.
         */
        compressionTitle: "Compression",
        compressionSaved: "{size} saved",
        compressionImages: "Images compressed",
        compressionMedia: "Audio and video compressed",
        compressionMetadata: "Metadata removed",
        compressionKeptAtSize: "Kept at full size",
        compressionKeptAtSizeHint: "Drawn at their own pixels",
        includedTitle: "Assets carried",
        includedEmpty: "This run carried no assets.",
        excludedTitle: "Assets left out",
        excludedEmpty: "This run left no assets out.",
        charactersTitle: "Characters left out",
        // Shown in place of both asset lists for a run that packaged the library as it stands.
        wholeLibrary: "This run carried the asset library whole.",
        search: "Search assets",
        noMatches: "No asset matches this search.",
        showAll: "Show all {count}",
        failure: "Reason",
    },
    /** A run the author stopped while its pre-build checks were still running. */
    cancelled: "Build stopped",
    invalidCommand: "Invalid command in {story} / {scene}: {source}",
    invalidCommandSummary: {
        one: "Build stopped: {count} invalid command. See the console.",
        other: "Build stopped: {count} invalid commands. See the console.",
    },
    /** The AppTag gate. Same shape as the invalid-command pair above: a line per site, then a count. */
    appTagUnresolved: "AppTag does not reduce to a fixed value in {story} / {scene}: {source}",
    appTagUnresolvedSummary: {
        one: "Build stopped: {count} AppTag expression does not reduce to a fixed value. See the console.",
        other: "Build stopped: {count} AppTag expressions do not reduce to a fixed value. See the console.",
    },
    /**
     * The blueprint half of the same gate: a graph whose variant test does not come out a constant.
     *
     * The first line is deliberately the sibling of `appTagUnresolved` above, because it reports the
     * same fact about the same feature and an author meets both in the same console. Three lines
     * rather than one, because the three refusals are three different things to change; each states
     * what is wrong and then the move that fixes it, the way the cut-point line does.
     */
    appTagGraphUnresolved: "App Tag does not reduce to a fixed value in {blueprint} / {graph}. Compare it with a variant name, or use its value directly.",
    appTagGraphUnknownNode: "{blueprint} / {graph} tests the variant and also uses a node this build cannot read. Move the variant test to a graph without that node.",
    appTagGraphFnHead: "The variant test in {blueprint} / {graph} decides whether an Fn exists. Move the Fn out of the branch it decides.",
    appTagGraphSummary: {
        one: "Build stopped: {count} blueprint graph does not reduce its variant test to a fixed value. See the console.",
        other: "Build stopped: {count} blueprint graphs do not reduce their variant tests to a fixed value. See the console.",
    },
    /**
     * The cut-point gate, beside the one above and refused in every build for the same reason.
     *
     * The remedy is the whole message after the fact, because there is exactly one: a cut point ends
     * the story, and only a row the scene always reaches can say where that is.
     */
    cutPointNested: "The cut point for {variant} in {story} / {scene} is inside a condition or a group. Move it to the top level of the scene.",
    cutPointNestedSummary: {
        one: "Build stopped: {count} cut point is not at the top level of its scene. See the console.",
        other: "Build stopped: {count} cut points are not at the top level of their scene. See the console.",
    },
    /**
     * The content gate: something in the project can start a scene by a name the build cannot read,
     * and this variant leaves scenes out.
     *
     * Each line carries its own remedy, because the three have different first moves and an author
     * with all three needs all three. The second half is the same in each: list the scenes it can
     * start, for this variant, in the Project panel. Only shown for a variant that removes something,
     * which is why every line names the variant.
     */
    contentBlockedStartStory: "A Start Game node in {location} picks its scene while the game runs. Pick the scene in the inspector, or list the scenes it can start in the {variant} variant.",
    contentBlockedScript: "The script {location} can start any scene. List the scenes it can start in the {variant} variant.",
    contentBlockedPlugin: "The {location} plugin can start any scene. List the scenes it can start in the {variant} variant.",
    contentBlockedSummary: {
        one: "Build stopped: {count} place can start a scene the {variant} build cannot read. See the console.",
        other: "Build stopped: {count} places can start a scene the {variant} build cannot read. See the console.",
    },
    /** A listed scene that has since been deleted. A warning, not a stop: the answer still stands. */
    contentStaleDeclaration: "A scene listed for {location} in the {variant} variant is no longer in the project.",
    /** What this variant's package came to. Only printed when it leaves something out. */
    contentKept: {
        one: "The {variant} build contains {count} scene.",
        other: "The {variant} build contains {count} scenes.",
    },
    contentDropped: "{scene} in {story} is not in this build.",
    /**
     * The reference index gate. Only for a build that removes scenes, and only for a gap in a story
     * document: a widget whose picture the index cannot identify says nothing about which scenes a
     * story can reach, and refusing over one would put every variant build behind a URL nobody can
     * resolve.
     */
    contentCoverageGap: "{location} could not be read, so what the {variant} build leaves out cannot be decided.",
    // The one construct the asset sweep cannot read, refused for every build rather than only for
    // the ones that also drop scenes: every package carries the assets whose names its bytes hold,
    // and a name assembled at run time is in none of them. Each one is printed above this in the
    // project check's own sentence (`lint.rule.blueprintAssembledAssetName`), which says what to do.
    contentComputedPinSummary: {
        one: "Build stopped: {count} asset name is assembled at run time. See the console.",
        other: "Build stopped: {count} asset names are assembled at run time. See the console.",
    },
    // The same refusal where every one of them comes out of a node type nothing here can load: the
    // plugin that defines it is not installed or is switched off, and there is nothing in the
    // project to change.
    contentUnloadedNodeSummary: {
        one: "Build stopped: {count} asset name comes from a node type that is not loaded. See the console.",
        other: "Build stopped: {count} asset names come from node types that are not loaded. See the console.",
    },
    /**
     * A package build whose scripts did not all compile. Written in the main process, first line of
     * the failure the build reports; the compiler's own line for each file follows it, naming the
     * file, line and column.
     */
    scriptsNotCompiled: {
        one: "{count} script could not be compiled.",
        other: "{count} scripts could not be compiled.",
    },
    /**
     * A package build refused over an asset set; Dev Mode prints the same sentence and keeps running.
     * Written in the main process. `{location}` is the name of the scene a story row names the set
     * in, or one of the three `in*` words. `{value}` is `language` or `variant`, carrying the project's
     * name for the value - never the id it is stored as.
     */
    assetSet: {
        inCharacters: "a character",
        inInterface: "the interface",
        inBlueprint: "a blueprint",
        language: "the language {name}",
        variant: "the variant {name}",
        unfilled: "Asset set {set}, used in {location}, has no file for {value}.",
        noLanguage: "Asset set {set}, used in {location}, has no file for the project's language.",
        ambiguous: "Asset set {set}, used in {location}, has more than one file for {value}.",
        nested: "Asset set {set}, used in {location}, has a set under one of its values. A build does not resolve nested sets.",
        noValues: "Asset set {set}, used in {location}, declares no variants.",
        variantUnset: "Asset set {set}, used in {location}, varies by variant, and {variant} does not say which art it uses. Choose it under Project ▸ App ▸ Build variants.",
    },
    /** What `{location}` becomes for a gap that is the whole index rather than one document. */
    contentCoverageWholeProject: "The project",
    contentCoverageSummary: {
        one: "Build stopped: the {variant} build removes scenes and {count} document could not be read. See the console.",
        other: "Build stopped: the {variant} build removes scenes and {count} documents could not be read. See the console.",
    },
    /**
     * The media gate. One line per asset, then one summary.
     *
     * Each line has to be actionable on its own, because the console is what an author comes back
     * to. The two cases differ in what can be done, so they are two sentences rather than one with
     * a hedge in it: one file has a conversion waiting for it and the other has nothing inside it
     * to convert.
     */
    mediaNeedsConverting: "{asset} does not play. Convert it in the asset browser.",
    mediaNotPlayable: "{asset} contains no audio and no video. Replace the file or remove it.",
    mediaSummary: {
        one: "Build stopped: {count} asset will not play. See the console.",
        other: "Build stopped: {count} assets will not play. See the console.",
    },
    /**
     * The network gate: blueprints request the network in a project that does not allow it.
     *
     * Unconditional like the media gate above, and phrased the same way: what is wrong, then what to
     * do about it. Both remedies are named because either is valid - the author wanted the request
     * and forgot the setting, or they no longer want the request.
     */
    networkNodeDisallowed: "{blueprint} makes a network request, which this project does not allow.",
    pointerNodeUnsupported: "{blueprint} moves the mouse cursor, which does not work on {platforms}.",
    screenshotNodeUnsupported: "{blueprint} saves screenshots, which does not work on {platforms}.",
    networkSummary: {
        one: "Build stopped: {count} network node cannot run. Change the network policy in project settings, or remove the node.",
        other: "Build stopped: {count} network nodes cannot run. Change the network policy in project settings, or remove the nodes.",
    },
    networkAddressNotAllowlisted: "{blueprint} requests {url}, which is not on this project's network request allowlist.",
    networkAllowlistSummary: {
        one: "Build stopped: {count} address is not on the network request allowlist. Add the address in project settings, or change the node.",
        other: "Build stopped: {count} addresses are not on the network request allowlist. Add the addresses in project settings, or change the nodes.",
    },
    /** Printed when this computer has no converter, so the check could not be made at all. */
    mediaUnchecked: {
        one: "{count} media file was not checked. This computer has no converter.",
        other: "{count} media files were not checked. This computer has no converter.",
    },
} as const;
