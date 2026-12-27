import { Component, type ReactNode } from "react";

/** Shows something else in place of a part of the window that failed, so that the rest of it stays. It tries again as soon as `of` changes. */
export class Guard extends Component<{ children: ReactNode; instead: ReactNode; of?: unknown }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override componentDidUpdate(was: { of?: unknown }) { if (this.state.broken && was.of !== this.props.of) this.setState({ broken: false }); }
  override render() { return this.state.broken ? this.props.instead : this.props.children; }
}
