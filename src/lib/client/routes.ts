// Every screen lives at "/" and is picked by the query string.
// The Android app serves the same index.html for any path, so one entry page
// keeps a reload (or Android restoring the app) on the right screen.
export const to = {
  home: "/",
  group: (id: string) => `/?group=${encodeURIComponent(id)}`,
  bill: (id: string) => `/?bill=${encodeURIComponent(id)}`,
  /** Invite link: join a group. */
  join: (code: string) => `/?join=${encodeURIComponent(code)}`,
  /** Guest link: join one bill without joining the group. */
  guest: (code: string) => `/?guest=${encodeURIComponent(code)}`,
  me: "/?page=me",
  demo: "/?page=demo",
};
