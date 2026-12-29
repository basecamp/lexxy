// reportError surfaces the error to window error handlers (and error trackers)
// without throwing; jsdom and other non-browser hosts lack it.
export function reportFailure(error) {
  if (typeof reportError === "function") {
    reportError(error)
  } else {
    console.error(error)
  }
}
