/**
 * `os`, for the server running in a browser.
 *
 * The Colyseus core asks how many processors there are when it is deciding
 * whether to share rooms between processes on its own cloud. There is one
 * process here and always will be.
 */

export const cpus = (): readonly object[] => [{}];

export default { cpus };
