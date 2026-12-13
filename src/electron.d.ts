// The one Electron API the main-process half uses. Cecilia's Electron provides the module at run time; installing the
// whole `electron` package for its types would download a second copy of the runtime.
declare module 'electron' {
  export const shell: {
    /** Opens a file or folder with the desktop's default application; resolves with an error message, empty on success. */
    openPath(path: string): Promise<string>;
  };
}
