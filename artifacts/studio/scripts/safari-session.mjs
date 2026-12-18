// A cold iPhone can finish simctl launch while MobileSafari is still
// starting. Retry only a definite driver rejection before there is a session.
// A client timeout is ambiguous and must never create a second session.
export async function startSafariSession(open, simulator, onRetry) {
  try {
    return await open();
  } catch (error) {
    if (!simulator || error?.driverCode !== "session not created" ||
        !/session timed out while connecting to a Safari instance|host application never became ready/i.test(error.message)) throw error;
    await onRetry(error.message);
    return open();
  }
}

// Some Safari releases deliver the lift only on Release Actions. Never inspect
// the page between the gesture and release. Never retry an ambiguous gesture.
// https://github.com/garrytan/gstack/issues/3058
// https://bugs.webkit.org/show_bug.cgi?id=322937
export async function performSimulatorTap(command, point, elementId) {
  // A 100 ms hold stretched to 2408 ms on iOS 18 under load. Keep
  // down and up in consecutive ticks in one command to avoid a long press.
  try {
    await command("POST", "/actions", { actions: [{
      type: "pointer", id: "finger", parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", origin: "viewport", duration: 0, x: point.x, y: point.y },
        { type: "pointerDown", button: 0 },
        { type: "pointerUp", button: 0 },
      ],
    }] });
  } catch (error) {
    // Only an unsupported initial command guarantees the touch was not sent.
    if (!["unsupported operation", "unknown command"].includes(error?.driverCode)) throw error;
    await command("POST", `/element/${elementId}/click`, {});
    return "element-click";
  }
  // Keep this out of the fallback catch. A failed release could follow a real
  // click. A second tap might start playback twice or accept a different dialog.
  try {
    await command("DELETE", "/actions", undefined, 15_000);
  } catch (error) {
    throw new Error("SafariDriver failed to release the simulator touch", { cause: error });
  }
  return "touch-and-release";
}

export function trustedControlClick(events) {
  return Array.isArray(events) && events.some(([name, trusted, id]) =>
    name === "click" && trusted === true && id === "plain-button");
}
