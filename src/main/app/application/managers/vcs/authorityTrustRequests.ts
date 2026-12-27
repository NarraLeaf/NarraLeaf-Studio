/**
 * The questions "is this server's authority trusted?" that are waiting for a person, as the main
 * process itself knows them.
 *
 * # Why the main process keeps them
 *
 * Trusting an authority installs a root certificate into this account's store, and from then on
 * anything holding that authority's key is believed for every name. The question is put in a
 * window of Studio's own, and the press in that window is the consent. For that to mean anything,
 * three things have to be this process's own facts rather than something a window said:
 *
 *  - **which authority is in question.** It is the one a probe this process made found at an
 *    address, written to disk by this process under the fingerprint it computed.
 *  - **what the window shows.** The trust window is opened on the address and the authority
 *    recorded here, never on a description handed in by whoever asked for it to be raised - a
 *    window could otherwise show one server's name over another authority's certificate.
 *  - **which press counts.** Only the trust window that was opened for a request may have that
 *    request's certificate installed, and only that certificate.
 *
 * Without this record the only check on an install was that the path named a `.crt` in Studio's
 * own directory - and a probe writes one there for any host a window names, so a script in any
 * window could probe a host it controlled and then install that host's authority with nothing
 * ever shown to anybody.
 *
 * # Lifetime
 *
 * A request belongs to the window whose probe raised it and is replaced by that window's next
 * probe. It is taken when the trust window is raised - one window per request - and gone when that
 * window closes, whatever was answered. Both tables are keyed weakly by the window object, so a
 * window that closes takes what it raised with it.
 */
import type { VcsServerAuthority, VcsServerProbe } from "@shared/types/vcs";

/** One authority waiting for an answer: where it was met, and what this process recorded of it. */
export interface AuthorityTrustRequest {
    /** The address that was probed, as the probe spelled it. */
    readonly address: string;
    /** The authority that answered there, as this process described it. */
    readonly authority: VcsServerAuthority;
}

/** A fingerprint with its separators and case taken out, so two spellings of one compare as one. */
export function fingerprintKey(fingerprint: string): string {
    return fingerprint.replace(/[^0-9a-f]/gi, "").toLowerCase();
}

export class AuthorityTrustRequests {
    /** By the window whose probe raised it. */
    private readonly raised = new WeakMap<object, AuthorityTrustRequest>();
    /** By the trust window opened for it. */
    private readonly prompted = new WeakMap<object, AuthorityTrustRequest>();

    /**
     * Take note of what a probe a window asked for came to.
     *
     * An untrusted answer whose certificate was written raises a request for that window; any other
     * answer withdraws the one it had, because the address it was about has been asked again and
     * said something else.
     */
    public noteProbe(askedBy: object, probe: VcsServerProbe): void {
        if (probe.kind === "untrusted" && probe.authority.path !== "" && fingerprintKey(probe.authority.fingerprint) !== "") {
            this.raised.set(askedBy, { address: probe.address, authority: probe.authority });
        } else {
            this.raised.delete(askedBy);
        }
    }

    /**
     * Take the request a window raised, in order to put it to a person.
     *
     * The window names the authority it means by fingerprint, and that has to be the one its own
     * last probe found: a window asking about anything else is not asking about a server this
     * process met on its behalf. Taken rather than read, so one request raises one window.
     */
    public take(askedBy: object, fingerprint: string): AuthorityTrustRequest | null {
        const request = this.raised.get(askedBy);
        if (request === undefined || fingerprintKey(request.authority.fingerprint) !== fingerprintKey(fingerprint)) {
            return null;
        }
        this.raised.delete(askedBy);
        return request;
    }

    /** Record that a trust window was opened for a request. */
    public putTo(promptWindow: object, request: AuthorityTrustRequest): void {
        this.prompted.set(promptWindow, request);
    }

    /** The request a trust window was opened for, or null for a window that was opened for none. */
    public promptedIn(promptWindow: object): AuthorityTrustRequest | null {
        return this.prompted.get(promptWindow) ?? null;
    }

    /** A trust window has closed: its request is answered, whatever the answer was. */
    public settle(promptWindow: object): void {
        this.prompted.delete(promptWindow);
    }
}
