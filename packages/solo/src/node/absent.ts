/**
 * Stands where an optional package is that this project does not install.
 *
 * The Colyseus core loads a process monitor and a Redis driver if they happen
 * to be installed, with `import()`, and carries on when the import fails. They
 * are not installed for the server proper either. A bundler has to be given
 * something for those imports to point at, and this is it: importing it fails,
 * which is what importing a package that is not there does.
 */

throw new Error('this optional package is not part of the build');
