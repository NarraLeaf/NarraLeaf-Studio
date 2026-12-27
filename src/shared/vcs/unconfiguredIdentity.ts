/**
 * What a project with no configured author name records.
 *
 * Deliberately not the OS account name. The identity is written into revisions that
 * outlive the machine and travel to collaborators once there is a remote, and quietly
 * publishing the author's login as their name is not a decision Studio gets to make on
 * their behalf. Naming the tool is honest about what is known: nobody said.
 *
 * Shared because it is recorded in one process and read back in the other: a surface that
 * draws who a version is by draws nobody for this one (`revisionAuthorLabel`). It is a name
 * for the record, not for the author to read as somebody's.
 *
 * ⚠ Changing it makes every version already recorded under the old value read as being by
 * somebody of that name.
 */
export const UNCONFIGURED_IDENTITY = "NarraLeaf Studio";
