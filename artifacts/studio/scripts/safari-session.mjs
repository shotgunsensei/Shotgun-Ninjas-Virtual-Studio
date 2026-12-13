// A cold iPhone can finish simctl launch while MobileSafari is still
// starting. Retry only a definite driver rejection before there is a session.
// A client timeout is ambiguous and must never create a second session.
export async function startSafariSession(open, simulator, onRetry) {
  try {
    return await open();
  } catch (error) {
    if (!simulator || error?.driverCode !== "session not created" ||
        !/session timed out while connecting to a Safari instance/i.test(error.message)) throw error;
    await onRetry(error.message);
    return open();
  }
}
