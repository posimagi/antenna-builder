// The static build uses the same renderer and a browser implementation of the bridge.
export const web = import.meta.env?.MODE === "web";
