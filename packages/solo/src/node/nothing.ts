/**
 * Stands where `http` and `https` are in the browser build.
 *
 * The Colyseus core imports both for their side effects and their types, in
 * the file that describes a network transport. The single-player build has no
 * network transport, and nothing reads a name from either.
 */

export default {};
