/** A file the bundler copies into the build, imported for its address. */
declare module '*?url' {
  const address: string;
  export default address;
}
